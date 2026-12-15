import { z } from "zod";
import { createAgencyRuntime } from "@/server/agency/runtime";
import {
  hostOf,
  loadCheckup,
  sameSite,
} from "@/server/features/checkup/loadCheckup";
import {
  GscNotConnectedError,
  GscService,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import {
  buildStrikingDistanceRows,
  previousPeriod,
  sumSearchTotals,
  toDimensionRows,
} from "@/server/features/gsc/searchPerformanceReport";
import { ReportRepository } from "@/server/features/reports/repositories/ReportRepository";
import { ReportService } from "@/server/features/reports/services/ReportService";
import { getPortalBrandConfig } from "@/server/portal/workspaceVault";
import {
  buildSiteReportHtml,
  reportDate,
  siteReportSummary,
  type SiteReportData,
} from "@/shared/site-report";

// The report the app writes itself, for people without an AI agent: the latest
// check-up, Google's numbers and the suggestions they approved. Reads only the
// project's own data, buys nothing, and leaves out whatever has no data.

const DAYS_ROW_LIMIT = 200;
const TOP_SEARCHES = 10;
const NEAR_TOP_FETCH_LIMIT = 1000;
const APPROVED_RUNS_READ = 50;
const MAX_APPROVED = 10;

type Project = { id: string; domain: string | null };

async function loadGoogle(
  projectId: string,
): Promise<SiteReportData["google"]> {
  const { startDate, endDate } = resolveDateRange({
    dateRange: "last_28_days",
  });
  const prev = previousPeriod(startDate, endDate);
  const current = { projectId, startDate, endDate };
  try {
    const [days, previousDays, queries, queryPages] = await Promise.all([
      GscService.getPerformance({
        ...current,
        dimensions: ["date"],
        rowLimit: DAYS_ROW_LIMIT,
      }),
      GscService.getPerformance({
        projectId,
        startDate: prev.startDate,
        endDate: prev.endDate,
        dimensions: ["date"],
        rowLimit: DAYS_ROW_LIMIT,
      }),
      GscService.getPerformance({
        ...current,
        dimensions: ["query"],
        rowLimit: TOP_SEARCHES,
      }),
      GscService.getPerformance({
        ...current,
        dimensions: ["query", "page"],
        rowLimit: NEAR_TOP_FETCH_LIMIT,
      }),
    ]);
    return {
      startDate,
      endDate,
      totals: sumSearchTotals(days.rows),
      previous: sumSearchTotals(previousDays.rows),
      topSearches: toDimensionRows(queries.rows).map((row) => ({
        query: row.key,
        clicks: row.clicks,
        impressions: row.impressions,
        position: row.position,
      })),
      nearTop: buildStrikingDistanceRows(queryPages.rows),
    };
  } catch (error) {
    // Not connected or expired: the report goes out without this section. A
    // real Google fault still fails, rather than saving a thinner report.
    if (error instanceof GscNotConnectedError || isExpectedGrantFailure(error))
      return null;
    throw error;
  }
}

const suggestionSchema = z.object({
  page: z.string().optional(),
  targetUrl: z.string().optional(),
  currentTitle: z.string().optional(),
  suggestedTitle: z.string().optional(),
  currentDescription: z.string().optional(),
  suggestedDescription: z.string().optional(),
});

function parseSuggestion(raw: string) {
  try {
    const parsed = suggestionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Titles and descriptions the owner approved, newest decision per page. */
async function loadApproved(
  project: Project,
): Promise<SiteReportData["approved"]> {
  const { store } = createAgencyRuntime();
  const runs = (await store.listRuns(project.id, APPROVED_RUNS_READ)).filter(
    (run) =>
      run.status === "completed" &&
      run.stage === "approved" &&
      // A project can hold test runs on other sites.
      sameSite(run.targetUrl, project.domain),
  );
  const byPage = new Map<string, SiteReportData["approved"][number]>();
  for (const run of runs) {
    if (byPage.size >= MAX_APPROVED) break;
    for (const finding of await store.getFindings(run.id)) {
      if (finding.status !== "validated") continue;
      const evidence = parseSuggestion(finding.evidenceJson);
      if (!evidence?.suggestedTitle && !evidence?.suggestedDescription)
        continue;
      const page = evidence.page ?? evidence.targetUrl ?? run.targetUrl;
      if (byPage.has(page) || byPage.size >= MAX_APPROVED) continue;
      byPage.set(page, {
        page,
        currentTitle: evidence.currentTitle || null,
        suggestedTitle: evidence.suggestedTitle || null,
        currentDescription: evidence.currentDescription || null,
        suggestedDescription: evidence.suggestedDescription || null,
      });
    }
  }
  return [...byPage.values()];
}

/**
 * Builds and saves the report. Making it again the same day replaces that
 * day's report, so its share link keeps working and the list stays short.
 * Returns null when there is nothing to report on yet.
 */
async function createSiteReport(input: {
  project: Project;
  organizationId: string;
  userId: string;
}) {
  const { project } = input;
  const [checkup, google, approved, brand] = await Promise.all([
    loadCheckup(project),
    loadGoogle(project.id),
    loadApproved(project),
    getPortalBrandConfig(),
  ]);
  const { latest } = checkup;
  if (!latest && !google) return null;

  const createdAt = new Date();
  const data: SiteReportData = {
    site:
      project.domain ??
      (latest ? hostOf(latest.startUrl) : null) ??
      "Your website",
    brandName: brand.brandName,
    createdAt,
    checkup: latest
      ? {
          checkedAt: latest.completedAt ?? latest.startedAt,
          pagesCrawled: latest.pagesCrawled,
          issues: checkup.issues,
        }
      : null,
    google,
    approved,
  };
  const title = `Website report: ${data.site.slice(0, 80)} (${reportDate(createdAt)})`;
  const sameDay = await ReportRepository.findReportByTitle(project.id, title);
  return ReportService.saveReport({
    projectId: project.id,
    organizationId: input.organizationId,
    reportId: sameDay?.id,
    title,
    summary: siteReportSummary(data),
    html: buildSiteReportHtml(data),
    skill: "Website report",
    createdBy: brand.brandName,
    createdByUserId: input.userId,
  });
}

export const SiteReportService = { createSiteReport };
