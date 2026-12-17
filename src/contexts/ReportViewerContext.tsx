import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { jsPDF } from "jspdf";
import { AlertTriangle, Download, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/contexts/SettingsContext";
import { buildBooks } from "@/utils/accounting";
import { buildReport, reportTitle, type ReportRequest } from "@/utils/pdfReports";
import { cutoverMessage, fetchBooksConfig, firstBookDay } from "@/lib/books";

export type SavedReports = { canceled: true } | { error: string } | { folder: string; count: number };

/** A report built as a PDF file. */
export type ReportFile = { name: string; data: Uint8Array };
/** A report built as a file, or why it couldn't be (`beforeCutover`: its dates are in the paper registers). */
export type BuiltReport = ReportFile | { error: string; beforeCutover?: boolean };

interface ReportViewerContextType {
  /** Reloads the records, builds the report and shows it, with a Download button. */
  openReport: (request: ReportRequest) => void;
  /**
   * Reloads the records and builds each report as a PDF file, in the order asked; one that can't
   * be made (e.g. dated before the cut-over) comes back as its reason.
   */
  buildReportFiles: (requests: ReportRequest[]) => Promise<BuiltReport[]>;
  /**
   * Asks for a folder (the dialog titled `title`), reloads the records, builds the reports and
   * saves them there as PDFs, in `subfolder`. Reports dated before the cut-over are left out.
   */
  saveReports: (requests: ReportRequest[], subfolder: string, title: string) => Promise<SavedReports>;
  /** Opens the folder the reports were last saved in. */
  openSavedFolder: () => Promise<void>;
}

type SaveBridge = {
  pickReportsFolder?: (title: string) => Promise<{ canceled?: boolean; folder?: string; error?: string }>;
  saveReports?: (subfolder: string, files: { name: string; data: Uint8Array }[]) => Promise<{ folder?: string; error?: string }>;
  openReportsFolder?: () => Promise<{ success?: boolean; error?: string }>;
};
const bridge = () => (window as unknown as { electronAPI?: SaveBridge }).electronAPI;

/**
 * Records up to the cut-over are in the paper registers, so a report's period starts the day after
 * it; a report as at the cut-over date itself shows the opening balances. A string: why the report
 * can't be made.
 */
function fitToBooks(asked: ReportRequest, cutoverDate: string | null, dateFormat: string): ReportRequest | string {
  if (!cutoverDate) return asked;
  const p = asked.period;
  if (p.to < cutoverDate) return cutoverMessage(cutoverDate, dateFormat).replace("Choose a date", "Choose a report date");
  const first = firstBookDay(cutoverDate);
  const from = p.to === cutoverDate ? null : !p.from || p.from < first ? first : p.from;
  return { ...asked, period: { from, to: p.to } };
}

const ReportViewerContext = createContext<ReportViewerContextType | undefined>(undefined);

type Viewing =
  | { request: ReportRequest; stage: "loading" }
  | { request: ReportRequest; stage: "ready"; doc: jsPDF; filename: string; subtitle: string; url: string }
  | { request: ReportRequest; stage: "error"; error: string };

export function ReportViewerProvider({ children }: { children: ReactNode }) {
  const { members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit, refreshData } = useOrganization();
  const { settings } = useSettings();
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [refreshed, setRefreshed] = useState<{ id: number; request: ReportRequest } | null>(null);
  // Identifies the latest request, so a report still building when the viewer is closed or
  // another report is opened is discarded.
  const requestId = useRef(0);

  const openReport = async (asked: ReportRequest) => {
    const id = ++requestId.current;
    let request = asked;
    try {
      const { cutoverDate } = await fetchBooksConfig();
      const fitted = fitToBooks(asked, cutoverDate, settings.dateFormat);
      if (typeof fitted === "string") {
        setViewing({ request: asked, stage: "error", error: fitted });
        return;
      }
      request = fitted;
    } catch {
      // No cut-over could be read: report on everything recorded.
    }
    setViewing({ request, stage: "loading" });
    try {
      await refreshData();
    } catch {
      // Build from the records already loaded.
    }
    if (requestId.current === id) setRefreshed({ id, request });
  };

  // Built here rather than in openReport so it reads the records from a render after the
  // refresh, not the ones captured when the button was clicked.
  useEffect(() => {
    if (!refreshed) return;
    const { id, request } = refreshed;
    setRefreshed(null);
    (async () => {
      try {
        const books = buildBooks({ members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit });
        const { doc, filename, subtitle } = await buildReport(books, request, settings);
        if (requestId.current !== id) return;
        setViewing({ request, stage: "ready", doc, filename, subtitle, url: URL.createObjectURL(doc.output("blob")) });
      } catch (err: unknown) {
        if (requestId.current !== id) return;
        setViewing({ request, stage: "error", error: err instanceof Error ? err.message : "Failed to generate report" });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshed]);

  // Reports built as files (to save in a folder, or send): like a viewed report, from a render
  // after the refresh. Jobs queue, so two asked for at once are both built.
  const [buildJobs, setBuildJobs] = useState<{ requests: (ReportRequest | string)[]; resolve: (files: BuiltReport[]) => void }[]>([]);

  const buildReportFiles = async (requests: ReportRequest[]): Promise<BuiltReport[]> => {
    let fitted: (ReportRequest | string)[] = requests;
    try {
      const { cutoverDate } = await fetchBooksConfig();
      fitted = requests.map((r) => fitToBooks(r, cutoverDate, settings.dateFormat));
    } catch {
      // No cut-over could be read: report on everything recorded.
    }
    if (fitted.every((r) => typeof r === "string")) return fitted.map((error) => ({ error: error as string, beforeCutover: true }));
    try {
      await refreshData();
    } catch {
      // Build from the records already loaded.
    }
    return new Promise((resolve) => setBuildJobs((jobs) => [...jobs, { requests: fitted, resolve }]));
  };

  useEffect(() => {
    if (!buildJobs.length) return;
    const jobs = buildJobs;
    setBuildJobs([]);
    const books = buildBooks({ members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit });
    for (const job of jobs) {
      (async () => {
        const files: BuiltReport[] = [];
        for (const request of job.requests) {
          if (typeof request === "string") {
            files.push({ error: request, beforeCutover: true });
            continue;
          }
          try {
            const { doc, filename } = await buildReport(books, request, settings);
            files.push({ name: filename, data: new Uint8Array(doc.output("arraybuffer")) });
          } catch (err: unknown) {
            files.push({ error: err instanceof Error ? err.message : "The report could not be made." });
          }
        }
        job.resolve(files);
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildJobs]);

  const saveReports = async (requests: ReportRequest[], subfolder: string, title: string): Promise<SavedReports> => {
    const api = bridge();
    if (!api?.pickReportsFolder || !api.saveReports) return { error: "Saving reports to a folder needs the MSO desktop app." };
    const picked = await api.pickReportsFolder(title);
    if (picked.error) return { error: picked.error };
    if (picked.canceled || !picked.folder) return { canceled: true };
    try {
      const built = await buildReportFiles(requests);
      const failed = built.find((f) => "error" in f && !f.beforeCutover);
      if (failed && "error" in failed) return { error: failed.error };
      // Those dated before the cut-over are left out: that year is in the paper registers.
      const files = built.filter((f): f is ReportFile => "name" in f);
      if (!files.length) return { error: "These reports are all dated before the cut-over: that year is in the paper registers." };
      const res = await api.saveReports(subfolder, files);
      return res.error || !res.folder ? { error: res.error ?? "The reports could not be saved." } : { folder: res.folder, count: files.length };
    } catch (err: unknown) {
      return { error: err instanceof Error ? err.message : "The reports could not be saved." };
    }
  };

  const openSavedFolder = async () => {
    const res = await bridge()?.openReportsFolder?.();
    if (res?.error) toast.error("Could not open the folder", { description: res.error });
  };

  const url = viewing?.stage === "ready" ? viewing.url : null;
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const close = () => {
    requestId.current++;
    setViewing(null);
  };

  const download = () => {
    if (viewing?.stage !== "ready") return;
    viewing.doc.save(viewing.filename);
    toast.success("Report downloaded", { description: viewing.filename });
  };

  const title = viewing ? reportTitle(viewing.request.kind) : "";

  return (
    <ReportViewerContext.Provider value={{ openReport, buildReportFiles, saveReports, openSavedFolder }}>
      {children}
      <Dialog open={!!viewing} onOpenChange={(o) => { if (!o) close(); }}>
        <DialogContent className="flex h-[92vh] w-[96vw] max-w-[1200px] flex-col gap-0 overflow-hidden p-0">
          <div className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3 pr-14">
            <FileText className="h-5 w-5 shrink-0 text-tone" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate">{title}</DialogTitle>
              <DialogDescription className="figure truncate">
                {viewing?.stage === "ready" ? viewing.filename : viewing?.stage === "error" ? "Could not generate this report" : "Loading the latest records…"}
              </DialogDescription>
            </div>
            <Button className="shrink-0" onClick={download} disabled={viewing?.stage !== "ready"}>
              <Download /> Download PDF
            </Button>
          </div>
          <div className="min-h-0 flex-1 bg-muted">
            {viewing?.stage === "ready" ? (
              <iframe title={title} src={viewing.url} className="h-full w-full border-0" />
            ) : viewing?.stage === "error" ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                <AlertTriangle className="h-6 w-6 text-destructive" aria-hidden="true" />
                <p className="text-body-md font-medium text-foreground">{viewing.error}</p>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2">
                <Loader2 className="h-6 w-6 animate-spin text-tone" aria-hidden="true" />
                <p className="text-body-md text-muted-foreground">Preparing report…</p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </ReportViewerContext.Provider>
  );
}

export function useReportViewer() {
  const ctx = useContext(ReportViewerContext);
  if (!ctx) throw new Error("useReportViewer must be used within ReportViewerProvider");
  return ctx;
}
