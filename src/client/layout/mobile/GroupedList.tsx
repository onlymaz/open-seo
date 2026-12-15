import type { ComponentProps, ReactNode } from "react";
import { createLink } from "@tanstack/react-router";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { NAV_TONE_CLASSES, type NavTone } from "@/client/navigation/items";

/** An iOS Settings-style group: a small heading over one rounded white card. */
export function ListGroup({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section>
      {title ? (
        <h2 className="mb-1.5 px-4 text-[13px] font-medium text-muted-foreground">
          {title}
        </h2>
      ) : null}
      <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-card">
        {children}
      </ul>
    </section>
  );
}

type RowProps = {
  icon: LucideIcon | ((props: { className?: string }) => ReactNode);
  tone: NavTone;
  label: string;
  hint?: string;
};

export function ListRowContent({ icon: Icon, tone, label, hint }: RowProps) {
  return (
    <>
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-[10px]",
          NAV_TONE_CLASSES[tone],
        )}
      >
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] leading-snug">{label}</span>
        {hint ? (
          <span className="block text-[13px] leading-snug text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </span>
    </>
  );
}

export const LIST_ROW_CLASS =
  "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-foreground/5";

function ListRowAnchor({
  icon,
  tone,
  label,
  hint,
  className,
  ...props
}: RowProps & Omit<ComponentProps<"a">, "children">) {
  return (
    <li>
      <a {...props} className={cn(LIST_ROW_CLASS, className)}>
        <ListRowContent icon={icon} tone={tone} label={label} hint={hint} />
        <ChevronRight
          className="size-5 shrink-0 text-muted-foreground/50"
          aria-hidden
        />
      </a>
    </li>
  );
}

/** A tappable row that opens a page. */
export const ListRow = createLink(ListRowAnchor);
