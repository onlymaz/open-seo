import { AuditResultsService } from "@/server/features/audit/services/AuditResultsService";
import { AuditService } from "@/server/features/audit/services/AuditService";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { asAppError } from "@/server/lib/errors";
import {
  TaskService,
  type TaskRow,
  toPublicTask,
  toPublicTaskEvent,
} from "@/server/platform/tasks/TaskService";
import { WebhookService } from "@/server/platform/webhooks/WebhookService";
import { AUDIT_RULE_SET_VERSION } from "@/shared/audit-issues";
import { mapAppErrorToApiResponse, parseJsonBody } from "./accountHandlers";
import { toPublicAuditIssue, toPublicAuditPage } from "./auditDto";
import type { PublicApiCaller } from "./auth";
import { apiError, apiOk } from "./envelope";
import { createSiteAuditRequestSchema, paginationQuerySchema } from "./schemas";

const FIRST_PARTY_AUDIT_SOURCE = (observedAt = new Date().toISOString()) => ({
  collection_method: "first_party_crawl",
  observed_at: observedAt,
  license_class: "first_party",
  transformation_version: AUDIT_RULE_SET_VERSION,
  source_id: "first-party/site-audit",
});

export async function handleSiteAuditCreate(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = createSiteAuditRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return apiError({
      code: "INVALID_REQUEST",
      message: "Invalid site audit request payload.",
      requestId,
      details: parsed.error.issues.map((i) => ({
        field: i.path.join("."),
        issue: i.message,
      })),
      request,
    });
  }

  const project = await ProjectRepository.getProjectForOrganization(
    parsed.data.project_id,
    caller.organizationId,
  );
  if (!project) {
    return apiError({
      code: "PERMISSION_DENIED",
      message: "Project not accessible in this organization.",
      requestId,
      request,
    });
  }

  const idempotencyKey = request.headers.get("idempotency-key")?.trim() || null;
  const { task, reused } = await TaskService.createOrReuseTask({
    organizationId: caller.organizationId,
    projectId: project.id,
    product: "site_audit",
    idempotencyKey,
    inputJson: JSON.stringify(parsed.data),
    providerId: "first-party/site-audit",
    actor: `api_key:${caller.apiKeyId}`,
  });

  if (!reused) {
    let startedAuditId: string | null = null;
    try {
      const limitTier = await AuditService.resolveAuditLimitTier({
        organizationId: caller.organizationId,
        userId: caller.userId,
        userEmail: caller.userEmail,
        projectId: project.id,
      });
      const { auditId } = await AuditService.startAudit({
        actorUserId: caller.userId,
        billingCustomer: {
          organizationId: caller.organizationId,
          userId: caller.userId,
          userEmail: caller.userEmail,
          projectId: project.id,
        },
        projectId: project.id,
        startUrl: parsed.data.start_url,
        maxPages: parsed.data.max_pages,
        lighthouseStrategy: parsed.data.lighthouse_strategy,
        renderJavaScript: parsed.data.render_javascript,
        excludePaths: parsed.data.exclude_paths,
        limitTier,
      });
      startedAuditId = auditId;
      const dataset = await TaskService.recordDatasetProvenance({
        organizationId: caller.organizationId,
        sourceId: "first-party/site-audit",
        collectionMethod: "first_party_crawl",
        licenseClass: "first_party",
        transformationVersion: AUDIT_RULE_SET_VERSION,
      });
      const { transitioned } = await TaskService.transitionTask({
        taskId: task.id,
        organizationId: caller.organizationId,
        toStatus: "running",
        resultReference: auditId,
        datasetId: dataset.id,
        reason: "Site audit workflow started",
        actor: "system",
      });
      if (!transitioned) {
        await AuditService.remove(auditId, project.id).catch((err: unknown) => {
          console.error("[api-v1] rollback audit remove failed:", err);
        });
      } else {
        await WebhookService.enqueueEvent({
          organizationId: caller.organizationId,
          eventType: "task.running",
          data: { task_id: task.id, product: "site_audit" },
        }).catch(() => undefined);
      }
    } catch (error) {
      if (startedAuditId) {
        await AuditService.remove(startedAuditId, project.id).catch(
          (err: unknown) => {
            console.error("[api-v1] failed audit cleanup error:", err);
          },
        );
      }
      await TaskService.transitionTask({
        taskId: task.id,
        organizationId: caller.organizationId,
        toStatus: "failed",
        errorCode: asAppError(error)?.code ?? "INTERNAL_ERROR",
        errorMessage: "Failed to start site audit.",
        actor: "system",
      }).catch(() => undefined);
      return mapAppErrorToApiResponse(error, requestId);
    }
  }

  const latest = await TaskService.getTaskForOrg(
    task.id,
    caller.organizationId,
  );
  const effective = latest ?? task;
  return apiOk(
    { task: toPublicTask(effective), reused },
    {
      requestId,
      status: 202,
      source: FIRST_PARTY_AUDIT_SOURCE(effective.createdAt),
      request,
    },
  );
}

/** The task's audit, or "gone" when the audit or its project was deleted. */
async function loadTaskAudit(task: TaskRow) {
  if (!task.projectId || !task.resultReference) {
    return task.status === "running" ? "gone" : null;
  }
  try {
    return await AuditService.getStatus(task.resultReference, task.projectId);
  } catch (error) {
    return asAppError(error)?.code === "NOT_FOUND" ? "gone" : null;
  }
}

async function resolveSyncedAuditTask(taskId: string, organizationId: string) {
  const task = await TaskService.getTaskForOrg(taskId, organizationId);
  if (!task || task.product !== "site_audit") return null;
  const loaded = await loadTaskAudit(task);
  const audit = loaded === "gone" ? null : loaded;
  if (loaded && task.status === "running") {
    if (audit?.status === "completed") {
      const { transitioned } = await TaskService.transitionTask({
        taskId: task.id,
        organizationId,
        toStatus: "succeeded",
        reason: "Site audit completed",
      });
      if (transitioned) {
        await WebhookService.enqueueEvent({
          organizationId,
          eventType: "site_audit.completed",
          data: { task_id: task.id, pages_crawled: audit.pagesCrawled },
        }).catch(() => undefined);
      }
    } else if (!audit || audit.status === "failed") {
      const errorCode = audit
        ? (audit.errorCode ?? "AUDIT_FAILED")
        : "AUDIT_DELETED";
      const { transitioned } = await TaskService.transitionTask({
        taskId: task.id,
        organizationId,
        toStatus: "failed",
        errorCode,
        reason: audit ? "Site audit failed" : "Site audit was deleted",
      });
      if (transitioned) {
        await WebhookService.enqueueEvent({
          organizationId,
          eventType: "site_audit.failed",
          data: { task_id: task.id, error_code: errorCode },
        }).catch(() => undefined);
      }
    }
  }
  const refreshed = await TaskService.getTaskForOrg(taskId, organizationId);
  return { task: refreshed ?? task, audit };
}

export async function handleSiteAuditGet(
  caller: PublicApiCaller,
  taskId: string,
  requestId: string,
) {
  const resolved = await resolveSyncedAuditTask(taskId, caller.organizationId);
  if (!resolved) {
    return apiError({
      code: "TASK_NOT_FOUND",
      message: "Site audit task not found.",
      requestId,
    });
  }
  const rawSummary =
    resolved.task.projectId && resolved.task.resultReference
      ? await AuditResultsService.getSummary(
          resolved.task.resultReference,
          resolved.task.projectId,
        ).catch(() => null)
      : null;
  const summary = rawSummary
    ? {
        page_count: rawSummary.pageCount,
        issue_count: rawSummary.issueCount,
        issue_groups: rawSummary.issueGroups,
        fetch_class_counts: rawSummary.fetchClassCounts,
        average_response_ms: rawSummary.averageResponseMs,
        canonical_host: rawSummary.canonicalHost,
      }
    : null;
  return apiOk(
    {
      task: toPublicTask(resolved.task),
      progress: resolved.audit
        ? {
            status: resolved.audit.status,
            pages_crawled: resolved.audit.pagesCrawled,
            pages_total: resolved.audit.pagesTotal,
            current_phase: resolved.audit.currentPhase,
            started_at: resolved.audit.startedAt,
            completed_at: resolved.audit.completedAt,
          }
        : null,
      summary,
    },
    { requestId, source: FIRST_PARTY_AUDIT_SOURCE(resolved.task.createdAt) },
  );
}

export async function handleSiteAuditSubresource(
  url: URL,
  caller: PublicApiCaller,
  taskId: string,
  resource: "pages" | "issues",
  requestId: string,
) {
  const resolved = await resolveSyncedAuditTask(taskId, caller.organizationId);
  if (!resolved || !resolved.task.projectId || !resolved.task.resultReference) {
    return apiError({
      code: "TASK_NOT_FOUND",
      message: "Site audit task not found.",
      requestId,
    });
  }
  const paging = paginationQuerySchema.safeParse({
    page: url.searchParams.get("page") ?? 1,
    page_size: url.searchParams.get("page_size") ?? 50,
  });
  if (!paging.success) {
    return apiError({
      code: "INVALID_REQUEST",
      message: "Invalid pagination query.",
      requestId,
    });
  }
  const data =
    resource === "pages"
      ? await AuditResultsService.getPages(
          {
            auditId: resolved.task.resultReference,
            page: paging.data.page,
            pageSize: paging.data.page_size,
            sort: "url",
            order: "asc",
            status: "all",
            fetchClass: "all",
            missingAlt: "all",
          },
          resolved.task.projectId,
        ).then((result) => ({
          rows: result.rows.map(toPublicAuditPage),
          total_count: result.totalCount,
          page: paging.data.page,
          page_size: paging.data.page_size,
        }))
      : await AuditResultsService.getIssues(
          {
            auditId: resolved.task.resultReference,
            page: paging.data.page,
            pageSize: paging.data.page_size,
          },
          resolved.task.projectId,
        ).then((issues) => ({
          rows: issues.map(toPublicAuditIssue),
          page: paging.data.page,
          page_size: paging.data.page_size,
        }));
  return apiOk(data, {
    requestId,
    source: FIRST_PARTY_AUDIT_SOURCE(resolved.task.createdAt),
  });
}

export async function handleSiteAuditCancel(
  caller: PublicApiCaller,
  taskId: string,
  requestId: string,
) {
  const task = await TaskService.getTaskForOrg(taskId, caller.organizationId);
  if (!task || task.product !== "site_audit") {
    return apiError({
      code: "TASK_NOT_FOUND",
      message: "Site audit task not found.",
      requestId,
    });
  }
  // Claim cancellation atomically BEFORE touching the audit so a racing
  // completion never loses its paid/completed crawl results.
  const { task: updated, transitioned } = await TaskService.transitionTask({
    taskId: task.id,
    organizationId: caller.organizationId,
    toStatus: "cancelled",
    reason: "Cancelled by API caller",
    actor: `api_key:${caller.apiKeyId}`,
  });
  if (transitioned) {
    if (task.projectId && task.resultReference && task.status === "running") {
      await AuditService.remove(task.resultReference, task.projectId).catch(
        (error: unknown) => {
          console.error("[api-v1] audit cancel remove failed:", error);
        },
      );
    }
    await WebhookService.enqueueEvent({
      organizationId: caller.organizationId,
      eventType: "task.cancelled",
      data: { task_id: task.id, product: task.product },
    }).catch(() => undefined);
  }
  return apiOk({ task: toPublicTask(updated) }, { requestId });
}

export async function handleTaskGet(
  caller: PublicApiCaller,
  taskId: string,
  requestId: string,
) {
  const task = await TaskService.getTaskForOrg(taskId, caller.organizationId);
  if (!task) {
    return apiError({
      code: "TASK_NOT_FOUND",
      message: "Task not found.",
      requestId,
    });
  }
  const events = await TaskService.listTaskEvents(
    taskId,
    caller.organizationId,
  );
  return apiOk(
    { task: toPublicTask(task), events: events.map(toPublicTaskEvent) },
    { requestId },
  );
}

export async function syncOpenSiteAuditTasks(limit = 25): Promise<number> {
  const openTasks = await TaskService.listRunningTasksByProduct(
    "site_audit",
    limit,
  );
  let synced = 0;
  for (const task of openTasks) {
    try {
      const result = await resolveSyncedAuditTask(task.id, task.organizationId);
      if (result && result.task.status !== "running") synced += 1;
    } catch (error) {
      console.warn(
        "[api-v1] background audit task sync failed:",
        task.id,
        error,
      );
    }
  }
  return synced;
}
