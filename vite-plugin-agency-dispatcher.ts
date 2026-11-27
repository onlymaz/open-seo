import type { IncomingMessage, ServerResponse } from "node:http";
import { loadEnv, type Plugin } from "vite";
import { z } from "zod";

// Local-only bridge (Vite dev server) that lets the Workers runtime reach
// Node-only capabilities: direct model calls and the Python SSH runner.
// Every body is validated, and requests must be same-origin JSON so another
// website open in the browser cannot drive the SSH bridge.

const sshConfigSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1),
  password: z.string().optional(),
  privateKey: z.string().optional(),
  hostKeyFingerprint: z.string().optional(),
});

const strategistBodySchema = z.object({
  input: z.object({
    targetUrl: z.string(),
    focusKeyword: z.string(),
    currentTitle: z.string(),
    currentDescription: z.string(),
    h1Tags: z.array(z.string()).optional(),
    competitors: z.array(
      z.object({
        domain: z.string(),
        title: z.string(),
        description: z.string(),
      }),
    ),
  }),
});

const blogDraftBodySchema = z.object({
  input: z.object({
    targetUrl: z.string(),
    focusKeyword: z.string(),
    topic: z.string().optional(),
    targetAudience: z.string().optional(),
  }),
});

const metaDispatchBodySchema = z.object({
  config: sshConfigSchema,
  payload: z.object({
    targetUrl: z.string(),
    pagePath: z.string(),
    newTitle: z.string(),
    newDescription: z.string(),
    previousTitle: z.string().optional(),
    previousDescription: z.string().optional(),
  }),
});

const blogPublishBodySchema = z.object({
  config: sshConfigSchema,
  payload: z.object({
    slug: z.string(),
    targetFilePath: z.string(),
    htmlContent: z.string(),
    publishedUrl: z.string(),
    basePath: z.string().optional(),
  }),
});

async function verifyHttp(url: string) {
  const httpRes = await fetch(url);
  return {
    ok: httpRes.ok,
    status: httpRes.status,
    text: () => httpRes.text(),
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.setHeader("Content-Type", "application/json");
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

/** Same-origin JSON only: a cross-site form or fetch cannot send
 *  application/json without a CORS preflight, and a browser request from
 *  another site carries a foreign Origin. */
function isTrustedRequest(req: IncomingMessage) {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.startsWith("application/json")) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const { hostname } = new URL(origin);
    return hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function readBody(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function postRoute<S extends z.ZodType>(
  schema: S,
  handle: (data: z.infer<S>) => Promise<unknown>,
) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.end("Method Not Allowed");
      return;
    }
    if (!isTrustedRequest(req)) {
      sendJson(res, 403, { error: "Forbidden" });
      return;
    }
    void readBody(req)
      .then(async (body) => {
        const parsed = schema.safeParse(JSON.parse(body));
        if (!parsed.success) {
          sendJson(res, 400, { error: "Invalid request body" });
          return;
        }
        sendJson(res, 200, await handle(parsed.data));
      })
      .catch((err: unknown) => {
        sendJson(res, 500, {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        });
      });
  };
}

export function agencySshDispatcher(): Plugin {
  return {
    name: "openseo-agency-ssh-dispatcher",
    configureServer(server) {
      server.middlewares.use(
        "/api/agency/ai-deliberate",
        postRoute(strategistBodySchema, async ({ input }) => {
          const { callGeminiStrategistDirect } =
            await import("./src/server/agency/ai-client.ts");
          return callGeminiStrategistDirect(input);
        }),
      );

      server.middlewares.use(
        "/api/agency/ai-blog-draft",
        postRoute(blogDraftBodySchema, async ({ input }) => {
          const { callGeminiBlogDrafterDirect } =
            await import("./src/server/agency/ai-client.ts");
          return callGeminiBlogDrafterDirect(input);
        }),
      );

      server.middlewares.use(
        "/api/agency/ssh-dispatch",
        postRoute(metaDispatchBodySchema, async ({ config, payload }) => {
          const { applyMetaTagsViaSsh } =
            await import("./src/server/agency/dispatch/ssh-dispatcher.ts");
          return applyMetaTagsViaSsh(config, payload, { verifyHttp });
        }),
      );

      server.middlewares.use(
        "/api/agency/ssh-publish-blog",
        postRoute(blogPublishBodySchema, async ({ config, payload }) => {
          const { publishBlogPostViaSsh } =
            await import("./src/server/agency/dispatch/ssh-dispatcher.ts");
          return publishBlogPostViaSsh(config, payload, { verifyHttp });
        }),
      );

      // Reads the outreach queue named by BACKLINK_QUEUE_PATH (process env or
      // the project's .env files); 404 when unset.
      const fileEnv = loadEnv(server.config.mode, server.config.root, "");
      server.middlewares.use("/api/local/backlink-queue", (req, res) => {
        if (req.method !== "GET") {
          res.statusCode = 405;
          res.end("Method Not Allowed");
          return;
        }
        const queuePath = (
          process.env.BACKLINK_QUEUE_PATH ?? fileEnv.BACKLINK_QUEUE_PATH
        )?.trim();
        if (!queuePath) {
          sendJson(res, 404, { error: "BACKLINK_QUEUE_PATH is not set" });
          return;
        }
        void import("node:fs/promises")
          .then((fs) => fs.readFile(queuePath, "utf-8"))
          .then((content) => {
            res.setHeader("Content-Type", "application/json");
            res.statusCode = 200;
            res.end(content);
          })
          .catch(() => sendJson(res, 404, { error: "Not found" }));
      });
    },
  };
}
