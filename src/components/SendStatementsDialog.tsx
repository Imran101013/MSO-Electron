import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, MessageCircle } from "lucide-react";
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
import { parseDay, type ReportPeriod } from "@/utils/accounting";

interface SendStatementsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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

const periodKey = (p: ReportPeriod) => `${p.from ?? ""}|${p.to}`;

/**
 * Send statements: each member's Member Account Statement, as a PDF, to their own WhatsApp. Send
 * makes the statement from the latest records, opens the member's chat with a covering message typed
 * in and puts the PDF on the clipboard, so Ctrl+V attaches it. Nothing is kept on the computer: a
 * statement can be made again at any time (here, or on the Reports page).
 */
export default function SendStatementsDialog({ open, onOpenChange }: SendStatementsDialogProps) {
  const { members, profitDistributions, refreshData } = useOrganization();
  const { buildReportFiles } = useReportViewer();
  const { settings } = useSettings();
  const [preset, setPreset] = useState<PeriodPreset>("open");
  const [customFrom, setCustomFrom] = useState<Date | undefined>();
  const [customTo, setCustomTo] = useState<Date | undefined>();
  const [loading, setLoading] = useState(true);
  // Leavers' final statements, as they were when the dialog opened (so a leaver sent theirs
  // now stays where they are on the list, ticked, until it is closed).
  const [finals, setFinals] = useState<Map<string, FinalStatementState>>(new Map());
  // Sent while the dialog has been open: member id → the period sent.
  const [sent, setSent] = useState<Record<string, string>>({});
  // Statements that could not be made: member id → the period and the reason.
  const [notMade, setNotMade] = useState<Record<string, { period: string; error: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    setSent({});
    setNotMade({});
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
  }, [open]);

  const fmt = (key: string) => format(parseDay(key), settings.dateFormat || "dd/MM/yyyy");
  const period = resolvePeriod(preset, settledYearOf(profitDistributions), customFrom, customTo);
  const periodInvalid = !!period.from && period.from > period.to;

  // Members first; then those who have left: final statements still due, then those already sent.
  const { current, leavers } = useMemo(() => {
    const toRow = (m: (typeof members)[number]): Row => ({
      id: m.dbId,
      name: m.name,
      fatherName: m.fatherName,
      phone: m.phone,
      leftOn: m.leftOn,
      final: !!m.leftOn,
    });
    const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);
    const left = members.filter((m) => m.leftOn).map(toRow);
    return {
      current: members.filter((m) => !m.leftOn).map(toRow).sort(byName),
      leavers: [
        ...left.filter((r) => finals.get(r.id)?.due !== false).sort(byName),
        ...left.filter((r) => finals.get(r.id)?.due === false).sort(byName),
      ],
    };
  }, [members, finals]);

  const rows = useMemo(() => [...current, ...leavers], [current, leavers]);
  const periodOf = (r: Row) => (r.final ? finalStatementPeriod() : period);
  const isSent = (r: Row) => sent[r.id] === periodKey(periodOf(r));
  /** A leaver whose final statement was sent before this dialog opened, and isn't due again. */
  const finalSentOn = (r: Row) => {
    const f = finals.get(r.id);
    return r.final && f && !f.due ? f.sentOn : null;
  };

  const send = async (r: Row) => {
    const api = statementsBridge();
    if (!api) return toast.error("Unable to open WhatsApp", { description: "Sending statements needs the MSO desktop app." });
    // The page reloads by itself after an update, but the desktop side only when MSO starts.
    if (!api.prepareStatement || !api.shareWhatsAppFile) {
      return toast.error("Restart MSO to send statements", { description: "MSO was updated while it was open. Close it and start it again." });
    }
    const p = periodOf(r);
    setBusy(r.id);
    try {
      const [built] = await buildReportFiles([{ kind: "member-statement", memberId: r.id, period: p }]);
      if (!built || "error" in built) {
        const error = built && "error" in built ? built.error : "The statement could not be made.";
        setNotMade((s) => ({ ...s, [r.id]: { period: periodKey(p), error } }));
        return toast.error(`Could not make ${r.name}'s statement`, { description: error });
      }
      setNotMade(({ [r.id]: _, ...rest }) => rest);
      const file = await api.prepareStatement(built);
      if (file.error || !file.path) return toast.error(`Could not make ${r.name}'s statement`, { description: file.error });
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

  const sentCount = rows.filter(isSent).length;

  const statusOf = (r: Row) => {
    const failed = notMade[r.id];
    if (isSent(r)) return <Badge variant="success">Sent</Badge>;
    if (failed && failed.period === periodKey(periodOf(r))) return <Badge variant="destructive" title={failed.error}>Not made</Badge>;
    if (!r.phone) return <Badge variant="muted" title="No phone number: view and print the statement from Reports › Member Account Statement instead">No phone</Badge>;
    const sentOn = finalSentOn(r);
    if (sentOn) return <Badge variant="muted" title="Their final statement has been sent; send it again if they ask for it">Sent {fmt(sentOn)}</Badge>;
    if (r.final && finals.get(r.id)?.sentOn) return <Badge variant="warning" title={`Final statement sent on ${fmt(finals.get(r.id)!.sentOn!)}; a settlement was recorded after it`}>Updated</Badge>;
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
          {busy === r.id ? <Loader2 className="animate-spin" /> : <MessageCircle />} {isSent(r) || finalSentOn(r) ? "Send again" : "Send"}
        </Button>
      </TableCell>
    </TableRow>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-3rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <div className="shrink-0 border-b border-border px-5 py-3.5 pr-14">
          <DialogTitle className="truncate">Send statements to members</DialogTitle>
          <DialogDescription>
            The Member Account Statement as a PDF, made from the latest records and sent to the member's own WhatsApp. Nothing is kept on
            this computer: any statement can be made again here or on the Reports page.
          </DialogDescription>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 [&>*]:shrink-0">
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
              <p className="text-body-sm text-muted-foreground">
                Members who have left MSO get one final statement of their whole account, whatever the period.
              </p>
            )}
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-body-md text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-tone" /> Loading the latest records…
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
                  {leavers.length > 0 && (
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
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
          <span className="text-body-sm text-muted-foreground">
            {sentCount > 0 ? `${sentCount} of ${rows.length} sent. ` : ""}Send opens the member's chat: press Ctrl+V there to attach the PDF.
          </span>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
