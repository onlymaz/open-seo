import { BRAND_NAME } from "@/shared/brand";
import setupPrompt from "./agentSetupPrompt.md?raw";

/** The setup text a customer pastes into their agent, for this deployment. */
export function getAgentSetupPrompt(origin: string) {
  return setupPrompt
    .trim()
    .replaceAll("{{ORIGIN}}", origin)
    .replaceAll("{{BRAND}}", BRAND_NAME)
    .replaceAll("{{SLUG}}", BRAND_NAME.toLowerCase().replaceAll(/\W+/g, "-"));
}
