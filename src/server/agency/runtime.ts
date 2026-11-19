/**
 * Production wiring for the slice.
 *
 * Everything the orchestrator needs is an interface; this file is the only
 * place those interfaces meet real OpenSEO services. Tests never import it, so
 * the suite stays free of `cloudflare:workers` bindings and provider keys.
 */
import { AuditService } from "@/server/features/audit/services/AuditService";
import {
  getAuditIssueGroups,
  listAuditIssues,
} from "@/server/features/audit/repositories/auditResultsQueries";
import { agencyStore } from "./repository";
import type {
  AgencyDeps,
  AuditGateway,
  AuditStatusView,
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

/**
 * `now` is injectable so a test can drive a 24-hour approval window without
 * waiting; the default is the real clock.
 */
export function createAgencyRuntime(
  now: () => Date = () => new Date(),
): AgencyDeps {
  return { store: agencyStore, audit: auditGateway, now };
}
