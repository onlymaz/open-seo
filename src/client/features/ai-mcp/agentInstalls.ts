import { ClaudeIcon, OpenAIIcon } from "./AgentIcons";

// newChatUrl opens a new chat with the prompt filled in. Neither link is
// documented by its chat app.
export const CHAT_APPS = [
  {
    agent: "chatgpt",
    name: "ChatGPT",
    newChatUrl: (prompt: string) =>
      `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`,
    Icon: OpenAIIcon,
    setupSteps: [
      "On chatgpt.com, open Settings and turn on Developer mode (under Apps or Security).",
      "Open Plugins (or Apps), press + and choose to create your own connection.",
      "Paste the address above as the server URL, and pick OAuth for sign-in.",
      "Sign in here when the window opens, then start a new chat.",
    ],
  },
  {
    agent: "claude",
    name: "Claude",
    newChatUrl: (prompt: string) =>
      `https://claude.ai/new?q=${encodeURIComponent(prompt)}`,
    Icon: ClaudeIcon,
    setupSteps: [
      "In Claude, open Settings or Customize, then Connectors.",
      "Choose Add custom connector.",
      "Paste the address above, then press Add.",
      "Press Connect, sign in here when the window opens, then start a new chat.",
    ],
  },
];
