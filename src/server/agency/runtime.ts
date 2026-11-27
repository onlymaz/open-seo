/**
 * Production wiring for the slice.
 *
 * Everything the orchestrator needs is an interface; this file is the only
 * place those interfaces meet real OpenSEO services. Tests never import it, so
 * the suite stays free of `cloudflare:workers` bindings and provider keys.
 */
import { AuditService } from "@/server/features/audit/services/AuditService";
import { GscService } from "@/server/features/gsc/services/GscService";
import {
  getAuditIssueGroups,
  listAuditIssues,
} from "@/server/features/audit/repositories/auditResultsQueries";
import { agencyStore } from "./repository";
import type {
  AgencyDeps,
  AuditGateway,
  AuditStatusView,
  GscGateway,
} from "./types";

const auditGateway: AuditGateway = {
  resolveLimitTier: (customer) => AuditService.resolveAuditLimitTier(customer),

  start: (input) =>
    AuditService.startAudit({
      actorUserId: input.actorUserId,
      billingCustomer: input.billingCustomer,
      projectId: input.projectId,
      startUrl: input.startUrl,
      maxPages: input.maxPages,
      lighthouseStrategy: input.lighthouseStrategy,
      limitTier: input.limitTier,
      renderJavaScript: input.renderJavaScript,
    }),

  status: async (auditId, projectId): Promise<AuditStatusView> => {
    const status = await AuditService.getStatus(auditId, projectId);
    return {
      id: status.id,
      startUrl: status.startUrl,
      status: status.status,
      pagesCrawled: status.pagesCrawled,
      pagesTotal: status.pagesTotal,
      currentPhase: status.currentPhase,
      errorCode: status.errorCode ?? null,
    };
  },

  issueGroups: (auditId) => getAuditIssueGroups(auditId),

  issues: (auditId, params) =>
    listAuditIssues(auditId, {
      issueType: params.issueType,
      severity: params.severity,
      page: params.page,
      pageSize: params.pageSize,
    }),
};

const gscGateway: GscGateway = {
  getPerformance: async (input) => {
    try {
      const res = await GscService.getPerformance({
        projectId: input.projectId,
        dimensions: ["query", "page"],
        dateRange: "last_28_days",
      });
      return (res.rows ?? []).map((row) => ({
        query: row.keys?.[0] ?? "",
        page: row.keys?.[1] ?? "",
        clicks: row.clicks ?? 0,
        impressions: row.impressions ?? 0,
        ctr: row.ctr ?? 0,
        position: row.position ?? 0,
      }));
    } catch {
      return [];
    }
  },
};

/**
 * `now` is injectable so a test can drive a 24-hour approval window without
 * waiting; the default is the real clock.
 */
export function createAgencyRuntime(
  now: () => Date = () => new Date(),
): AgencyDeps {
  return { store: agencyStore, audit: auditGateway, gsc: gscGateway, now };
}
