import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { everyAppAccountQueryOptions } from "@/client/features/every-app/everyAppAccountQueries";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { PageHeader } from "@/client/components/PageHeader";
import { Info } from "lucide-react";
import { getClientAuthMode } from "@/lib/auth-mode";
import { captureClientEvent } from "@/client/lib/posthog";
import { CHAT_APPS } from "@/client/features/ai-mcp/agentInstalls";
import { getAgentSetupPrompt } from "@/client/features/ai-mcp/agentSetupPrompt";
import { CopyButton } from "@/client/components/CopyButton";
import { AgentList } from "@/client/features/ai-mcp/AgentList";
import { pageHead } from "@/client/lib/pageHead";

import { BRAND_NAME } from "@/shared/brand";
// Work on any plan: none of these needs live search data, which may be limited
// to the app itself (src/server/lib/search-data-license.ts).
const QUESTIONS = [
  "Audit my website and tell me the 3 most important fixes.",
  "Which searches brought me visitors from Google in the last 28 days?",
  "Which of my pages rank just below the first page of Google?",
  "Write this month's SEO report and save it to my project.",
];

export const Route = createFileRoute("/_app/ai")({
  head: () => pageHead("Agent setup"),
  component: AiPage,
});

function AiPage() {
  const authMode = getClientAuthMode();
  return (
    <div className="h-full overflow-auto px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto max-w-7xl">
        <PageHeader
          title="Agent setup"
          description={`Connect ${BRAND_NAME} to ChatGPT, Claude or another AI app, then ask about your website there.`}
        />
        {authMode === "everyapp" ? <EveryAppAgentSetup /> : <AgentSetup />}
      </div>
    </div>
  );
}

function AgentSetup() {
  const origin = window.location.origin;
  const mcpUrl = `${origin}/mcp`;
  // Chat apps connect from their own servers, so they can't reach this computer.
  const localOnly = ["localhost", "127.0.0.1"].includes(
    window.location.hostname,
  );

  return (
    <div className="mt-6 space-y-5">
      <Card size="lg">
        <CardHeader>
          <CardTitle>
            <h2>1. Copy your address</h2>
          </CardTitle>
          <CardDescription>
            Your AI app asks for this. It may call it a server URL.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <code className="font-mono text-sm break-all">{mcpUrl}</code>
            <CopyButton
              variant="default"
              size="lg"
              value={mcpUrl}
              label="Copy address"
              successMessage="Address copied"
              onCopy={() => captureClientEvent("mcp:setup_url_copy")}
            />
          </div>
          {localOnly ? (
            <Alert>
              <Info />
              <AlertDescription>
                This address only works on this computer. ChatGPT and Claude on
                the web can connect once {BRAND_NAME} is online.
              </AlertDescription>
            </Alert>
          ) : null}
          {getClientAuthMode() === "cloudflare_access" ? (
            <Alert>
              <Info />
              <AlertDescription>
                This app is behind Cloudflare Access. If your AI app gets a
                login page instead of connecting, turn on Managed OAuth for it
                in Cloudflare Access.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card size="lg">
        <CardHeader>
          <CardTitle>
            <h2>2. Add it to your AI app</h2>
          </CardTitle>
          <CardDescription>
            Menu names can differ a little between versions and plans.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-2">
          {CHAT_APPS.map(({ agent, name, Icon, setupSteps }) => (
            <section key={agent}>
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Icon className="size-5" />
                {name}
              </h3>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                {setupSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </section>
          ))}
        </CardContent>
        <CardFooter className="flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">
            Using a coding agent instead? Paste this prompt and it sets itself
            up.
          </p>
          <AgentList />
          <CopyButton
            size="lg"
            value={getAgentSetupPrompt(origin)}
            label="Copy setup prompt"
            successMessage="Setup prompt copied"
            onCopy={() => captureClientEvent("mcp:setup_prompt_copy")}
          />
        </CardFooter>
      </Card>

      <Card size="lg">
        <CardHeader>
          <CardTitle>
            <h2>3. Ask something</h2>
          </CardTitle>
          <CardDescription>
            Live keyword, ranking and backlink lookups may only be available
            inside the app, depending on your plan.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {QUESTIONS.map((question) => (
              <li
                key={question}
                className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm"
              >
                {question}
                <CopyButton value={question} successMessage="Question copied" />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

const EVERY_APP_SKILLS_COMMAND = "npx skills add every-app/open-seo";

/**
 * Behind Every App the agent connects to the gateway's MCP address, which
 * covers every app on it; OpenSEO serves no MCP of its own here. The skills
 * install on their own.
 */
function EveryAppAgentSetup() {
  const gatewayUrl = useQuery(everyAppAccountQueryOptions()).data?.gatewayUrl;
  return (
    <div className="mt-6 space-y-5">
      <Card size="lg">
        <CardHeader>
          <CardTitle>
            <h2>Connect your agent to Every App</h2>
          </CardTitle>
          <CardDescription>
            Every App has one address for your agent, and it covers {BRAND_NAME}{" "}
            and your other apps. Connect it once.
          </CardDescription>
        </CardHeader>
        {gatewayUrl ? (
          <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <code className="font-mono text-sm">{gatewayUrl}/mcp</code>
            <CopyButton
              value={`${gatewayUrl}/mcp`}
              successMessage="MCP URL copied"
            />
          </CardContent>
        ) : null}
      </Card>

      <Card size="lg">
        <CardHeader>
          <CardTitle>
            <h2>Install the SEO skills</h2>
          </CardTitle>
          <CardDescription>
            Run this in a terminal to add {BRAND_NAME}'s skills to your agent.
            They use {BRAND_NAME} through your Every App connection.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <code className="font-mono text-sm">{EVERY_APP_SKILLS_COMMAND}</code>
          <CopyButton
            value={EVERY_APP_SKILLS_COMMAND}
            successMessage="Command copied"
          />
        </CardContent>
        <CardFooter className="text-muted-foreground">
          <p>
            Once connected, ask your agent to use{" "}
            <span className="font-medium text-foreground">SEO Coach</span> to
            help you choose what to do next.
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
