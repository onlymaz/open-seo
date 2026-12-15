import { AuditService } from "@/server/features/audit/services/AuditService";
import {
  getAuditIssueGroups,
  listAuditIssueSamplesByType,
} from "@/server/features/audit/repositories/auditResultsQueries";
import type { CheckupIssueGroup } from "@/shared/checkup";

// The Website check-up's one read: the latest check, its problems with a few
// example pages each, and the check before it so the page can show progress.
// Reads only the project's own audits; starts nothing and costs nothing.

const SAMPLE_PAGES = 5;

type CheckView = {
  auditId: string;
  startUrl: string;
  status: "running" | "completed" | "failed";
  pagesCrawled: number;
  pagesTotal: number;
  startedAt: string;
  completedAt: string | null;
};

async function groupsWithSamples(auditId: string) {
  const [groups, sampleRows] = await Promise.all([
    getAuditIssueGroups(auditId),
    listAuditIssueSamplesByType(auditId, SAMPLE_PAGES),
  ]);
  const byType = new Map<string, string[]>();
  for (const row of sampleRows) {
    const urls = byType.get(row.issueType) ?? [];
    if (!urls.includes(row.pageUrl)) urls.push(row.pageUrl);
    byType.set(row.issueType, urls);
  }
  return groups.map((group) => ({
    issueType: group.issueType,
    severity: group.severity,
    count: group.count,
    samplePages: byType.get(group.issueType) ?? [],
  }));
}

export function hostOf(url: string): string | null {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function sameSite(url: string, site: string | null): boolean {
  if (!site) return true;
  return hostOf(url) === hostOf(site);
}

type HistoryEntry = Awaited<ReturnType<typeof AuditService.getHistory>>[number];

function toView(audit: HistoryEntry): CheckView {
  return {
    auditId: audit.id,
    startUrl: audit.startUrl,
    status: audit.status,
    pagesCrawled: audit.pagesCrawled,
    pagesTotal: audit.pagesTotal,
    startedAt: audit.startedAt,
    completedAt: audit.completedAt,
  };
}

export type CheckupIssueView = Awaited<
  ReturnType<typeof groupsWithSamples>
>[number];

export async function loadCheckup(project: {
  id: string;
  domain: string | null;
}) {
  const history = await AuditService.getHistory(project.id);

  // History is newest first. A project can hold checks of other sites (an
  // agency test run, say); the check-up only reads and compares checks of
  // the project's own website, or of the most recent site when it has none.
  const site =
    project.domain ?? (history[0] ? hostOf(history[0].startUrl) : null);
  const ofSite = history.filter((audit) => sameSite(audit.startUrl, site));
  const running = ofSite.find((audit) => audit.status === "running");
  const completed = ofSite.filter((audit) => audit.status === "completed");
  const latest = completed[0];
  const previous = completed[1];

  const [issues, previousGroups] = await Promise.all([
    latest ? groupsWithSamples(latest.id) : Promise.resolve([]),
    previous
      ? getAuditIssueGroups(previous.id)
      : Promise.resolve([] as CheckupIssueGroup[]),
  ]);

  return {
    domain: project.domain,
    running: running ? toView(running) : null,
    latest: latest ? toView(latest) : null,
    issues,
    previous: previous
      ? {
          completedAt: previous.completedAt,
          groups: previousGroups.map((group) => ({
            issueType: group.issueType,
            severity: group.severity,
            count: group.count,
          })),
        }
      : null,
  };
}
