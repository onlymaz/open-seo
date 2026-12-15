import { beforeEach, describe, expect, it, vi } from "vitest";
import { SiteReportService } from "./SiteReportService";

const mocks = vi.hoisted(() => ({
  loadCheckup: vi.fn(),
  getPerformance: vi.fn(),
  listRuns: vi.fn(),
  getFindings: vi.fn(),
  findReportByTitle: vi.fn(),
  saveReport:
    vi.fn<
      (saved: {
        html: string;
        reportId?: string;
      }) => Promise<{ reportId: string }>
    >(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/checkup/loadCheckup", () => ({
  loadCheckup: mocks.loadCheckup,
  sameSite: (url: string, site: string) => new URL(url).hostname === site,
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance: mocks.getPerformance },
  GscNotConnectedError: class GscNotConnectedError extends Error {},
  isExpectedGrantFailure: (error: Error) => error.message === "expired",
}));
vi.mock("@/server/agency/runtime", () => ({
  createAgencyRuntime: () => ({
    store: { listRuns: mocks.listRuns, getFindings: mocks.getFindings },
  }),
}));
vi.mock("@/server/portal/workspaceVault", () => ({
  getPortalBrandConfig: async () => ({ brandName: "Acme SEO" }),
}));
vi.mock("@/server/features/reports/repositories/ReportRepository", () => ({
  ReportRepository: { findReportByTitle: mocks.findReportByTitle },
}));
vi.mock("@/server/features/reports/services/ReportService", () => ({
  ReportService: { saveReport: mocks.saveReport },
}));

const create = () =>
  SiteReportService.createSiteReport({
    project: { id: "p1", domain: "acme.ie" },
    organizationId: "o1",
    userId: "u1",
  });
const savedHtml = (): string => mocks.saveReport.mock.calls[0][0].html;

const checked = {
  latest: {
    startUrl: "https://acme.ie/",
    pagesCrawled: 12,
    startedAt: "2026-12-14T08:00:00Z",
    completedAt: "2026-12-14T08:05:00Z",
  },
  issues: [],
};

beforeEach(() => {
  mocks.loadCheckup.mockResolvedValue(checked);
  mocks.getPerformance.mockRejectedValue(new Error("expired"));
  mocks.listRuns.mockResolvedValue([]);
  mocks.getFindings.mockResolvedValue([]);
  mocks.findReportByTitle.mockResolvedValue(null);
  mocks.saveReport.mockResolvedValue({ reportId: "r1" });
});

describe("SiteReportService.createSiteReport", () => {
  it("leaves the Google section out when Google isn't connected", async () => {
    await create();
    expect(savedHtml()).toContain("Website check-up");
    expect(savedHtml()).not.toContain("How people find you on Google");
  });

  it("fails on a Google outage instead of saving a thinner report", async () => {
    mocks.getPerformance.mockRejectedValue(new Error("503"));
    await expect(create()).rejects.toThrow("503");
    expect(mocks.saveReport).not.toHaveBeenCalled();
  });

  it("lists only suggestions approved for the project's own site", async () => {
    const run = { status: "completed", stage: "approved" };
    mocks.listRuns.mockResolvedValue([
      { ...run, id: "ok", targetUrl: "https://acme.ie/" },
      { ...run, id: "other-site", targetUrl: "https://example.com/" },
      { ...run, id: "no", stage: "rejected", targetUrl: "https://acme.ie/" },
    ]);
    mocks.getFindings.mockImplementation(async (id: string) => [
      {
        status: "validated",
        evidenceJson: JSON.stringify({
          page: `https://acme.ie/${id}`,
          suggestedTitle: `Title from ${id}`,
        }),
      },
    ]);
    await create();
    expect(savedHtml()).toContain("Title from ok");
    expect(savedHtml()).not.toContain("Title from other-site");
    expect(savedHtml()).not.toContain("Title from no");
  });

  it("replaces the same day's report so its share link keeps working", async () => {
    mocks.findReportByTitle.mockResolvedValue({ id: "today" });
    await create();
    expect(mocks.saveReport.mock.calls[0][0].reportId).toBe("today");
  });

  it("saves nothing when the project has no data yet", async () => {
    mocks.loadCheckup.mockResolvedValue({ latest: null, issues: [] });
    await expect(create()).resolves.toBeNull();
    expect(mocks.saveReport).not.toHaveBeenCalled();
  });
});
