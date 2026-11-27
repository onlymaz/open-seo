/* eslint-disable max-lines -- the SSH dispatcher's behaviour matrix */
import { describe, expect, it, vi } from "vitest";
import {
  applyMetaTagsViaSsh,
  escapeHtmlAttr,
  escapeHtmlText,
  formatBackupTimestamp,
  generateBackupPath,
  SshDispatchError,
  updateHtmlMetaTags,
  type PageMetaUpdatePayload,
  type SshConnectionConfig,
  type SshExecutor,
} from "./ssh-dispatcher";

const TEST_CONFIG: SshConnectionConfig = {
  host: "82.25.102.131",
  port: 65002,
  username: "u993876486",
  password: "test-password",
};

const TEST_PAYLOAD: PageMetaUpdatePayload = {
  targetUrl: "https://text-humanize.com/",
  pagePath: "/home/u993876486/domains/text-humanize.com/public_html/index.html",
  newTitle: "Text Humanize — AI Text Converter to Human Grade",
  newDescription:
    "Convert AI text into natural, human-written content that bypasses AI detectors with 100% authenticity. Fast and free.",
  previousTitle: "Old Text Humanizer",
  previousDescription: "An old text tool.",
};

describe("HTML Meta Tag Replacement Logic", () => {
  it("replaces existing title and meta description tags", () => {
    const inputHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Old Title Tag</title>
  <meta name="description" content="Old description text that should be replaced.">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body>
  <h1>Welcome</h1>
</body>
</html>`;

    const result = updateHtmlMetaTags(
      inputHtml,
      "New Optimized Title | OpenSEO",
      "New high-converting meta description with clear CTA.",
    );

    expect(result.titleUpdated).toBe(true);
    expect(result.descriptionUpdated).toBe(true);
    expect(result.titleInserted).toBe(false);
    expect(result.descriptionInserted).toBe(false);

    expect(result.updatedHtml).toContain(
      "<title>New Optimized Title | OpenSEO</title>",
    );
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="New high-converting meta description with clear CTA." />',
    );
    expect(result.updatedHtml).not.toContain("Old Title Tag");
    expect(result.updatedHtml).not.toContain("Old description text");
    // Ensure other tags remain intact
    expect(result.updatedHtml).toContain('<meta charset="UTF-8">');
    expect(result.updatedHtml).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    );
  });

  it("handles reversed attribute order in meta description (content before name)", () => {
    const inputHtml = `<head>
  <title>Sample</title>
  <meta content="Old reversed description" name="description">
</head>`;

    const result = updateHtmlMetaTags(
      inputHtml,
      "New Title",
      "New Description",
    );
    expect(result.descriptionUpdated).toBe(true);
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="New Description" />',
    );
    expect(result.updatedHtml).not.toContain("Old reversed description");
  });

  it("preserves title tag attributes when replacing", () => {
    const inputHtml = `<head><title data-rh="true" lang="en">Old Title</title></head>`;
    const result = updateHtmlMetaTags(
      inputHtml,
      "New Title",
      "New Description",
    );

    expect(result.titleUpdated).toBe(true);
    expect(result.updatedHtml).toContain(
      '<title data-rh="true" lang="en">New Title</title>',
    );
  });

  it("does not overwrite og:description or twitter:description", () => {
    const inputHtml = `<head>
  <title>Title</title>
  <meta property="og:description" content="Keep OpenGraph Description">
  <meta name="twitter:description" content="Keep Twitter Description">
  <meta name="description" content="Replace Standard Meta Description">
</head>`;

    const result = updateHtmlMetaTags(
      inputHtml,
      "Updated Title",
      "Updated Description",
    );
    expect(result.updatedHtml).toContain(
      '<meta property="og:description" content="Keep OpenGraph Description">',
    );
    expect(result.updatedHtml).toContain(
      '<meta name="twitter:description" content="Keep Twitter Description">',
    );
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="Updated Description" />',
    );
    expect(result.updatedHtml).not.toContain(
      "Replace Standard Meta Description",
    );
  });

  it("inserts missing title and meta description when head exists", () => {
    const inputHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
</head>
<body><p>Hello</p></body>
</html>`;

    const result = updateHtmlMetaTags(
      inputHtml,
      "Fresh Title",
      "Fresh Description",
    );
    expect(result.titleInserted).toBe(true);
    expect(result.descriptionInserted).toBe(true);
    expect(result.updatedHtml).toContain("<title>Fresh Title</title>");
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="Fresh Description" />',
    );
  });

  it("inserts missing meta description directly after existing title tag", () => {
    const inputHtml = `<head>
  <title>Existing Title</title>
  <link rel="stylesheet" href="style.css">
</head>`;

    const result = updateHtmlMetaTags(
      inputHtml,
      "Replaced Title",
      "Inserted Description",
    );
    expect(result.titleUpdated).toBe(true);
    expect(result.descriptionInserted).toBe(true);
    expect(result.updatedHtml).toContain("<title>Replaced Title</title>");
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="Inserted Description" />',
    );
  });

  it("inserts head tag with title and description if head is missing", () => {
    const inputHtml = `<html><body><h1>No head present</h1></body></html>`;
    const result = updateHtmlMetaTags(
      inputHtml,
      "Added Title",
      "Added Description",
    );

    expect(result.titleInserted).toBe(true);
    expect(result.descriptionInserted).toBe(true);
    expect(result.updatedHtml).toContain("<head>");
    expect(result.updatedHtml).toContain("<title>Added Title</title>");
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="Added Description" />',
    );
  });

  it("escapes special HTML entities in titles and attributes", () => {
    const inputHtml = `<head><title>Old</title><meta name="description" content="Old"></head>`;
    const titleWithSpecialChars = 'Text Humanize & "AI" <Tools> & More';
    const descWithSpecialChars = 'Fast & reliable: "Humanize" text <100% free>';

    const result = updateHtmlMetaTags(
      inputHtml,
      titleWithSpecialChars,
      descWithSpecialChars,
    );
    expect(result.updatedHtml).toContain(
      '<title>Text Humanize &amp; "AI" &lt;Tools&gt; &amp; More</title>',
    );
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="Fast &amp; reliable: &quot;Humanize&quot; text &lt;100% free&gt;" />',
    );
  });

  it("removes duplicate meta description tags if HTML had duplicates", () => {
    const inputHtml = `<head>
  <title>Page</title>
  <meta name="description" content="First old desc">
  <meta name="description" content="Second duplicate desc">
</head>`;

    const result = updateHtmlMetaTags(
      inputHtml,
      "New Page Title",
      "Single New Description",
    );
    const occurrences = (result.updatedHtml.match(/name="description"/g) || [])
      .length;
    expect(occurrences).toBe(1);
    expect(result.updatedHtml).toContain(
      '<meta name="description" content="Single New Description" />',
    );
  });
});

describe("Backup Creation and Timestamp Handling", () => {
  it("formats backup timestamp in YYYYMMDD-HHmmss format", () => {
    const fixedDate = new Date("2026-11-19T22:30:00.000Z");
    const ts = formatBackupTimestamp(fixedDate);
    // Checking format regex: 8 digits - 6 digits
    expect(ts).toMatch(/^\d{8}-\d{6}$/);
  });

  it("generates expected backup path matching example specification", () => {
    // 2026-11-19 22:30:00 local time
    const fixedDate = new Date(2026, 10, 19, 22, 30, 0);
    const backupPath = generateBackupPath(
      "/home/u993876486/domains/text-humanize.com/public_html/index.html",
      fixedDate,
    );
    expect(backupPath).toBe(
      "/home/u993876486/domains/text-humanize.com/public_html/index.html.bak-20261119-223000",
    );
  });
});

describe("applyMetaTagsViaSsh Dispatcher Execution", () => {
  const fixedDate = new Date(2026, 10, 19, 22, 30, 0);

  function createMockExecutor(initialHtml: string) {
    let currentHtml = initialHtml;
    const copies: Array<{ src: string; dst: string }> = [];
    const writes: Array<{ path: string; content: string }> = [];

    // Each method is its own typed mock, so a test can override one
    // without referencing an unbound method of the executor.
    const mocks = {
      runCommand: vi
        .fn<SshExecutor["runCommand"]>()
        .mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 }),
      fileExists: vi.fn<SshExecutor["fileExists"]>().mockResolvedValue(true),
      readFile: vi
        .fn<SshExecutor["readFile"]>()
        .mockImplementation(async () => currentHtml),
      writeFile: vi
        .fn<SshExecutor["writeFile"]>()
        .mockImplementation(async (_config, path, content) => {
          writes.push({ path, content });
          currentHtml = content;
        }),
      copyFile: vi
        .fn<SshExecutor["copyFile"]>()
        .mockImplementation(async (_config, src, dst) => {
          copies.push({ src, dst });
        }),
    };
    const executor: SshExecutor = mocks;

    return { executor, mocks, getHtml: () => currentHtml, copies, writes };
  }

  it("successfully applies changes, creates backup, and verifies on disk", async () => {
    const initialHtml = `<html><head><title>Old Title</title><meta name="description" content="Old Desc"></head><body></body></html>`;
    const mock = createMockExecutor(initialHtml);

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
    });

    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.deployedAt).toBe(fixedDate.toISOString());
    expect(result.backupPath).toBe(
      "/home/u993876486/domains/text-humanize.com/public_html/index.html.bak-20261119-223000",
    );

    // Verify backup copy was made before write
    expect(mock.copies).toHaveLength(1);
    expect(mock.copies[0].src).toBe(TEST_PAYLOAD.pagePath);
    expect(mock.copies[0].dst).toBe(result.backupPath);

    // Verify written content has new tags
    expect(mock.writes).toHaveLength(1);
    expect(mock.getHtml()).toContain(
      "<title>Text Humanize — AI Text Converter to Human Grade</title>",
    );
    expect(mock.getHtml()).toContain(
      '<meta name="description" content="Convert AI text into natural, human-written content that bypasses AI detectors with 100% authenticity. Fast and free." />',
    );
  });

  it("verifies via HTTP when verifyHttp dependency is provided", async () => {
    const initialHtml = `<head><title>Old</title><meta name="description" content="Old"></head>`;
    const mock = createMockExecutor(initialHtml);

    const mockVerifyHttp = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => mock.getHtml(),
    });

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
      verifyHttp: mockVerifyHttp,
    });

    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
    expect(mockVerifyHttp).toHaveBeenCalledWith(TEST_PAYLOAD.targetUrl);
  });

  it("handles HTTP verification failure while disk update succeeded", async () => {
    const initialHtml = `<head><title>Old</title><meta name="description" content="Old"></head>`;
    const mock = createMockExecutor(initialHtml);

    // CDN or HTTP cache still serves old content
    const mockVerifyHttp = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        "<html><head><title>Old Cached Title</title></head></html>",
    });

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
      verifyHttp: mockVerifyHttp,
    });

    // Write on server succeeded, but HTTP verification flagged cache mismatch
    expect(result.success).toBe(true);
    expect(result.verified).toBe(false);
  });

  it("fails gracefully and does not touch file if target file does not exist", async () => {
    const mock = createMockExecutor("<html></html>");
    mock.mocks.fileExists.mockResolvedValue(false);

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("Target file not found");
    expect(mock.copies).toHaveLength(0);
    expect(mock.writes).toHaveLength(0);
  });

  it("aborts safely if backup creation fails before modifying file", async () => {
    const initialHtml = `<head><title>Keep Safe</title></head>`;
    const mock = createMockExecutor(initialHtml);
    mock.mocks.copyFile.mockRejectedValue(
      new Error("Permission denied or disk quota exceeded"),
    );

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("Failed to create backup");
    expect(mock.writes).toHaveLength(0);
    expect(mock.getHtml()).toBe(initialHtml);
  });

  it("handles authentication failure (bad credentials)", async () => {
    const mock = createMockExecutor("<html></html>");
    mock.mocks.fileExists.mockRejectedValue(
      new SshDispatchError(
        "Authentication failed: invalid credentials",
        "AUTH_FAILED",
      ),
    );

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain(
      "Authentication failed: invalid credentials",
    );
  });

  it("handles unreachable host or connection timeout", async () => {
    const mock = createMockExecutor("<html></html>");
    mock.mocks.fileExists.mockRejectedValue(
      new SshDispatchError(
        "Host unreachable or connection timed out: 82.25.102.131:65002",
        "UNREACHABLE_HOST",
      ),
    );

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("Host unreachable or connection timed out");
  });

  it("handles remote file write failure while preserving backupPath", async () => {
    const initialHtml = `<head><title>Old</title></head>`;
    const mock = createMockExecutor(initialHtml);
    mock.mocks.writeFile.mockRejectedValue(
      new Error("Disk write failed: Read-only filesystem"),
    );

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
    });

    expect(result.success).toBe(false);
    expect(result.backupPath).toBe(
      "/home/u993876486/domains/text-humanize.com/public_html/index.html.bak-20261119-223000",
    );
    expect(result.error).toContain("Failed to write file");
  });

  it("fails verification if read-back content does not reflect the update", async () => {
    const initialHtml = `<head><title>Old</title></head>`;
    const mock = createMockExecutor(initialHtml);

    // Simulate write being ignored or returning unchanged file on read-back
    mock.mocks.readFile
      .mockResolvedValueOnce(initialHtml) // first read before update
      .mockResolvedValueOnce(initialHtml); // second read for verification

    const result = await applyMetaTagsViaSsh(TEST_CONFIG, TEST_PAYLOAD, {
      executor: mock.executor,
      now: () => fixedDate,
    });

    expect(result.success).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.error).toContain("Verification failed");
  });

  it("validates missing connection config fields", async () => {
    const invalidConfig = { ...TEST_CONFIG, host: "" };
    const result = await applyMetaTagsViaSsh(invalidConfig, TEST_PAYLOAD);

    expect(result.success).toBe(false);
    expect(result.error).toContain("Missing SSH host or username");
  });

  it("validates missing pagePath in payload", async () => {
    const invalidPayload = { ...TEST_PAYLOAD, pagePath: "" };
    const result = await applyMetaTagsViaSsh(TEST_CONFIG, invalidPayload);

    expect(result.success).toBe(false);
    expect(result.error).toContain("Missing target pagePath");
  });
});

describe("Entity Escaping Helpers", () => {
  it("escapes special characters for text nodes", () => {
    expect(escapeHtmlText('Fish & Chips <"test">')).toBe(
      'Fish &amp; Chips &lt;"test"&gt;',
    );
  });

  it("escapes special characters for attributes", () => {
    expect(escapeHtmlAttr('Fish & Chips <"test">')).toBe(
      "Fish &amp; Chips &lt;&quot;test&quot;&gt;",
    );
  });
});
