import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { CopyButton } from "@/client/components/CopyButton";
import { ShieldAlert } from "lucide-react";
import { ApiPlayground } from "./ApiPlayground";

const openApiSchema = z.object({
  openapi: z.string(),
  info: z.object({
    title: z.string(),
    version: z.string(),
    description: z.string(),
  }),
  paths: z.record(
    z.string(),
    z.record(
      z.string(),
      z.object({
        summary: z.string().optional(),
        tags: z.array(z.string()).optional(),
      }),
    ),
  ),
});

export function OpenApiReference() {
  const origin =
    typeof window === "undefined"
      ? "https://api.example.com"
      : window.location.origin;

  const specQuery = useQuery({
    queryKey: ["openapi-v1"],
    queryFn: async () => {
      const res = await fetch("/v1/openapi.json");
      if (!res.ok) throw new Error("Failed to load OpenAPI specification");
      return openApiSchema.parse(await res.json());
    },
    staleTime: 60_000,
  });

  const curlSnippet = `curl -X POST "${origin}/v1/site-audits" \\
  -H "Authorization: Bearer oseo_YOUR_API_KEY" \\
  -H "Idempotency-Key: audit-$(date +%s)" \\
  -H "Content-Type: application/json" \\
  -d '{"project_id":"YOUR_PROJECT_ID","start_url":"https://example.org","max_pages":25}'`;

  const tsSnippet = `const res = await fetch("${origin}/v1/site-audits", {
  method: "POST",
  headers: {
    Authorization: "Bearer oseo_YOUR_API_KEY",
    "Idempotency-Key": crypto.randomUUID(),
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    project_id: "YOUR_PROJECT_ID",
    start_url: "https://example.org",
    max_pages: 25,
  }),
});
const { data, meta } = await res.json();`;

  const rows = Object.entries(specQuery.data?.paths ?? {}).flatMap(
    ([path, methods]) =>
      Object.entries(methods).map(([method, op]) => ({
        path,
        method: method.toUpperCase(),
        summary: op.summary ?? "",
        tag: op.tags?.[0] ?? "General",
      })),
  );

  return (
    <div className="space-y-6">
      <Alert>
        <ShieldAlert className="size-4" />
        <AlertTitle>
          First-party &amp; free OAuth endpoints live; paid vendor resale gated
        </AlertTitle>
        <AlertDescription>
          Account, scoped API keys, site audits, on-page analysis,
          robots/sitemap checks, backlink verification &amp; graph, AI response
          evaluation, and customer-authorized GSC/Bing/Google Ads endpoints are
          active on <code>/v1/*</code> with zero paid vendor fees. Vendor-backed
          endpoints stay disabled (<code>403 PERMISSION_DENIED</code>) unless{" "}
          <code>ENABLE_VENDOR_V1_API=true</code> is enabled with written
          licensing.
        </AlertDescription>
      </Alert>

      <ApiPlayground />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm">cURL Quickstart</CardTitle>
              <CardDescription className="text-xs">
                Idempotent site audit creation
              </CardDescription>
            </div>
            <CopyButton
              value={curlSnippet}
              successMessage="cURL snippet copied"
              label="Copy"
            />
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
              {curlSnippet}
            </pre>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm">TypeScript Quickstart</CardTitle>
              <CardDescription className="text-xs">
                Fetch API using scoped Bearer key
              </CardDescription>
            </div>
            <CopyButton
              value={tsSnippet}
              successMessage="TypeScript snippet copied"
              label="Copy"
            />
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
              {tsSnippet}
            </pre>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                OpenAPI {specQuery.data?.openapi ?? "3.1.0"} Endpoint Reference
              </CardTitle>
              <CardDescription className="text-xs">
                Generated directly from server Zod schemas at{" "}
                <a
                  href="/v1/openapi.json"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  /v1/openapi.json
                </a>
              </CardDescription>
            </div>
            <Badge variant="outline">
              v{specQuery.data?.info.version ?? "1.0.0"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {specQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading schema...</p>
          ) : (
            <div className="divide-y divide-border text-sm">
              {rows.map((row) => (
                <div
                  key={`${row.method}:${row.path}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="font-mono text-xs">
                      {row.method}
                    </Badge>
                    <code className="text-xs font-medium">{row.path}</code>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span>{row.summary}</span>
                    <Badge variant="outline">{row.tag}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
