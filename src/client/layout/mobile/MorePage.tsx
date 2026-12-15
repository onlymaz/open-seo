import {
  ChevronDown,
  CircleHelp,
  CreditCard,
  Globe,
  Settings,
  Wrench,
} from "lucide-react";
import { cn } from "cn";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/client/components/PageHeader";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { GoogleGlyphMuted } from "@/client/features/gsc/GoogleGlyph";
import { useAdvancedTools } from "@/client/navigation/advanced-tools";
import { getProjectNavGroups } from "@/client/navigation/items";
import {
  isEveryAppClientAuthMode,
  isHostedClientAuthMode,
} from "@/lib/auth-mode";
import { BILLING_ROUTE } from "@/shared/billing";
import { TAB_PATHS } from "./MobileTabBar";
import {
  LIST_ROW_CLASS,
  ListGroup,
  ListRow,
  ListRowContent,
} from "./GroupedList";

const TAB_SET = new Set<string>(TAB_PATHS);
const everyApp = isEveryAppClientAuthMode();

/** The phone's More tab: every page that isn't a tab, as iOS grouped lists. */
export function MorePage({ projectId }: { projectId: string }) {
  const site = useQuery(projectsQueryOptions()).data?.find(
    (project) => project.id === projectId,
  );
  const tools = useAdvancedTools(false);
  const groups = getProjectNavGroups(projectId)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !TAB_SET.has(item.to)),
    }))
    .filter((group) => group.items.length > 0);
  const simple = groups.filter((group) => !group.advanced);
  const expert = groups.filter((group) => group.advanced);

  return (
    <div className="px-4 pt-1 pb-8 md:px-6 md:py-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="More" />

        <ListGroup title="Your website">
          <ListRow
            to="/projects"
            icon={Globe}
            tone="blue"
            label={site?.domain ?? site?.name ?? "Your website"}
            hint="Change or add a website"
          />
          <ListRow
            to="/p/$projectId/settings/integrations"
            params={{ projectId }}
            icon={GoogleGlyphMuted}
            tone="green"
            label="Connect Google"
            hint="See your real Google numbers here"
          />
          {simple.flatMap((group) =>
            group.items.map((item) => <ListRow key={item.to} {...item} />),
          )}
        </ListGroup>

        <ListGroup title="Your account">
          <ListRow
            to="/settings"
            icon={Settings}
            tone="sky"
            label="Settings"
            hint="Your details, team and theme"
          />
          {everyApp ? null : (
            <ListRow
              to={isHostedClientAuthMode() ? BILLING_ROUTE : "/plans"}
              icon={CreditCard}
              tone="green"
              label="Plan and billing"
              hint="See or change your plan"
            />
          )}
          <ListRow
            to="/support"
            icon={CircleHelp}
            tone="amber"
            label="Help"
            hint="Ask us a question"
          />
        </ListGroup>

        <ListGroup>
          <li>
            <button
              type="button"
              onClick={tools.toggle}
              aria-expanded={tools.show}
              className={LIST_ROW_CLASS}
            >
              <ListRowContent
                icon={Wrench}
                tone="orange"
                label="Expert tools"
                hint="For people who know SEO. You can skip these."
              />
              <ChevronDown
                className={cn(
                  "size-5 shrink-0 text-muted-foreground/60 transition-transform",
                  tools.show && "rotate-180",
                )}
                aria-hidden
              />
            </button>
          </li>
        </ListGroup>

        {tools.show
          ? expert.map((group) => (
              <ListGroup key={group.label} title={group.label}>
                {group.items.map((item) => (
                  <ListRow key={item.to} {...item} />
                ))}
              </ListGroup>
            ))
          : null}
      </div>
    </div>
  );
}
