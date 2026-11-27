import type { Plugin } from "vite";
import type {
  SshConnectionConfig,
  PageMetaUpdatePayload,
} from "./src/server/agency/dispatch/ssh-dispatcher.ts";
import type {
  BlogDrafterInput,
  StrategistInput,
} from "./src/server/agency/ai-client.ts";
import type { BlogPostDeployPayload } from "./src/server/agency/dispatch/ssh-dispatcher.ts";

export function agencySshDispatcher(): Plugin {
  return {
    name: "openseo-agency-ssh-dispatcher",
    configureServer(server) {
      server.middlewares.use("/api/agency/ai-deliberate", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("Method Not Allowed");
          return;
        }

        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });

        req.on("end", async () => {
          try {
            const data = JSON.parse(body) as {
              input: unknown;
            };

            const { callGeminiStrategistDirect } =
              await import("./src/server/agency/ai-client.ts");

            const result = await callGeminiStrategistDirect(
              data.input as StrategistInput,
            );

            res.setHeader("Content-Type", "application/json");
            res.statusCode = 200;
            res.end(JSON.stringify(result));
          } catch (err) {
            res.setHeader("Content-Type", "application/json");
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        });
      });

      server.middlewares.use("/api/agency/ai-blog-draft", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("Method Not Allowed");
          return;
        }

        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });

        req.on("end", async () => {
          try {
            const data = JSON.parse(body) as {
              input: BlogDrafterInput;
            };

            const { callGeminiBlogDrafterDirect } =
              await import("./src/server/agency/ai-client.ts");

            const result = await callGeminiBlogDrafterDirect(data.input);

            res.setHeader("Content-Type", "application/json");
            res.statusCode = 200;
            res.end(JSON.stringify(result));
          } catch (err) {
            res.setHeader("Content-Type", "application/json");
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        });
      });

      server.middlewares.use("/api/agency/ssh-dispatch", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("Method Not Allowed");
          return;
        }

        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });

        req.on("end", async () => {
          try {
            const data = JSON.parse(body) as {
              config: SshConnectionConfig;
              payload: PageMetaUpdatePayload;
            };

            const { applyMetaTagsViaSsh } =
              await import("./src/server/agency/dispatch/ssh-dispatcher.ts");

            const result = await applyMetaTagsViaSsh(
              data.config,
              data.payload,
              {
                verifyHttp: async (url) => {
                  const httpRes = await fetch(url);
                  return {
                    ok: httpRes.ok,
                    status: httpRes.status,
                    text: () => httpRes.text(),
                  };
                },
              },
            );

            res.setHeader("Content-Type", "application/json");
            res.statusCode = 200;
            res.end(JSON.stringify(result));
          } catch (err) {
            res.setHeader("Content-Type", "application/json");
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                success: false,
                error: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        });
      });

      server.middlewares.use("/api/local/backlink-queue", async (req, res) => {
        if (req.method !== "GET") {
          res.statusCode = 405;
          res.end("Method Not Allowed");
          return;
        }
        try {
          const fs = await import("node:fs/promises");
          const queuePath =
            process.env.BACKLINK_QUEUE_PATH ||
            "C:/Users/onlym/development/text-humanize/scripts/backlink-queue.json";
          const content = await fs.readFile(queuePath, "utf-8");
          res.setHeader("Content-Type", "application/json");
          res.statusCode = 200;
          res.end(content);
        } catch {
          res.setHeader("Content-Type", "application/json");
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "Not found" }));
        }
      });

      server.middlewares.use("/api/agency/ssh-publish-blog", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("Method Not Allowed");
          return;
        }

        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });

        req.on("end", async () => {
          try {
            const data = JSON.parse(body) as {
              config: SshConnectionConfig;
              payload: BlogPostDeployPayload;
            };

            const { publishBlogPostViaSsh } =
              await import("./src/server/agency/dispatch/ssh-dispatcher.ts");

            const result = await publishBlogPostViaSsh(
              data.config,
              data.payload,
              {
                verifyHttp: async (url) => {
                  const httpRes = await fetch(url);
                  return {
                    ok: httpRes.ok,
                    status: httpRes.status,
                    text: () => httpRes.text(),
                  };
                },
              },
            );

            res.setHeader("Content-Type", "application/json");
            res.statusCode = 200;
            res.end(JSON.stringify(result));
          } catch (err) {
            res.setHeader("Content-Type", "application/json");
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                success: false,
                error: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        });
      });
    },
  };
}
