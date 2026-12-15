import { Link } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { ReportIllustration } from "@/client/components/EmptyIllustrations";
import { EmptyState } from "@/client/components/EmptyState";
import { Button } from "@/client/components/ui/button";
import { RowActionsMenu } from "@/client/components/RowActionsMenu";
import { DropdownMenuItem } from "@/client/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCard,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/client/components/ui/table";
import {
  CreateReportButton,
  formatCreatedBy,
} from "@/client/features/reports/shared";
import { formatRelativeTime } from "@/client/lib/relative-time";
import type { ReportListItem } from "@/serverFunctions/reports";
import { REPORT_APP_LIST_LIMIT } from "@/types/schemas/reports";

export function ReportsList({
  projectId,
  reports,
  onDelete,
}: {
  projectId: string;
  reports: ReportListItem[];
  onDelete: (report: ReportListItem) => void;
}) {
  if (reports.length === 0) {
    return (
      <EmptyState
        illustration={<ReportIllustration />}
        title="No reports yet"
        description="Create a report from your website check-up, your Google results and the suggestions you approved. Share it with a link or print it."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <CreateReportButton projectId={projectId} />
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link to="/ai" />}
            >
              Use your own AI agent
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-card md:hidden">
        {reports.map((report) => (
          <li key={report.id} className="flex items-center pr-1">
            <Link
              to="/p/$projectId/reports/$reportId"
              params={{ projectId, reportId: report.id }}
              className="min-w-0 flex-1 px-4 py-3 active:bg-foreground/5"
            >
              <span className="block text-[17px] leading-snug">
                {report.title}
              </span>
              <span className="text-[13px] text-muted-foreground">
                {formatRelativeTime(report.updatedAt)}
              </span>
            </Link>
            <RowActionsMenu label={`Actions for ${report.title}`}>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => onDelete(report)}
              >
                <Trash2 />
                Delete
              </DropdownMenuItem>
            </RowActionsMenu>
          </li>
        ))}
      </ul>
      <div className="max-md:hidden">
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Created by</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {reports.map((report) => (
                <TableRow key={report.id}>
                  <TableCell className="max-w-[420px]">
                    <Link
                      to="/p/$projectId/reports/$reportId"
                      params={{ projectId, reportId: report.id }}
                      className="font-medium hover:underline"
                    >
                      {report.title}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatCreatedBy(report)}
                  </TableCell>
                  {/* The template the report was written from, else the skill
                    that produced it: what a reader needs to tell two reports
                    on the same site apart. */}
                  <TableCell className="text-muted-foreground">
                    {report.templateName ?? report.skill ?? "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {formatRelativeTime(report.updatedAt)}
                  </TableCell>
                  <TableCell className="w-10 text-right">
                    <RowActionsMenu label={`Actions for ${report.title}`}>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => onDelete(report)}
                      >
                        <Trash2 />
                        Delete
                      </DropdownMenuItem>
                    </RowActionsMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      </div>
      {reports.length === REPORT_APP_LIST_LIMIT ? (
        <p className="text-xs text-muted-foreground">
          Showing the {REPORT_APP_LIST_LIMIT} most recent reports.
        </p>
      ) : null}
    </div>
  );
}
