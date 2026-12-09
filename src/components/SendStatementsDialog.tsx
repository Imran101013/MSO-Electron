import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { FileDown, FolderOpen, Loader2, MessageCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import PeriodPicker from "@/components/PeriodPicker";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useReportViewer } from "@/contexts/ReportViewerContext";
import { useSettings } from "@/contexts/SettingsContext";
import { settledYearOf } from "@/lib/openYears";
import { resolvePeriod, type PeriodPreset } from "@/lib/reportPeriods";
import {
  finalStatementPeriod,
  loadFinalStatements,
  markFinalStatementSent,
  statementMessage,
  statementsBridge,
  type FinalStatementState,
} from "@/lib/memberStatements";
import { parseDay, todayKey, type ReportPeriod } from "@/utils/accounting";
import type { ReportRequest } from "@/utils/pdfReports";

interface SendStatementsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** One member only (from their details). Without it: every member, and each leaver still due their final statement. */
  memberId?: string | null;
}

/** A member the dialog can send a statement to. */
interface Row {
  id: string;
  name: string;
  fatherName: string;
  phone: string;
  leftOn: string | null;
  /** A leaver's final statement: their whole account, whatever period is chosen. */
  final: boolean;
}

/** A statement saved for a member, for one period. */
type Saved = { period: string; path?: string; error?: string };

const periodKey = (p: ReportPeriod) => `${p.from ?? ""}|${p.to}`;

/**
 * Send statements: each member's Member Account Statement, as a PDF, to their own WhatsApp. The
 * statements are saved in Documents\MSO statements\<today>; Send opens the member's chat with a
 * covering message typed in and the PDF on the clipboard, so Ctrl+V attaches it.
 */
export default function SendStatementsDialog({ open, onOpenChange, memberId }: SendStatementsDialogProps) {
  const { members, profitDistributions, refreshData } = useOrganization();
  const { buildReportFiles } = useReportViewer();
  const { settings } = useSettings();
  const [preset, setPreset] = useState<PeriodPreset>("open");
  const [customFrom, setCustomFrom] = useState<Date | undefined>();
  const [customTo, setCustomTo] = useState<Date | undefined>();
  const [loading, setLoading] = useState(true);
  // Leavers' final statements, as they were when the dialog opened (so a leaver sent theirs
  // now stays on the list, ticked, until it is closed).
  const [finals, setFinals] = useState<Map<string, FinalStatementState>>(new Map());
  const [saved, setSaved] = useState<Record<string, Saved>>({});
  // Sent while the dialog has been open: member id → the period sent.
  const [sent, setSent] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    setSaved({});
    setSent({});
    setFolder(null);
    (async () => {
      try {
        await refreshData();
      } catch {
        // List the members already loaded.
      }
      try {
        const f = await loadFinalStatements();
        if (live) setFinals(f);
      } catch (err) {
        toast.error("Could not read which final statements have been sent", { description: err instanceof Error ? err.message : String(err) });
      }
      if (live) setLoading(false);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, memberId]);

  const fmt = (key: string) => format(parseDay(key), settings.dateFormat || "dd/MM/yyyy");
  const period = resolvePeriod(preset, settledYearOf(profitDistributions), customFrom, customTo);
  const periodInvalid = !!period.from && period.from > period.to;

  const { current, leavers, leaversDone } = useMemo(() => {
    const toRow = (m: (typeof members)[number]): Row => ({
      id: m.dbId,
      name: m.name,
      fatherName: m.fatherName,
      phone: m.phone,
      leftOn: m.leftOn,
      final: !!m.leftOn,
    });
    const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);
    if (memberId) {
      const m = members.find((x) => x.dbId === memberId);
      const row = m ? [toRow(m)] : [];
      return { current: row.filter((r) => !r.final), leavers: row.filter((r) => r.final), leaversDone: 0 };
    }
    const left = members.filter((m) => m.leftOn).map(toRow);
    return {
      current: members.filter((m) => !m.leftOn).map(toRow).sort(byName),
      leavers: left.filter((r) => finals.get(r.id)?.due !== false).sort(byName),
      leaversDone: left.filter((r) => finals.get(r.id)?.due === false).length,
    };
  }, [members, memberId, finals]);

  const rows = useMemo(() => [...current, ...leavers], [current, leavers]);
  const periodOf = (r: Row) => (r.final ? finalStatementPeriod() : period);
  const savedFor = (r: Row) => {
    const s = saved[r.id];
    return s && s.period === periodKey(periodOf(r)) ? s : undefined;
  };
  const isSent = (r: Row) => sent[r.id] === periodKey(periodOf(r));

  /** Builds and saves the statements of these members; returns each one's saved file. */
  const prepare = async (list: Row[]): Promise<Record<string, Saved>> => {
    const api = statementsBridge();
    if (!api?.saveStatements) throw new Error("Saving statements needs the MSO desktop app.");
    const requests: ReportRequest[] = list.map((r) => ({ kind: "member-statement", memberId: r.id, period: periodOf(r) }));
    const built = await buildReportFiles(requests);
    const result: Record<string, Saved> = {};
    const files: { name: string; data: Uint8Array }[] = [];
    const owners: Row[] = [];
    built.forEach((b, i) => {
      const r = list[i];
      if ("error" in b) result[r.id] = { period: periodKey(requests[i].period), error: b.error };
      else {
        files.push(b);
        owners.push(r);
      }
    });
    if (files.length) {
      const res = await api.saveStatements(todayKey(), files);
      if (res.error || !res.paths) throw new Error(res.error ?? "The statements could not be saved.");
      if (res.folder) setFolder(res.folder);
      owners.forEach((r, i) => {
        result[r.id] = { period: periodKey(periodOf(r)), path: res.paths![i] };
      });
    }
    setSaved((s) => ({ ...s, ...result }));
    return result;
  };

  const saveAll = async () => {
    if (!rows.length) return;
    setBusy("all");
    try {
      const result = await prepare(rows);
      const ok = Object.values(result).filter((s) => s.path).length;
      const failed = Object.values(result).find((s) => s.error);
      if (!ok) toast.error("No statements were saved", { description: failed?.error });
      else
        toast.success(`${ok} statement${ok === 1 ? "" : "s"} saved`, {
          description: failed ? `Some could not be made: ${failed.error}` : "In Documents › MSO statements, for printing or your file.",
          action: { label: "Open folder", onClick: () => void openFolder() },
        });
    } catch (err) {
      toast.error("Could not save the statements", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const send = async (r: Row) => {
    const api = statementsBridge();
    if (!api?.shareWhatsAppFile) return toast.error("Unable to open WhatsApp", { description: "Sending statements needs the MSO desktop app." });
    setBusy(r.id);
    try {
      let file = savedFor(r);
      if (!file?.path) file = (await prepare([r]))[r.id];
      if (!file?.path) return toast.error(`Could not make ${r.name}'s statement`, { description: file?.error });
      const p = periodOf(r);
      const res = await api.shareWhatsAppFile(statementMessage(settings, r, p, r.final), r.phone, file.path);
      if (res.error) return toast.error("Unable to open WhatsApp", { description: res.error });
      setSent((s) => ({ ...s, [r.id]: periodKey(p) }));
      if (r.final) {
        try {
          await markFinalStatementSent(r.id);
        } catch (err) {
          toast.error("Could not record the final statement as sent", { description: err instanceof Error ? err.message : String(err) });
        }
      }
      toast.success(res.attached ? "Press Ctrl+V in the chat to attach the statement" : "Drag the statement into the chat", {
        description: res.attached
          ? `WhatsApp is open on ${r.name}'s chat with the message typed in. Paste the PDF, then send.`
          : `WhatsApp is open on ${r.name}'s chat. The PDF is shown in File Explorer: drag it into the chat, then send.`,
        duration: 15000,
      });
    } catch (err) {
      toast.error(`Could not send ${r.name}'s statement`, { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const openFolder = async () => {
    const res = await statementsBridge()?.openReportsFolder?.();
    if (res?.error) toast.error("Could not open the folder", { description: res.error });
  };

  const single = !!memberId;
  const onlyFinal = single && leavers.length > 0;
  const sentCount = rows.filter(isSent).length;

  const statusOf = (r: Row) => {
    const s = savedFor(r);
    if (isSent(r)) return <Badge variant="success">Sent</Badge>;
    if (s?.error) return <Badge variant="destructive" title={s.error}>Not made</Badge>;
    if (!r.phone) return <Badge variant="muted" title="No phone number: print the saved PDF instead">No phone</Badge>;
    if (r.final && !single && finals.get(r.id)?.sentOn) return <Badge variant="warning" title={`Final statement sent on ${fmt(finals.get(r.id)!.sentOn!)}; a settlement was recorded after it`}>Updated</Badge>;
    if (s?.path) return <Badge variant="default">Saved</Badge>;
    return null;
  };

  const row = (r: Row) => (
    <TableRow key={r.id}>
      <TableCell className="py-2">
        <div className="font-medium text-foreground">{r.name}</div>
        <div className="text-body-sm text-muted-foreground">
          {[r.fatherName ? `s/o ${r.fatherName}` : "", r.final ? `left ${fmt(r.leftOn!)}: whole account` : ""].filter(Boolean).join(" · ")}
        </div>
      </TableCell>
      <TableCell className="py-2 font-mono text-body-sm">{r.phone || <span className="font-body text-muted-foreground">—</span>}</TableCell>
      <TableCell className="py-2">{statusOf(r)}</TableCell>
      <TableCell className="py-2 text-right">
        <Button
          variant="outline"
          size="sm"
          className="h-8 text-success hover:text-success"
          onClick={() => send(r)}
          disabled={!!busy || !r.phone || (!r.final && periodInvalid)}
        >
          {busy === r.id ? <Loader2 className="animate-spin" /> : <MessageCircle />} {isSent(r) ? "Send again" : "Send"}
        </Button>
      </TableCell>
    </TableRow>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-3rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <div className="shrink-0 border-b border-border px-5 py-3.5 pr-14">
          <DialogTitle className="truncate">{single && rows[0] ? `Send ${rows[0].name}'s statement` : "Send statements to members"}</DialogTitle>
          <DialogDescription>
            The Member Account Statement as a PDF, sent to the member's own WhatsApp. Each one is also saved in Documents › MSO statements.
          </DialogDescription>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 [&>*]:shrink-0">
          {onlyFinal ? (
            <p className="text-body-md text-foreground">
              {rows[0].name} has left MSO, so this is their final statement: their whole account, with their settlement.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="statement-period" className="text-label-sm text-foreground">
                  Statement period
                </label>
                <PeriodPicker
                  id="statement-period"
                  preset={preset}
                  onPresetChange={setPreset}
                  customFrom={customFrom}
                  customTo={customTo}
                  onCustomFromChange={setCustomFrom}
                  onCustomToChange={setCustomTo}
                  period={period}
                  fmt={fmt}
                />
              </div>
              {periodInvalid ? (
                <p className="text-body-sm text-destructive">The start date is after the end date.</p>
              ) : (
                !single && (
                  <p className="text-body-sm text-muted-foreground">
                    Members who have left MSO get one final statement of their whole account, whatever the period.
                  </p>
                )
              )}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-body-md text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading the latest records…
            </div>
          ) : !rows.length ? (
            <p className="py-8 text-center text-body-md text-muted-foreground">There are no members to send a statement to.</p>
          ) : (
            <div className="rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>WhatsApp</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-[1%]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {current.map(row)}
                  {!single && leavers.length > 0 && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={4} className="bg-muted/60 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Left MSO: final statement
                      </TableCell>
                    </TableRow>
                  )}
                  {leavers.map(row)}
                </TableBody>
              </Table>
            </div>
          )}
          {!single && leaversDone > 0 && (
            <p className="text-body-sm text-muted-foreground">
              {leaversDone} member{leaversDone === 1 ? " who has" : "s who have"} left MSO already had their final statement. Send another from their details if needed.
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
          <span className="text-body-sm text-muted-foreground">
            {sentCount > 0 ? `${sentCount} of ${rows.length} sent. ` : ""}Send opens the member's chat: press Ctrl+V there to attach the PDF.
          </span>
          <div className="flex flex-wrap gap-2">
            {folder && (
              <Button type="button" variant="outline" onClick={openFolder}>
                <FolderOpen /> Open folder
              </Button>
            )}
            {!single && (
              <Button type="button" variant="outline" onClick={saveAll} disabled={!!busy || loading || !rows.length || periodInvalid}>
                {busy === "all" ? <Loader2 className="animate-spin" /> : <FileDown />} Save all as PDFs
              </Button>
            )}
            <Button type="button" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
