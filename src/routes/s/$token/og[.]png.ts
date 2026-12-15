import { createFileRoute } from "@tanstack/react-router";
import { ReportRepository } from "@/server/features/reports/repositories/ReportRepository";
import {
  SHARE_TOKEN_PATTERN,
  sharesEnabled,
} from "@/server/features/reports/shareAccess";
import { getPortalBrandConfig } from "@/server/portal/workspaceVault";
import { textResponse } from "@/shared/report-sandbox";

export async function handleReportSocialImage(
  token: string,
): Promise<Response> {
  if (!(await sharesEnabled()) || !SHARE_TOKEN_PATTERN.test(token)) {
    return textResponse("This report isn't shared.", 404);
  }
  const report = await ReportRepository.getSharedReportByToken(token);
  if (!report || report.archived) {
    return textResponse("This report isn't shared.", 404);
  }

  // Keep the renderer and WASM out of the app's eager startup graph, and do
  // not initialize either for invalid, revoked, or archived shares.
  try {
    const { renderReportSocialImage } =
      await import("@/server/features/reports/reportSocialImage");
    const { brandName } = await getPortalBrandConfig();
    return await renderReportSocialImage(
      report.title,
      brandName,
      report.projectDomain,
    );
  } catch (error) {
    console.error("Report social image rendering failed", error);
    // A link preview without a picture, not somebody else's picture.
    return textResponse("The preview image isn't available.", 404);
  }
}

export const Route = createFileRoute("/s/$token/og.png")({
  server: {
    handlers: {
      GET: ({ params }) => handleReportSocialImage(params.token),
    },
  },
});
