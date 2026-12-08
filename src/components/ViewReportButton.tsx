import { FileText } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useReportViewer } from "@/contexts/ReportViewerContext";
import { todayKey } from "@/utils/accounting";
import type { ReportRequest } from "@/utils/pdfReports";

interface ViewReportButtonProps extends Omit<ButtonProps, "onClick"> {
  /** Defaults to since inception, as at today; the Reports page offers other periods. */
  request: Omit<ReportRequest, "period"> & Partial<Pick<ReportRequest, "period">>;
  /** The report's name; "(PDF)" is added after it unless it is there already. */
  label: string;
}

/**
 * Opens a PDF report in the in-app viewer, where it can be downloaded: an outline button with the
 * document icon, "Reserve Fund Ledger (PDF)".
 */
export default function ViewReportButton({ request, label, variant = "outline", size = "sm", ...props }: ViewReportButtonProps) {
  const { openReport } = useReportViewer();
  const text = /\(PDF\)\s*$/i.test(label) ? label : `${label} (PDF)`;
  return (
    <Button
      variant={variant}
      size={size}
      onClick={() => openReport({ period: { from: null, to: todayKey() }, ...request })}
      {...props}
    >
      <FileText aria-hidden="true" /> {text}
    </Button>
  );
}
