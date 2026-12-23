import { useState } from "react";
import { Eye, EyeOff, Loader2, Play } from "lucide-react";
import { CopyButton } from "@/client/components/CopyButton";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Textarea } from "@/client/components/ui/textarea";

type HttpMethod = "GET" | "POST" | "DELETE";

interface PlaygroundPreset {
  label: string;
  method: HttpMethod;
  path: string;
  needsKey: boolean;
  body?: string;
}

const PRESETS: readonly PlaygroundPreset[] = [
  {
    label: "OpenAPI Spec",
    method: "GET",
    path: "/v1/openapi.json",
    needsKey: false,
  },
  {
    label: "Account Check",
    method: "GET",
    path: "/v1/account",
    needsKey: true,
  },
  {
    label: "Robots & Sitemap",
    method: "POST",
    path: "/v1/on-page/technical-checks",
    needsKey: true,
    body: JSON.stringify({ url: "https://example.org/" }, null, 2),
  },
  {
    label: "On-Page Analyze",
    method: "POST",
    path: "/v1/on-page/analyze",
    needsKey: true,
    body: JSON.stringify({ url: "https://example.org/" }, null, 2),
  },
  {
    label: "AI Visibility Eval",
    method: "POST",
    path: "/v1/ai-visibility/evaluate",
    needsKey: true,
    body: JSON.stringify(
      {
        model_id: "ollama/llama3",
        answer_text:
          "Example Corp is a practical free SEO tool compared to peers.",
        cited_urls: ["https://example.org/guide"],
        target_brands: ["Example Corp", "OtherBrand"],
        target_domain: "example.org",
      },
      null,
      2,
    ),
  },
];

interface PlaygroundResult {
  status: number;
  ok: boolean;
  elapsedMs: number;
  body: string;
}

function formatResponseText(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function ApiPlayground() {
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [method, setMethod] = useState<HttpMethod>("POST");
  const [path, setPath] = useState("/v1/on-page/technical-checks");
  const [bodyText, setBodyText] = useState(PRESETS[2]?.body ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlaygroundResult | null>(null);

  const applyPreset = (preset: PlaygroundPreset) => {
    setMethod(preset.method);
    setPath(preset.path);
    setBodyText(preset.body ?? "");
    setError(null);
  };

  const handleSend = async () => {
    setError(null);
    const trimmedPath = path.trim();
    if (!trimmedPath.startsWith("/v1/")) {
      setError("Path must start with /v1/.");
      return;
    }

    const headers: Record<string, string> = {};
    const trimmedKey = apiKey.trim();
    if (trimmedKey) {
      headers.Authorization = `Bearer ${trimmedKey}`;
    }

    let requestBody: string | undefined;
    if (method === "POST") {
      try {
        requestBody = JSON.stringify(JSON.parse(bodyText || "{}"));
        headers["Content-Type"] = "application/json";
      } catch {
        setError("Request body must be valid JSON.");
        return;
      }
    }

    setSending(true);
    const startedAt = performance.now();
    try {
      const response = await fetch(trimmedPath, {
        method,
        headers,
        body: requestBody,
      });
      const raw = await response.text();
      setResult({
        status: response.status,
        ok: response.ok,
        elapsedMs: Math.round(performance.now() - startedAt),
        body: formatResponseText(raw),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Try It — Live API Tester</CardTitle>
        <CardDescription className="text-xs">
          Sends requests directly to <code>/v1/*</code> from your browser. Your
          API key stays strictly in page memory and is never saved to storage.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => (
            <Button
              key={preset.label}
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() => applyPreset(preset)}
            >
              <span className="mr-1 font-mono text-[10px] text-muted-foreground">
                {preset.method}
              </span>
              {preset.label}
            </Button>
          ))}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="playground-api-key" className="text-xs">
            Bearer API Key (optional for <code>/v1/openapi.json</code>)
          </Label>
          <div className="flex gap-2">
            <Input
              id="playground-api-key"
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="oseo_..."
              autoComplete="off"
              className="font-mono text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setShowKey((prev) => !prev)}
              aria-label={showKey ? "Hide API key" : "Show API key"}
            >
              {showKey ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </Button>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-[110px_1fr_auto]">
          <select
            aria-label="HTTP method"
            value={method}
            onChange={(e) => {
              const next = e.target.value;
              if (next === "GET" || next === "POST" || next === "DELETE") {
                setMethod(next);
              }
            }}
            className="h-9 rounded-md border border-input bg-background px-2.5 font-mono text-xs"
          >
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="DELETE">DELETE</option>
          </select>
          <Input
            aria-label="Endpoint path"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="/v1/on-page/technical-checks"
            className="font-mono text-xs"
          />
          <Button
            type="button"
            onClick={() => void handleSend()}
            disabled={sending}
          >
            {sending ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <Play className="mr-1.5 size-3.5" />
            )}
            Send request
          </Button>
        </div>

        {method === "POST" ? (
          <div className="space-y-1.5">
            <Label htmlFor="playground-body" className="text-xs">
              JSON Body
            </Label>
            <Textarea
              id="playground-body"
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              rows={6}
              className="font-mono text-xs"
            />
          </div>
        ) : null}

        {error ? <p className="text-xs text-destructive">{error}</p> : null}

        {result ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge
                  variant={result.ok ? "secondary" : "destructive"}
                  className="font-mono text-xs"
                >
                  HTTP {result.status}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {result.elapsedMs} ms
                </span>
              </div>
              <CopyButton
                value={result.body}
                successMessage="Response copied"
                label="Copy JSON"
              />
            </div>
            <pre className="max-h-96 overflow-auto rounded-md border border-border bg-muted p-3 font-mono text-xs">
              {result.body}
            </pre>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
