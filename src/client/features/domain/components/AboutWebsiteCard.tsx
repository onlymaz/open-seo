import { useQuery } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { Badge } from "@/client/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Skeleton } from "@/client/components/ui/skeleton";
import type { WebsiteProfile } from "@/server/features/domain/services/websiteProfile";
import { getWebsiteProfile } from "@/serverFunctions/domain";

const DAY_MS = 24 * 60 * 60 * 1000;

const formatDay = (value: string | null) =>
  value
    ? new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" })
    : "Not published";

function describeAge(registeredAt: string | null) {
  if (!registeredAt) return null;
  const years = Math.floor(
    (Date.now() - Date.parse(registeredAt)) / (365.25 * DAY_MS),
  );
  if (years < 1) return "less than a year old";
  return years === 1 ? "1 year old" : `${years} years old`;
}

function RegistrationDetails({
  registration,
}: {
  registration: WebsiteProfile["registration"];
}) {
  if (registration.status !== "found") {
    const ending = registration.domain.split(".").at(-1);
    const messages = {
      not_published: `The organisation that runs .${ending} addresses doesn't publish registration details openly.`,
      not_registered: `${registration.domain} isn't registered, so anyone could buy it.`,
      unavailable:
        "The registration service didn't answer. Try again in a few minutes.",
    };
    return (
      <p className="text-sm text-muted-foreground">
        {messages[registration.status]}
      </p>
    );
  }
  const age = describeAge(registration.registeredAt);
  const daysLeft = registration.expiresAt
    ? Math.ceil((Date.parse(registration.expiresAt) - Date.now()) / DAY_MS)
    : null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
      <dt className="text-muted-foreground">Registered</dt>
      <dd>
        {formatDay(registration.registeredAt)}
        {age ? <span className="text-muted-foreground"> · {age}</span> : null}
      </dd>
      <dt className="text-muted-foreground">Renewal due</dt>
      <dd>
        {formatDay(registration.expiresAt)}
        {daysLeft !== null && daysLeft <= 60 ? (
          <Badge variant="destructive" className="ml-2">
            {daysLeft <= 0
              ? "Expired"
              : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`}
          </Badge>
        ) : null}
      </dd>
      <dt className="text-muted-foreground">Registered through</dt>
      <dd className="break-words">
        {registration.registrar ?? "Not published"}
      </dd>
      <dt className="text-muted-foreground">Name servers</dt>
      <dd className="break-all">
        {registration.nameservers.slice(0, 4).join(", ") || "None"}
        {registration.nameservers.length > 4
          ? ` and ${registration.nameservers.length - 4} more`
          : null}
      </dd>
      <dt className="text-muted-foreground">Protection</dt>
      <dd>
        {[
          registration.transferLocked
            ? "Locked against transfer"
            : "Not locked against transfer",
          registration.dnssec ? "DNSSEC on" : "DNSSEC off",
        ].join(" · ")}
      </dd>
    </dl>
  );
}

function TechnologyDetails({
  technologies,
}: {
  technologies: WebsiteProfile["technologies"];
}) {
  if (!technologies) {
    return (
      <p className="text-sm text-muted-foreground">
        We couldn't read the home page, so we can't tell what it's built with.
      </p>
    );
  }
  if (technologies.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        The home page shows none of the common tools we look for.
      </p>
    );
  }
  const categories = [...new Set(technologies.map((tech) => tech.category))];
  return (
    <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-2 text-sm">
      {categories.map((category) => (
        <div key={category} className="contents">
          <dt className="text-muted-foreground">{category}</dt>
          <dd className="flex flex-wrap gap-1.5">
            {technologies
              .filter((tech) => tech.category === category)
              .map((tech) => (
                <Badge key={tech.name} variant="secondary">
                  {tech.name}
                </Badge>
              ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AboutWebsiteCard({
  projectId,
  domain,
}: {
  projectId: string;
  domain: string;
}) {
  const profile = useQuery({
    queryKey: ["websiteProfile", projectId, domain],
    queryFn: () => getWebsiteProfile({ data: { projectId, domain } }),
    staleTime: DAY_MS,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-3">
          <span className="flex size-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
            <Building2 className="size-4" />
          </span>
          <h2>About this website</h2>
        </CardTitle>
        <CardDescription>
          Free. From the public domain register and the live home page.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        {profile.isPending ? (
          <>
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
          </>
        ) : profile.isError ? (
          <p className="text-sm text-muted-foreground">
            We couldn't load these details. Try again in a few minutes.
          </p>
        ) : (
          <>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Domain registration</h3>
              <RegistrationDetails registration={profile.data.registration} />
            </section>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Built with</h3>
              <TechnologyDetails technologies={profile.data.technologies} />
            </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
