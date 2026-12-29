import { ChevronDown, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useReportViewer } from "@/contexts/ReportViewerContext";
import { todayKey } from "@/utils/accounting";
import type { ReportRequest } from "@/utils/pdfReports";

/** A page's PDF reports in one "Reports" menu, for a page with several (one alone: ViewReportButton). */
export default function ReportsMenu({ reports }: { reports: { label: string; request: Omit<ReportRequest, "period"> }[] }) {
  const { openReport } = useReportViewer();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <FileText aria-hidden /> Reports <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {reports.map((r) => (
          <DropdownMenuItem key={r.label} onSelect={() => openReport({ period: { from: null, to: todayKey() }, ...r.request })}>
            <FileText className="text-tone" aria-hidden /> {r.label} (PDF)
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
