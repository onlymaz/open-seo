// oxlint-disable eslint/max-lines
/**
 * SSH Remediation Dispatcher for OpenSEO Agency.
 *
 * Deploys approved SEO fixes (e.g. Title tags, Meta Descriptions)
 * directly to target web servers over SSH / SFTP.
 *
 * Guarantees:
 * 1. Safe pre-deployment backups (timestamped .bak files).
 * 2. Deterministic HTML meta tag updates with entity escaping.
 * 3. Post-deployment verification on disk and optional URL checks.
 * 4. Resilient error handling (unreachable hosts, bad credentials, missing files).
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// The Python runner's reply envelope; each action's fields are parsed by the
// caller's own schema.
const runnerFailureSchema = z.object({
  success: z.literal(false),
  error: z.string().optional(),
  stderr: z.string().optional(),
  errorType: z.string().optional(),
});
const DISPATCH_ERROR_CODES = [
  "AUTH_FAILED",
  "UNREACHABLE_HOST",
  "HOST_KEY_UNVERIFIED",
  "FILE_NOT_FOUND",
  "BACKUP_FAILED",
  "WRITE_FAILED",
  "VERIFICATION_FAILED",
  "EXEC_FAILED",
  "GENERIC",
] as const;
const dispatchErrorCodeSchema = z.enum(DISPATCH_ERROR_CODES);

export interface SshConnectionConfig {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  /** "SHA256:..." host key fingerprint, for a host not in known_hosts. */
  hostKeyFingerprint?: string;
}

export interface PageMetaUpdatePayload {
  targetUrl: string;
  pagePath: string;
  newTitle: string;
  newDescription: string;
  previousTitle?: string;
  previousDescription?: string;
}

interface DispatchResult {
  success: boolean;
  backupPath?: string;
  error?: string;
  verified?: boolean;
  deployedAt: string;
}

export interface SshCommandOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface SshExecutor {
  runCommand(
    config: SshConnectionConfig,
    command: string,
  ): Promise<SshCommandOutput>;
  readFile(config: SshConnectionConfig, remotePath: string): Promise<string>;
  writeFile(
    config: SshConnectionConfig,
    remotePath: string,
    content: string,
  ): Promise<void>;
  copyFile(
    config: SshConnectionConfig,
    sourcePath: string,
    destPath: string,
  ): Promise<void>;
  fileExists(config: SshConnectionConfig, remotePath: string): Promise<boolean>;
}

interface SshDispatcherDeps {
  executor?: SshExecutor;
  now?: () => Date;
  verifyHttp?: (
    url: string,
  ) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;
}

export class SshDispatchError extends Error {
  constructor(
    message: string,
    public readonly code: (typeof DISPATCH_ERROR_CODES)[number],
  ) {
    super(message);
    this.name = "SshDispatchError";
  }
}

const pad2 = (n: number) => n.toString().padStart(2, "0");

/** Formats timestamp as YYYYMMDD-HHmmss (e.g. 20261119-223000) */
export function formatBackupTimestamp(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${yyyy}${mm}${dd}-${hh}${min}${ss}`;
}

/** Generates a timestamped backup path (e.g. /path/to/index.html.bak-20261119-223000) */
export function generateBackupPath(
  pagePath: string,
  date: Date = new Date(),
): string {
  return `${pagePath}.bak-${formatBackupTimestamp(date)}`;
}

export function escapeHtmlText(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const TITLE_TAG_REGEX = /<title\b([^>]*)>([\s\S]*?)<\/title>/i;
const META_DESC_REGEX =
  /<meta\b(?=[^>]*\bname\s*=\s*(["'])description\1)[^>]*\/?>/i;
const HEAD_TAG_REGEX = /<head\b([^>]*)>/i;
const HTML_TAG_REGEX = /<html\b([^>]*)>/i;

interface HtmlMetaUpdateResult {
  updatedHtml: string;
  titleUpdated: boolean;
  titleInserted: boolean;
  descriptionUpdated: boolean;
  descriptionInserted: boolean;
}

/**
 * Safely updates or inserts <title> and <meta name="description"> in HTML.
 */
export function updateHtmlMetaTags(
  html: string,
  newTitle: string,
  newDescription: string,
): HtmlMetaUpdateResult {
  let content = html;
  let titleUpdated = false;
  let titleInserted = false;
  let descriptionUpdated = false;
  let descriptionInserted = false;

  const escapedTitle = escapeHtmlText(newTitle);
  const escapedDesc = escapeHtmlAttr(newDescription);
  const newMetaDescTag = `<meta name="description" content="${escapedDesc}" />`;

  // 1. Title tag replacement or insertion
  if (TITLE_TAG_REGEX.test(content)) {
    content = content.replace(TITLE_TAG_REGEX, (_match, attrs: string) => {
      titleUpdated = true;
      const cleanAttrs = attrs ? ` ${attrs.trim()}` : "";
      return `<title${cleanAttrs}>${escapedTitle}</title>`;
    });
  }

  // 2. Meta description replacement
  if (META_DESC_REGEX.test(content)) {
    let replacedFirst = false;
    content = content.replace(new RegExp(META_DESC_REGEX.source, "gi"), () => {
      if (!replacedFirst) {
        replacedFirst = true;
        descriptionUpdated = true;
        return newMetaDescTag;
      }
      // Remove any duplicate meta description tags
      return "";
    });
  }

  // 3. Handle missing title
  if (!titleUpdated) {
    titleInserted = true;
    const newTitleTag = `<title>${escapedTitle}</title>`;

    if (HEAD_TAG_REGEX.test(content)) {
      content = content.replace(HEAD_TAG_REGEX, (match) => {
        return `${match}\n  ${newTitleTag}`;
      });
    } else if (HTML_TAG_REGEX.test(content)) {
      content = content.replace(HTML_TAG_REGEX, (match) => {
        return `${match}\n<head>\n  ${newTitleTag}\n</head>`;
      });
    } else {
      content = `<head>\n  ${newTitleTag}\n</head>\n${content}`;
    }
  }

  // 4. Handle missing meta description
  if (!descriptionUpdated) {
    descriptionInserted = true;

    // Prefer inserting directly after the closing </title> tag
    if (/<\/title>/i.test(content)) {
      content = content.replace(/<\/title>/i, (match) => {
        return `${match}\n  ${newMetaDescTag}`;
      });
    } else if (HEAD_TAG_REGEX.test(content)) {
      content = content.replace(HEAD_TAG_REGEX, (match) => {
        return `${match}\n  ${newMetaDescTag}`;
      });
    } else if (HTML_TAG_REGEX.test(content)) {
      content = content.replace(HTML_TAG_REGEX, (match) => {
        return `${match}\n<head>\n  ${newMetaDescTag}\n</head>`;
      });
    } else {
      content = `<head>\n  ${newMetaDescTag}\n</head>\n${content}`;
    }
  }

  return {
    updatedHtml: content,
    titleUpdated,
    titleInserted,
    descriptionUpdated,
    descriptionInserted,
  };
}

/**
 * Default executor that delegates SSH & SFTP operations to python paramiko runner.
 */
class PythonParamikoExecutor implements SshExecutor {
  private scriptPath: string;

  constructor(scriptPath?: string) {
    if (scriptPath) {
      this.scriptPath = scriptPath;
    } else {
      const currentDir = path.dirname(fileURLToPath(import.meta.url));
      this.scriptPath = path.join(currentDir, "ssh_runner.py");
    }
  }

  private async callRunner<S extends z.ZodType>(
    payload: Record<string, unknown>,
    schema: S,
  ): Promise<z.infer<S>> {
    return new Promise((resolve, reject) => {
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn("python", [this.scriptPath], {
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (err) {
        reject(
          new SshDispatchError(
            `Failed to spawn python SSH runner: ${err instanceof Error ? err.message : String(err)}`,
            "GENERIC",
          ),
        );
        return;
      }

      if (!child.stdout || !child.stderr || !child.stdin) {
        reject(
          new SshDispatchError(
            "Failed to initialize python process streams",
            "GENERIC",
          ),
        );
        return;
      }

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
      });

      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });

      child.on("error", (err: Error) => {
        reject(
          new SshDispatchError(
            `Failed to spawn python SSH runner: ${err.message}`,
            "GENERIC",
          ),
        );
      });

      child.on("close", () => {
        const raw = stdout.trim();
        if (!raw) {
          reject(
            new SshDispatchError(
              stderr || "Empty response from python SSH runner",
              "GENERIC",
            ),
          );
          return;
        }

        try {
          const json: unknown = JSON.parse(raw);
          const failure = runnerFailureSchema.safeParse(json);
          if (failure.success) {
            const { error, stderr: runnerStderr, errorType } = failure.data;
            const code = dispatchErrorCodeSchema.safeParse(errorType);
            reject(
              new SshDispatchError(
                error || runnerStderr || "Unknown error",
                code.success ? code.data : "GENERIC",
              ),
            );
            return;
          }
          const result = schema.safeParse(json);
          if (!result.success) {
            reject(
              new SshDispatchError(
                `Unexpected reply from python runner: ${raw}`,
                "GENERIC",
              ),
            );
            return;
          }
          resolve(result.data);
        } catch {
          reject(
            new SshDispatchError(
              `Invalid JSON from python runner: ${raw}`,
              "GENERIC",
            ),
          );
        }
      });

      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
    });
  }

  async runCommand(
    config: SshConnectionConfig,
    command: string,
  ): Promise<SshCommandOutput> {
    const res = await this.callRunner(
      {
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        privateKey: config.privateKey,
        hostKeyFingerprint: config.hostKeyFingerprint,
        action: "exec",
        command,
      },
      z.object({
        exitCode: z.number(),
        stdout: z.string(),
        stderr: z.string(),
      }),
    );

    return {
      stdout: res.stdout,
      stderr: res.stderr,
      exitCode: res.exitCode,
    };
  }

  async fileExists(
    config: SshConnectionConfig,
    remotePath: string,
  ): Promise<boolean> {
    const res = await this.callRunner(
      {
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        privateKey: config.privateKey,
        hostKeyFingerprint: config.hostKeyFingerprint,
        action: "exists",
        path: remotePath,
      },
      z.object({ exists: z.boolean() }),
    );
    return res.exists;
  }

  async readFile(
    config: SshConnectionConfig,
    remotePath: string,
  ): Promise<string> {
    const res = await this.callRunner(
      {
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        privateKey: config.privateKey,
        hostKeyFingerprint: config.hostKeyFingerprint,
        action: "read",
        path: remotePath,
      },
      z.object({ content: z.string() }),
    );
    return res.content;
  }

  async writeFile(
    config: SshConnectionConfig,
    remotePath: string,
    content: string,
  ): Promise<void> {
    await this.callRunner(
      {
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        privateKey: config.privateKey,
        hostKeyFingerprint: config.hostKeyFingerprint,
        action: "write",
        path: remotePath,
        content,
      },
      z.unknown(),
    );
  }

  async copyFile(
    config: SshConnectionConfig,
    sourcePath: string,
    destPath: string,
  ): Promise<void> {
    await this.callRunner(
      {
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        privateKey: config.privateKey,
        hostKeyFingerprint: config.hostKeyFingerprint,
        action: "copy",
        sourcePath,
        destinationPath: destPath,
      },
      z.unknown(),
    );
  }
}

/**
 * Applies Title tag and Meta Description updates to a target HTML file via SSH.
 */
export async function applyMetaTagsViaSsh(
  config: SshConnectionConfig,
  payload: PageMetaUpdatePayload,
  deps?: SshDispatcherDeps,
): Promise<DispatchResult> {
  const now = deps?.now ? deps.now() : new Date();
  const deployedAt = now.toISOString();
  const executor = deps?.executor ?? new PythonParamikoExecutor();

  // Validate inputs
  if (!config.host || !config.username) {
    return {
      success: false,
      error: "Missing SSH host or username in connection config",
      deployedAt,
    };
  }

  if (!payload.pagePath) {
    return {
      success: false,
      error: "Missing target pagePath in update payload",
      deployedAt,
    };
  }

  let backupPath: string | undefined;

  try {
    // 1. Check if the target file exists
    const exists = await executor.fileExists(config, payload.pagePath);
    if (!exists) {
      return {
        success: false,
        error: `Target file not found: ${payload.pagePath}`,
        deployedAt,
      };
    }

    // 2. Create timestamped backup of the target file
    backupPath = generateBackupPath(payload.pagePath, now);
    try {
      await executor.copyFile(config, payload.pagePath, backupPath);
    } catch (copyErr) {
      const msg = copyErr instanceof Error ? copyErr.message : String(copyErr);
      return {
        success: false,
        error: `Failed to create backup at ${backupPath}: ${msg}`,
        deployedAt,
      };
    }

    // 3. Read current file contents
    const currentHtml = await executor.readFile(config, payload.pagePath);

    // 4. Update the HTML tags
    const { updatedHtml } = updateHtmlMetaTags(
      currentHtml,
      payload.newTitle,
      payload.newDescription,
    );

    // 5. Write the updated HTML back to the destination file
    try {
      await executor.writeFile(config, payload.pagePath, updatedHtml);
    } catch (writeErr) {
      const msg =
        writeErr instanceof Error ? writeErr.message : String(writeErr);
      return {
        success: false,
        backupPath,
        error: `Failed to write file ${payload.pagePath}: ${msg}`,
        deployedAt,
      };
    }

    // 6. Verification:
    // 6a. Read back from disk to verify the changes took effect
    const readBackHtml = await executor.readFile(config, payload.pagePath);
    const escapedTitle = escapeHtmlText(payload.newTitle);
    const escapedDesc = escapeHtmlAttr(payload.newDescription);

    const titleVerified =
      readBackHtml.includes(escapedTitle) ||
      readBackHtml.includes(payload.newTitle);
    const descVerified =
      readBackHtml.includes(escapedDesc) ||
      readBackHtml.includes(payload.newDescription);

    if (!titleVerified || !descVerified) {
      return {
        success: false,
        backupPath,
        verified: false,
        error:
          "Verification failed: updated content on disk did not contain expected title or description",
        deployedAt,
      };
    }

    // 6b. Optional HTTP check if targetUrl is provided and verifyHttp is configured
    let httpVerified = true;
    if (payload.targetUrl && deps?.verifyHttp) {
      try {
        const httpRes = await deps.verifyHttp(payload.targetUrl);
        if (httpRes.ok) {
          const body = await httpRes.text();
          httpVerified =
            (body.includes(escapedTitle) || body.includes(payload.newTitle)) &&
            (body.includes(escapedDesc) ||
              body.includes(payload.newDescription));
        } else {
          httpVerified = false;
        }
      } catch {
        httpVerified = false;
      }
    }

    return {
      success: true,
      backupPath,
      verified: httpVerified,
      deployedAt,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      backupPath,
      error: errorMsg,
      deployedAt,
    };
  }
}

interface BlogPostDeployPayload {
  slug: string;
  targetFilePath: string;
  htmlContent: string;
  publishedUrl: string;
  basePath?: string;
}

interface BlogDeployResult {
  success: boolean;
  publishedUrl: string;
  targetFilePath: string;
  sitemapUpdated: boolean;
  httpStatus?: number;
  error?: string;
  deployedAt: string;
}

async function appendSitemapUrl(input: {
  executor: SshExecutor;
  config: SshConnectionConfig;
  sitemapPath: string;
  slug: string;
  publishedUrl: string;
  today: string;
}): Promise<boolean> {
  const { executor, config, sitemapPath, slug, publishedUrl, today } = input;
  const exists = await executor.fileExists(config, sitemapPath);
  if (!exists) return false;

  const content = await executor.readFile(config, sitemapPath);
  if (content.includes(slug)) return true;
  if (!content.includes("</urlset>")) return false;

  const entry = `  <url><loc>${publishedUrl}</loc><lastmod>${today}</lastmod></url>\n`;
  const updated = content.replace("</urlset>", `${entry}</urlset>`);
  await executor.writeFile(config, sitemapPath, updated);
  return true;
}

/**
 * Publishes a new HTML blog post directly to a remote production web server via SSH/SFTP,
 * updates sitemap.xml, and optionally verifies live HTTP response.
 */
export async function publishBlogPostViaSsh(
  config: SshConnectionConfig,
  payload: BlogPostDeployPayload,
  deps?: SshDispatcherDeps,
): Promise<BlogDeployResult> {
  const now = deps?.now ? deps.now() : new Date();
  const deployedAt = now.toISOString();
  const executor = deps?.executor ?? new PythonParamikoExecutor();

  if (!config.host || !config.username) {
    return {
      success: false,
      publishedUrl: payload.publishedUrl,
      targetFilePath: payload.targetFilePath,
      sitemapUpdated: false,
      error: "Missing SSH host or username in connection config",
      deployedAt,
    };
  }

  try {
    // 1. Write the blog post file to disk
    await executor.writeFile(
      config,
      payload.targetFilePath,
      payload.htmlContent,
    );

    // 2. Update sitemap.xml if present (derive base dir from targetFilePath when omitted)
    let sitemapUpdated = false;
    const derivedBase = payload.targetFilePath.replace(/\/blog\/[^/]+$/, "/");
    const basePath =
      payload.basePath ||
      (derivedBase !== payload.targetFilePath ? derivedBase : "");
    const sitemapPath = basePath
      ? `${basePath.replace(/\/+$/, "")}/sitemap.xml`
      : "sitemap.xml";
    try {
      const today = now.toISOString().slice(0, 10);
      sitemapUpdated = await appendSitemapUrl({
        executor,
        config,
        sitemapPath,
        slug: payload.slug,
        publishedUrl: payload.publishedUrl,
        today,
      });
    } catch (sitemapErr) {
      console.warn("Sitemap update warning:", sitemapErr);
    }

    // 3. Optional HTTP verification
    let httpStatus: number | undefined;
    if (deps?.verifyHttp) {
      try {
        const res = await deps.verifyHttp(payload.publishedUrl);
        httpStatus = res.status;
      } catch {
        httpStatus = undefined;
      }
    }

    return {
      success: true,
      publishedUrl: payload.publishedUrl,
      targetFilePath: payload.targetFilePath,
      sitemapUpdated,
      httpStatus,
      deployedAt,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      publishedUrl: payload.publishedUrl,
      targetFilePath: payload.targetFilePath,
      sitemapUpdated: false,
      error: errorMsg,
      deployedAt,
    };
  }
}
