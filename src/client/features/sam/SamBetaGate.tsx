import { Link } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { GateCard } from "@/client/components/GateCard";
import { Button } from "@/client/components/ui/button";

/**
 * Shown on the chat route until the user starts using the assistant once. It
 * is new, so it says so and offers the same tools inside the user's own AI app.
 */
export function SamBetaGate({ onContinue }: { onContinue: () => void }) {
  return (
    <GateCard
      icon={Sparkles}
      title="Ask the AI assistant"
      description={
        <p>
          Ask about your website in plain words, and it answers from your own
          data. It&apos;s new, so please double-check important answers.
        </p>
      }
      actions={
        <>
          <Button size="lg" onClick={onContinue}>
            Start chatting
          </Button>
          <Button
            size="lg"
            variant="ghost"
            nativeButton={false}
            render={<Link to="/ai" />}
          >
            Use ChatGPT or Claude instead
          </Button>
        </>
      }
    />
  );
}
