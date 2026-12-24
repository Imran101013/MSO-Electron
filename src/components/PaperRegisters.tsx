import { useState, type ReactNode } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, EyeOff, FileDown, FileUp, Loader2, Trash2, XCircle } from "lucide-react";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import AmountsNote from "@/components/AmountsNote";
import { useSettings } from "@/contexts/SettingsContext";
import { ORGANIZATION_CONFIG } from "@/config/organization";
import { backupDatabase } from "@/lib/backup";
import {
  clearAllRecords,
  firstBookDay,
  importOpeningBalances,
  readOpeningFile,
  recordCounts,
  removeOpeningBalances,
  saveOpeningTemplate,
  setCutoverDate,
  setRegistersHidden,
  useBooksConfig,
  type RawOpeningFile,
} from "@/lib/books";
import { checkOpeningFile, type OpeningCheck, type OpeningIssue } from "@/utils/openingBalances";
import { cn } from "@/lib/utils";
import { TablePager, usePaged } from "@/components/TablePager";

const keyOf = (d: Date) => format(d, "yyyy-MM-dd");
const dayOf = (key: string) => {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** The rose strip at the foot of a Settings panel that holds a destructive action. */
const dangerStrip =
  "flex flex-col gap-3 border-t border-destructive/20 bg-destructive-soft/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between";

/** Takes a backup first; returns false (and says why) if it was cancelled or failed. */
async function backupFirst(what: string): Promise<boolean> {
  const res = await backupDatabase();
  if (res.success) return true;
  if (res.canceled) toast.info(`${what} was not done`, { description: "A backup is saved first. Choose where to save it to continue." });
  else toast.error("Backup failed", { description: res.error || "The database could not be written to a file." });
  return false;
}

/** Settings section: the cut-over date and the opening balances brought in from the registers. */
export function PaperRegistersCard() {
  const { settings } = useSettings();
  const { config, loading } = useBooksConfig();
  const [picked, setPicked] = useState<Date | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<null | "template" | "read" | "remove">(null);
  const [check, setCheck] = useState<OpeningCheck | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);

  const cur = settings.currency;
  const fmt = (key: string) => format(dayOf(key), settings.dateFormat);
  const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cutover = config.cutoverDate;
  const opening = config.opening;
  const pendingKey = picked ? keyOf(picked) : null;
  const dateChanged = pendingKey !== null && pendingKey !== cutover;

  const saveDate = async (key: string | null) => {
    setSaving(true);
    try {
      const res = await setCutoverDate(key);
      if (res.error) toast.error(key ? "Cut-over date not set" : "Cut-over date not removed", { description: res.error });
      else {
        setPicked(undefined);
        toast.success(key ? `Cut-over date set to ${fmt(key)}` : "Cut-over date removed", {
          description: key ? `Entries dated ${fmt(key)} or earlier are now refused. Next, download the template.` : "Every date is open for entries again.",
        });
      }
    } catch {
      toast.error("The cut-over date could not be saved");
    } finally {
      setSaving(false);
    }
  };

  const downloadTemplate = async () => {
    if (!cutover) return;
    setBusy("template");
    try {
      // The registers' year has its own absence charge, entered in the file (filled in with Rs 50).
      const res = await saveOpeningTemplate(cutover, cur);
      if (res.error) toast.error("Template not saved", { description: res.error });
      else if (res.success) toast.success("Template saved", { description: res.path });
    } finally {
      setBusy(null);
    }
  };

  const chooseFile = async () => {
    if (!cutover) return;
    setBusy("read");
    try {
      const res = await readOpeningFile();
      if (res.canceled) return;
      if (res.error) {
        toast.error("File not read", { description: res.error });
        return;
      }
      setCheck(checkOpeningFile(res as RawOpeningFile, cutover, settings.dateFormat));
    } finally {
      setBusy(null);
    }
  };

  const hideSection = async () => {
    try {
      await setRegistersHidden(true);
      toast.success("Moving from paper registers is finished", {
        description: "The section and Clear all records are hidden. Show them again from Data safety, below.",
        action: { label: "Undo", onClick: () => { setRegistersHidden(false).catch(() => toast.error("The section could not be shown again")); } },
      });
    } catch {
      toast.error("The section could not be hidden");
    }
  };

  const removeOpening = async () => {
    setRemoveOpen(false);
    setBusy("remove");
    try {
      if (!(await backupFirst("Removing the opening balances"))) return;
      const res = await removeOpeningBalances();
      if (res.error) toast.error("Opening balances not removed", { description: res.error });
      else {
        toast.success("Opening balances removed", { description: "Reloading…" });
        setTimeout(() => window.location.reload(), 1200);
      }
    } finally {
      setBusy(null);
    }
  };

  // Hidden once the move is finished; shown again from Data safety (ClearRecordsStrip).
  if (config.registersHidden) return null;

  return (
    // Gold, like the paper registers' pages: a tinted head over white rows, as the Settings panels.
    <Card className="tone-gold ledger-sheet overflow-hidden border-tone-line">
      <div className="border-b border-border bg-tone-soft px-4 py-3">
        <CardTitle className="text-foreground">Moving from Paper Registers</CardTitle>
        <CardDescription className="mt-0.5 max-w-[90ch] text-body-sm">
          The cut-over date is the last day kept in the paper registers. The balances on that day are brought in once from an Excel file;
          from the next day, every entry is made in the app.{opening ? <> · <AmountsNote /></> : null}
        </CardDescription>
      </div>

      {/* Cut-over date */}
      <Row
        label="Cut-over date"
        help={
          loading ? (
            "Reading…"
          ) : cutover ? (
            <>
              Records up to <span className="figure font-semibold text-foreground">{fmt(cutover)}</span> are in the paper registers. The app
              keeps the books from <span className="figure font-semibold text-foreground">{fmt(firstBookDay(cutover))}</span>, and any
              contribution, loan, repayment, reserve entry or profit distribution dated earlier is refused.
            </>
          ) : (
            "Not set yet. Until it is, every date is open for entries."
          )
        }
      >
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <div className="w-52">
            <DatePicker
              date={picked ?? (cutover ? dayOf(cutover) : undefined)}
              onDateChange={setPicked}
              placeholder="Last register day"
              className="figure"
            />
          </div>
          <Button type="button" onClick={() => pendingKey && saveDate(pendingKey)} disabled={!dateChanged || saving || !!opening}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            {cutover ? "Change date" : "Set date"}
          </Button>
          {cutover && !opening && (
            <Button type="button" variant="ghost" onClick={() => saveDate(null)} disabled={saving}>
              Remove
            </Button>
          )}
        </div>
        <span className="text-body-sm text-muted-foreground sm:text-right">
          {opening ? "Remove the opening balances below to change the date." : "The date can't be set after any entry already in the app."}
        </span>
      </Row>

      {/* Opening balances */}
      <Row
        label="Opening balances"
        help={
          <>
            1. Download the template and fill it in from the registers: each member's savings, every loan still unpaid, and the reserve fund,
            as at the cut-over date. 2. Import it: every row is checked and the totals are shown before anything is saved. Importing again
            replaces the opening balances.
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <Button type="button" variant="outline" onClick={downloadTemplate} disabled={!cutover || busy !== null}>
            {busy === "template" ? <Loader2 className="animate-spin" /> : <FileDown />}
            Download template
          </Button>
          <Button type="button" onClick={chooseFile} disabled={!cutover || busy !== null}>
            {busy === "read" ? <Loader2 className="animate-spin" /> : <FileUp />}
            {opening ? "Import again" : "Import filled file"}
          </Button>
        </div>
        {cutover ? null : <span className="text-body-sm text-muted-foreground sm:text-right">Set the cut-over date first.</span>}
      </Row>

      {opening && (
        <div className="flex items-start gap-3 border-b border-ledger-rule bg-muted/40 px-4 py-3">
          <Badge variant="success" className="mt-px shrink-0">
            Imported
          </Badge>
          <p className="text-body-md text-foreground">
            <span className="figure">{format(new Date(opening.importedAt), settings.dateFormat)}</span>
            {opening.fileName ? <span className="text-muted-foreground"> from {opening.fileName}</span> : null}:{" "}
            <span className="figure font-semibold">{opening.members}</span> members with savings of{" "}
            <span className="figure font-semibold">{money(opening.savings)}</span>, <span className="figure font-semibold">{opening.loans}</span> open
            loan{opening.loans === 1 ? "" : "s"}, reserve fund <span className="figure font-semibold">{money(opening.reserve)}</span>
            {opening.profit ? (
              <>
                , and the <span className="figure">{opening.profit.year}</span> profit not yet shared: bank profit{" "}
                <span className="figure font-semibold">{money(opening.profit.bankProfit)}</span>, interest{" "}
                <span className="figure font-semibold">{money(opening.profit.interest)}</span>, penalties{" "}
                <span className="figure font-semibold">{money(opening.profit.penalties)}</span>,{" "}
                <span className="figure font-semibold">{opening.profit.absences}</span> absences
                {opening.profit.absences > 0 && opening.profit.absenceFine !== undefined ? (
                  <>
                    {" "}at <span className="figure font-semibold">{money(opening.profit.absenceFine)}</span> each
                  </>
                ) : null}
              </>
            ) : null}
            .
          </p>
        </div>
      )}

      {opening && (
        <Row
          label="Finished moving"
          help={
            <>
              Once the opening balances agree with the registers, hide this section and Clear all records so neither is used by mistake. The
              cut-over date and the imported balances stay as they are, and entries dated on or before{" "}
              <span className="figure font-semibold text-foreground">{cutover ? fmt(cutover) : "the cut-over date"}</span> are still refused. Both
              can be shown again from Data safety, below.
            </>
          }
        >
          <Button type="button" variant="outline" onClick={hideSection} disabled={busy !== null}>
            <EyeOff /> Hide this section
          </Button>
        </Row>
      )}

      {opening && (
        <div className={dangerStrip}>
          <div>
            <p className="text-label-lg text-foreground">Remove opening balances</p>
            <p className="mt-0.5 max-w-[80ch] text-body-sm text-muted-foreground">
              Takes out everything the import brought in, so the cut-over date can be changed. Not possible once repayments have been recorded
              on an opening loan; import a corrected file instead.
            </p>
          </div>
          <Button type="button" variant="danger" onClick={() => setRemoveOpen(true)} disabled={busy !== null} className="shrink-0">
            {busy === "remove" ? <Loader2 className="animate-spin" /> : <Trash2 />}
            Remove opening balances
          </Button>
        </div>
      )}

      <AlertDialog open={removeOpen} onOpenChange={setRemoveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the opening balances?</AlertDialogTitle>
            <AlertDialogDescription>
              The members' opening savings, the open loans and the reserve balance brought in from the registers are taken out. Members the
              import added are removed too, unless something else has been recorded for them. A backup is saved first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={removeOpening} className={buttonVariants({ variant: "destructive" })}>
              Back up, then remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ImportPreview check={check} replacing={!!opening} onClose={() => setCheck(null)} />
    </Card>
  );
}

/** A setting row: label and help on the left, the controls (and a note under them) on the right. */
function Row({ label, help, children }: { label: string; help: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-2 border-b border-ledger-rule px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="text-label-lg text-foreground">{label}</p>
        <p className="mt-0.5 max-w-[72ch] text-body-sm text-muted-foreground">{help}</p>
      </div>
      <div className="flex flex-col gap-1 sm:items-end">{children}</div>
    </div>
  );
}

/** The check before an import: totals to compare with the registers, and every problem by row. */
function ImportPreview({ check, replacing, onClose }: { check: OpeningCheck | null; replacing: boolean; onClose: () => void }) {
  const { settings } = useSettings();
  const [importing, setImporting] = useState(false);
  const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = (key: string) => format(dayOf(key), settings.dateFormat);

  const runImport = async () => {
    if (!check || check.problems.length > 0) return;
    setImporting(true);
    try {
      if (!(await backupFirst("The import"))) return;
      const res = await importOpeningBalances({
        cutoverDate: check.cutoverDate,
        fileName: check.fileName,
        termMonths: ORGANIZATION_CONFIG.LOAN_PERIOD_MONTHS,
        penaltyPerMonth: settings.latePenaltyPerMonth,
        members: check.members.map(({ name, fatherName, phone, address, joinDate, savings, absences }) => ({ name, fatherName, phone, address, joinDate, savings, absences })),
        loans: check.loans.map(({ memberName, fatherName, loanDate, amount, interest, repaid, penalties, defaulted }) => ({ memberName, fatherName, loanDate, amount, interest, repaid, penalties, defaulted })),
        reserve: check.reserve,
        profit: check.profit,
      });
      if (res.error) {
        toast.error("Nothing was imported", { description: res.error });
        return;
      }
      toast.success("Opening balances imported", { description: `${check.totals.members} members and ${check.totals.loans} open loans. Reloading…` });
      onClose();
      setTimeout(() => window.location.reload(), 1200);
    } finally {
      setImporting(false);
    }
  };

  const t = check?.totals;
  // Shown for checking only: the import saves the absences and the charge for each (the registers'
  // rule, entered in the file), and the AGM works the charges out from them. Members with no savings
  // get no share at the AGM, so pay no charges.
  const fine = check?.profit?.absenceFine ?? 0;
  const chargedAbsences = check ? check.members.filter((m) => m.savings > 0.005).reduce((s, m) => s + m.absences, 0) : 0;
  const absenceCharges = Math.round(chargedAbsences * fine * 100) / 100;
  const profitTotal = check?.profit
    ? Math.round((check.profit.bankProfit + check.profit.interest + check.profit.penalties + absenceCharges) * 100) / 100
    : 0;
  return (
    <Dialog open={!!check} onOpenChange={(o) => { if (!o && !importing) onClose(); }}>
      <DialogContent className="max-w-2xl gap-0 overflow-hidden p-0">
        {check && t && (
          <>
            <div className="border-b border-border px-5 py-3.5 pr-14">
              <DialogTitle>Check the Opening Balances</DialogTitle>
              <DialogDescription className="mt-0.5">
                {check.fileName ? `${check.fileName} · ` : ""}balances as at <span className="figure">{fmt(check.cutoverDate)}</span>. Compare these
                totals with the register totals before importing.
              </DialogDescription>
            </div>

            <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto p-5">
              <Totals title={<>Balances on <span className="figure">{fmt(check.cutoverDate)}</span></>}>
                <Total label="Members" value={t.members.toLocaleString()} />
                <Total label="Total savings" value={money(t.savings)} />
                <Total label="Open loans" value={t.loans.toLocaleString()} />
                <Total label="Still owed on those loans" note="lent + interest + penalties − repaid" value={money(t.owed)} />
                <Total label="Reserve fund" value={money(t.reserve)} />
              </Totals>

              {check.profit && (
                <div className="flex flex-col gap-2">
                  <Totals
                    title={
                      <>
                        Profit for <span className="figure">{check.profit.year}</span> not yet shared (July{" "}
                        <span className="figure">{check.profit.year + 1}</span> AGM)
                      </>
                    }
                  >
                    <Total label="Bank profit" value={money(check.profit.bankProfit)} />
                    <Total label="Loan interest collected" value={money(check.profit.interest)} />
                    <Total label="Late penalties collected" value={money(check.profit.penalties)} />
                    <Total label="Absences" note="meetings members were marked absent at" value={t.absences.toLocaleString()} />
                    <Total label="Absence charges" note={`${chargedAbsences.toLocaleString()} × ${money(fine)} a meeting, the registers' rule`} value={money(absenceCharges)} />
                    <Total label={`Total profit for ${check.profit.year}`} value={money(profitTotal)} strong />
                  </Totals>
                  <p className="text-body-sm text-muted-foreground">
                    Absence charges are taken from members' savings at the AGM
                    {chargedAbsences < t.absences ? "; members with no savings pay none" : ""}. They are not money in the bank, so the bank balance
                    below leaves them out.
                  </p>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <Totals>
                  <Total
                    label="Money in the bank, worked out"
                    note={check.profit ? "savings + reserve + profit not yet shared − what is still out on loan" : "savings + reserve − what is still out on loan"}
                    value={money(t.bank)}
                    strong
                  />
                </Totals>
                <p className="text-body-sm text-muted-foreground">Should match the bank statement for the cut-over date.</p>
              </div>

              {check.problems.length > 0 ? (
                <IssueList
                  tone="bad"
                  title={`${check.problems.length} problem${check.problems.length === 1 ? "" : "s"} to fix in the file first`}
                  items={check.problems}
                />
              ) : (
                <p className="flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft/60 px-3 py-2 text-label-lg text-success-soft-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" /> No problems found. The file can be imported.
                </p>
              )}
              {check.warnings.length > 0 && (
                <IssueList tone="warn" title={`${check.warnings.length} thing${check.warnings.length === 1 ? "" : "s"} to check`} items={check.warnings} />
              )}
              {replacing && check.problems.length === 0 && (
                <p className="text-body-sm text-muted-foreground">
                  This replaces the opening balances imported earlier. Entries made in the app since the cut-over stay as they are.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
              <AmountsNote />
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={onClose} disabled={importing}>
                  {check.problems.length > 0 ? "Close and fix the file" : "Cancel"}
                </Button>
                <Button type="button" onClick={runImport} disabled={importing || check.problems.length > 0}>
                  {importing ? <Loader2 className="animate-spin" /> : <FileUp />}
                  {importing ? "Importing…" : "Back up, then import"}
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A small ruled table of totals: an optional head on the wash, one figure per row. */
function Totals({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <Table>
        {title && (
          <TableHeader>
            <TableRow>
              <TableHead className="px-3">{title}</TableHead>
              <TableHead className="num px-3">Total</TableHead>
            </TableRow>
          </TableHeader>
        )}
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

function Total({ label, note, value, strong }: { label: string; note?: string; value: string; strong?: boolean }) {
  return (
    <TableRow className={cn(strong && "ledger-total")}>
      <TableCell className="px-3 py-1.5">
        <span className={cn(strong ? "font-semibold" : "font-normal", "text-foreground")}>{label}</span>
        {note && <span className="ml-1.5 text-body-sm font-normal text-muted-foreground">({note})</span>}
      </TableCell>
      <TableCell className={cn("num px-3 py-1.5 figure", strong ? "font-bold" : "font-semibold")}>{value}</TableCell>
    </TableRow>
  );
}

function IssueList({ tone, title, items }: { tone: "bad" | "warn"; title: string; items: OpeningIssue[] }) {
  const Icon = tone === "bad" ? XCircle : AlertTriangle;
  const paged = usePaged(items);
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border",
        tone === "bad" ? "border-destructive/40 bg-destructive-soft/40" : "border-warning/40 bg-warning-soft/50",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-2 border-b px-3 py-2 text-label-lg",
          tone === "bad" ? "border-destructive/20 text-destructive" : "border-warning/25 text-warning",
        )}
      >
        <Icon className="h-4 w-4 shrink-0" /> {title}
      </p>
      <ul className={cn("divide-y px-3 text-body-sm text-foreground", tone === "bad" ? "divide-destructive/15" : "divide-warning/20")}>
        {paged.rows.map((it, i) => (
          <li key={paged.offset + i} className="py-1.5">
            <span className="font-semibold">
              {it.sheet}
              {it.row ? (
                <>
                  , row <span className="figure">{it.row}</span>
                </>
              ) : null}
              :
            </span>{" "}
            {it.message}
          </li>
        ))}
      </ul>
      <TablePager
        paged={paged}
        noun={tone === "bad" ? "problems" : "things to check"}
        className={cn("px-3", tone === "bad" ? "border-destructive/20" : "border-warning/25")}
      />
    </div>
  );
}

/** Data safety footer strip: deletes every record (for clearing test data before the real start). */
export function ClearRecordsStrip() {
  const { settings } = useSettings();
  const { config } = useBooksConfig();
  const [showing, setShowing] = useState(false);
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Awaited<ReturnType<typeof recordCounts>> | null>(null);
  const [typed, setTyped] = useState("");
  const [clearing, setClearing] = useState(false);

  const start = async () => {
    setTyped("");
    setCounts(null);
    setOpen(true);
    try {
      setCounts(await recordCounts());
    } catch {
      setCounts(null);
    }
  };

  const run = async () => {
    setOpen(false);
    setClearing(true);
    try {
      if (!(await backupFirst("Clearing"))) return;
      const res = await clearAllRecords();
      if (res.error) toast.error("Records not cleared", { description: res.error });
      else {
        toast.success("All records cleared", { description: "Reloading…" });
        setTimeout(() => window.location.reload(), 1200);
      }
    } finally {
      setClearing(false);
    }
  };

  const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  const summary = counts
    ? [
        plural(counts.members, "member"),
        plural(counts.meetings, "meeting"),
        plural(counts.contributions, "contribution"),
        plural(counts.loans, "loan"),
        plural(counts.reserve, "reserve fund entry", "reserve fund entries"),
        plural(counts.distributions, "profit distribution"),
      ].join(", ")
    : null;

  // Once the move from the paper registers is finished, clearing (meant for test data) is hidden
  // with the paper-registers section; both come back from here.
  if (config.registersHidden) {
    const showAgain = async () => {
      setShowing(true);
      try {
        await setRegistersHidden(false);
      } catch {
        toast.error("The section could not be shown again");
      } finally {
        setShowing(false);
      }
    };
    return (
      <div className="flex flex-col gap-3 border-t border-border bg-muted/40 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-[90ch] text-body-sm text-muted-foreground">
          Moved from the paper registers
          {config.cutoverDate ? (
            <>
              {" "}on <span className="figure font-semibold text-foreground">{format(dayOf(config.cutoverDate), settings.dateFormat)}</span>
            </>
          ) : null}
          . The paper-registers section and Clear all records are hidden.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={showAgain} disabled={showing} className="shrink-0 text-muted-foreground">
          {showing ? <Loader2 className="animate-spin" /> : null}
          Show again
        </Button>
      </div>
    );
  }

  return (
    <div className={dangerStrip}>
      <div>
        <p className="text-label-lg text-foreground">Clear all records</p>
        <p className="mt-0.5 max-w-[80ch] text-body-sm text-muted-foreground">
          Deletes every member, meeting, contribution, loan and reserve entry, for removing test data before the real start. The login details,
          the settings and the cut-over date stay.
        </p>
      </div>
      <Button type="button" variant="danger" onClick={start} disabled={clearing} className="shrink-0">
        {clearing ? <Loader2 className="animate-spin" /> : <Trash2 />}
        {clearing ? "Clearing…" : "Clear all records"}
      </Button>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete every record?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>{summary ? `This deletes ${summary}, and the audit log.` : "Counting the records…"}</p>
                <p>A backup is saved first. Apart from restoring that backup, this cannot be undone.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1">
            <Label htmlFor="confirm-clear" className="text-label-sm font-semibold text-foreground">
              Type <span className="font-mono text-destructive">CLEAR</span> to confirm
            </Label>
            <Input id="confirm-clear" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={run} disabled={typed.trim().toUpperCase() !== "CLEAR"} className={buttonVariants({ variant: "destructive" })}>
              Back up, then clear
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
