import { expect, it } from "vitest";
import { getAgentSetupPrompt } from "./agentSetupPrompt";

it("sends the agent to this deployment and to no other product", () => {
  const prompt = getAgentSetupPrompt("https://seo.example.com");
  expect(prompt).toContain("https://seo.example.com/mcp");
  expect(prompt).toContain("https://seo.example.com/settings");
  expect(prompt).not.toMatch(/\{\{|openseo/i);
});
