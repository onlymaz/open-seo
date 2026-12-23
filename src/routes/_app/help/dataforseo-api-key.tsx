import { createFileRoute } from "@tanstack/react-router";
import {
  CommandBlock,
  helpLinkClassName,
  SecretHelpPage,
} from "@/client/features/help/SecretHelpPage";
import { pageHead } from "@/client/lib/pageHead";

import { BRAND_NAME } from "@/shared/brand";
const DATAFORSEO_API_ACCESS_URL = "https://app.dataforseo.com/api-access";

export const Route = createFileRoute("/_app/help/dataforseo-api-key")({
  head: () => pageHead("Live search data key"),
  component: DataforseoApiKeyHelpPage,
});

function DataforseoApiKeyHelpPage() {
  const requestStep = (
    <li>
      Go to{" "}
      <a
        className={helpLinkClassName}
        href={DATAFORSEO_API_ACCESS_URL}
        target="_blank"
        rel="noreferrer"
      >
        your search data provider&apos;s API access page
      </a>{" "}
      and request API credentials by email.
    </li>
  );
  const encodeStep = (
    <li>
      Base64 encode your provider login and API password in this format:
      <CommandBlock command="printf '%s' 'YOUR_LOGIN:YOUR_PASSWORD' | base64" />
    </li>
  );
  return (
    <SecretHelpPage
      title="Set up an optional search data provider key"
      intro={
        <>
          First-party site checks, Search Console, Bing imports, and local graph
          data work without this key. Set the optional{" "}
          <code>DATAFORSEO_API_KEY</code> secret only if you also want external
          global search lookups.
        </>
      }
      everyAppIntro={`First-party features work standalone. Optional external keyword, domain, backlink, and rank lookups use a search data provider key held once on the Every App gateway.`}
      secretName="DATAFORSEO_API_KEY"
      steps={
        <>
          {requestStep}
          {encodeStep}
          <li>
            Save the output as the <code>DATAFORSEO_API_KEY</code> secret in
            your environment.
          </li>
        </>
      }
      everyAppSteps={
        <>
          {requestStep}
          {encodeStep}
          <li>
            An owner or admin runs this from the Every App checkout and pastes
            the value:
            <CommandBlock command="pnpm everyapp secret set DATAFORSEO_API_KEY" />
          </li>
          <li>Reload {BRAND_NAME}: it uses the key on its next request.</li>
        </>
      }
      dashboardPasteStep="Paste the base64 value from the terminal command above and save."
      terminalPromptHint={
        <>
          Use the base64 value of <code>login:password</code> when prompted.
        </>
      }
    />
  );
}
