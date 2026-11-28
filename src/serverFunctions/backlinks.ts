import { createServerFn } from "@tanstack/react-start";
import { BacklinksService } from "@/server/features/backlinks/services/BacklinksService";
import { importBingWebmasterBacklinks } from "@/server/features/backlinks/services/bingWebmasterBacklinks";
import {
  getFreeFallbackOverview,
  getFreeFallbackReferringDomainsPage,
  getFreeFallbackRowsPage,
  getFreeFallbackTopPagesPage,
  importFreeBacklinksFromCsv,
  isBacklinksFallbackError,
  mergeStoredDomainsIfAny,
  mergeStoredRowsIfAny,
  mergeStoredTopPagesIfAny,
  reverifyStoredFreeBacklinks,
  verifyAndSaveFreeBacklink,
} from "@/server/features/backlinks/services/freeBacklinksProvider";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  backlinksOverviewInputSchema,
  backlinksRowsPageRequestSchema,
  importBingBacklinksInputSchema,
  importFreeBacklinksCsvInputSchema,
  referringDomainsPageRequestSchema,
  reverifyFreeBacklinksInputSchema,
  topPagesPageRequestSchema,
  verifyFreeBacklinkInputSchema,
} from "@/types/schemas/backlinks";

// Referring-domain scores aggregate multiple links and retain their own filters.
const WEB_SPAM_OPTIONS = { hideSpam: false };

export const getBacklinksOverview = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(backlinksOverviewInputSchema)
  .handler(async ({ data, context }) => {
    try {
      const profile = await BacklinksService.profileOverview(
        {
          target: data.target,
          scope: data.scope,
        },
        context,
      );
      return profile.overview;
    } catch (error) {
      if (!isBacklinksFallbackError(error)) throw error;
      return getFreeFallbackOverview(
        { target: data.target, scope: data.scope },
        context,
      );
    }
  });

export const getBacklinksRows = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(backlinksRowsPageRequestSchema)
  .handler(async ({ data, context }) => {
    const hideSpam = data.hideSpam ?? false;
    try {
      const res = await BacklinksService.profileBacklinksPage(data, context, {
        hideSpam,
      });
      return await mergeStoredRowsIfAny(data, context, res);
    } catch (error) {
      if (!isBacklinksFallbackError(error)) throw error;
      return getFreeFallbackRowsPage(data, context, hideSpam);
    }
  });

export const getBacklinksReferringDomains = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(referringDomainsPageRequestSchema)
  .handler(async ({ data, context }) => {
    try {
      const res = await BacklinksService.profileReferringDomainsPage(
        data,
        context,
        WEB_SPAM_OPTIONS,
      );
      return await mergeStoredDomainsIfAny(data, context, res);
    } catch (error) {
      if (!isBacklinksFallbackError(error)) throw error;
      return getFreeFallbackReferringDomainsPage(
        data,
        context,
        WEB_SPAM_OPTIONS.hideSpam,
      );
    }
  });

export const getBacklinksTopPages = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(topPagesPageRequestSchema)
  .handler(async ({ data, context }) => {
    try {
      const res = await BacklinksService.profileTopPagesPage(data, context);
      return await mergeStoredTopPagesIfAny(data, context, res);
    } catch (error) {
      if (!isBacklinksFallbackError(error)) throw error;
      return getFreeFallbackTopPagesPage(data, context);
    }
  });

export const verifyFreeBacklinkUrl = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(verifyFreeBacklinkInputSchema)
  .handler(({ data, context }) =>
    verifyAndSaveFreeBacklink({
      organizationId: context.organizationId,
      target: data.target,
      sourceUrl: data.sourceUrl,
    }),
  );

export const importFreeBacklinksCsv = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(importFreeBacklinksCsvInputSchema)
  .handler(({ data, context }) =>
    importFreeBacklinksFromCsv({
      organizationId: context.organizationId,
      target: data.target,
      csvContent: data.csvContent,
    }),
  );

export const reverifyFreeBacklinks = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(reverifyFreeBacklinksInputSchema)
  .handler(({ data, context }) =>
    reverifyStoredFreeBacklinks({
      organizationId: context.organizationId,
      target: data.target,
    }),
  );

export const importBingBacklinks = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(importBingBacklinksInputSchema)
  .handler(({ data, context }) =>
    importBingWebmasterBacklinks({
      organizationId: context.organizationId,
      target: data.target,
      apiKey: data.apiKey,
    }),
  );
