import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, FolderDown, Landmark, Loader2, PieChart, Trash2 } from "lucide-react";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import CountUp from "@/components/CountUp";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { DatePicker } from "@/components/ui/date-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import ViewReportButton from "@/components/ViewReportButton";
import { useReportViewer } from "@/contexts/ReportViewerContext";
import type { ReportKind, ReportRequest } from "@/utils/pdfReports";
import AmountsNote from "@/components/AmountsNote";
import { useOrganization, type ProfitDistribution as Distribution } from "@/contexts/OrganizationContext";
import { useSettings } from "@/contexts/SettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import { registersAbsenceFine, useBooksConfig } from "@/lib/books";
import { removeBankProfit } from "@/hooks/useBankProfits";
import { ACCOUNT_CHARGE_LABEL, removeAccountCharge, type AccountChargeKind } from "@/hooks/useAccountCharges";
import { buildBooks, dayKey, dividendOf, savingsEffect, type Books } from "@/utils/accounting";
import { planYearEnd, type CollectedLoan, type YearEndPlan, type YearEndRow } from "@/utils/yearEndProfit";
import { cn } from "@/lib/utils";
import { TablePager, usePaged } from "@/components/TablePager";

const EPS = 0.005;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const dayOf = (key: string) => {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
/** The year a distribution is for: its profit year, or (earlier ones) the year it was made. */
const yearOf = (d: Distribution) => d.profitYear ?? Number(String(d.date).slice(0, 4));

/**
 * A saved distribution in the same shape as a preview, so one table and one slip show either.
 * The figures are the ones stored when it was made, not worked out again from today's records.
 */
function savedView(d: Distribution, books: Books, current: YearEndPlan, fineNow: number): YearEndPlan {
  const year = yearOf(d);
  const total = r2(Number(d.totalProfit) || 0);
  const reserve = r2(Number(d.reserveAllocation) || 0);
  const fine = d.absenceFine ?? fineNow;
  const rows: YearEndRow[] = d.memberAllocations
    .map((a) => {
      const charge = r2(Number(a.absencePenalty) || 0);
      const absences = Number(a.absences) || 0;
      return {
        memberId: a.memberId,
        name: books.memberById.get(a.memberId)?.name ?? a.memberName,
        savings: r2(Number(a.savingsBasis) || 0),
        ratio: Number(a.ratio) || 0,
        leftOn: books.memberById.get(a.memberId)?.leftOn ?? null,
        dividend: dividendOf(a),
        absences,
        charge,
        // Only distributions saved before 07/12/2026, when a charge was never more than the share.
        waived: r2(Math.max(0, absences * fine - charge)),
        net: r2(Number(a.amount) || 0),
      };
    })
    .sort((a, b) => books.memberOrder(a.memberId, b.memberId));
  return {
    year,
    yearStart: `${year}-01-01`,
    yearEnd: `${year}-12-31`,
    bankProfit: r2(Number(d.profitYear ? d.bankProfit : d.totalProfit) || 0),
    bankCharges: r2(Number(d.bankCharges) || 0),
    loanInterest: r2(Number(d.loanInterest) || 0),
    loanPenalties: r2(Number(d.loanPenalties) || 0),
    collectedLoans: d.profitYear ? current.collectedLoans : [],
    fromRegisters: current.fromRegisters,
    absencePenalties: r2(Number(d.absencePenalties) || 0),
    leaverCharges: r2(Number(d.leaverCharges) || 0),
    leavers: d.profitYear ? current.leavers : [],
    absences: rows.reduce((s, r) => s + r.absences, 0),
    absenceFine: fine,
    totalProfit: total,
    reservePercent: total > 0 ? Math.round((reserve / total) * 1000) / 10 : 0,
    reserve,
    pool: r2(total - reserve),
    rows,
    totalSavings: r2(rows.reduce((s, r) => s + r.savings, 0)),
    waived: r2(rows.reduce((s, r) => s + r.waived, 0)),
    dividends: r2(rows.reduce((s, r) => s + r.dividend, 0)),
    net: r2(rows.reduce((s, r) => s + r.net, 0)),
    problems: [],
  };
}

export default function ProfitDistribution() {
  const { members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit, distributeYearEnd, refreshData } = useOrganization();
  const { settings } = useSettings();
  const { isAdmin } = useAuth();
  const { config: booksConfig } = useBooksConfig();
  const amount = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = (key: string) => format(dayOf(key), settings.dateFormat);

  // The context loads once; make sure loans repaid and contributions recorded elsewhere are in.
  useEffect(() => {
    refreshData().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const books = useMemo(
    () => buildBooks({ members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit }),
    [members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit],
  );

  const thisYear = new Date().getFullYear();
  const history = useMemo(
    () => [...profitDistributions].sort((a, b) => yearOf(b) - yearOf(a) || String(b.date).localeCompare(String(a.date))),
    [profitDistributions],
  );
  const distributedYears = useMemo(() => new Set(history.map(yearOf)), [history]);
  const cutover = booksConfig.cutoverDate;
  // Years that can be shared out: from the first year the app keeps the books to this year.
  const years = useMemo(() => {
    const firstActivityYear = books.firstActivity ? Number(books.firstActivity.slice(0, 4)) : thisYear;
    const firstBookYear = cutover ? Number(cutover.slice(0, 4)) + (cutover.slice(5) === "12-31" ? 1 : 0) : firstActivityYear;
    const from = Math.min(thisYear, cutover ? firstBookYear : firstActivityYear);
    const list = Array.from({ length: thisYear - from + 1 }, (_, i) => thisYear - i);
    for (const y of distributedYears) if (!list.includes(y)) list.push(y);
    // The year in the paper registers whose profit was not yet shared at the cut-over.
    if (openingProfit && !list.includes(openingProfit.year)) list.push(openingProfit.year);
    return list.sort((a, b) => b - a);
  }, [books.firstActivity, cutover, thisYear, distributedYears, openingProfit]);

  const [year, setYear] = useState<number | null>(null);
  // Opens on a finished year still waiting for its AGM; once that is done, on the last distribution.
  const selectedYear =
    year ??
    years.find((y) => y < thisYear && !distributedYears.has(y)) ??
    (history.length ? yearOf(history[0]) : undefined) ??
    years.find((y) => !distributedYears.has(y)) ??
    years[0];
  const [pickedDate, setPickedDate] = useState<Date | undefined>(undefined);
  const [removing, setRemoving] = useState<{ id: string; amount: number; creditedOn: string } | null>(null);
  const [removingCharge, setRemovingCharge] = useState<{ id: string; kind: AccountChargeKind; amount: number; chargedOn: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [showMembers, setShowMembers] = useState(false);

  // The year's bank profit: what was recorded with the meetings (and, for the year in the paper
  // registers, brought in with the opening balances), each dated the day the bank credited it.
  const yearBankProfits = useMemo(() => bankProfits.filter((b) => b.profitYear === selectedYear), [bankProfits, selectedYear]);
  const bankProfit = r2(yearBankProfits.reduce((s, b) => s + b.amount, 0));
  // The bank's SMS alert and cheque-book charges for the year, recorded with the meetings: they come
  // off the profit before the split (user, 17/12/2026).
  const yearAccountCharges = useMemo(() => accountCharges.filter((c) => c.profitYear === selectedYear), [accountCharges, selectedYear]);
  const bankCharges = r2(yearAccountCharges.reduce((s, c) => s + c.amount, 0));
  const registers = openingProfit && openingProfit.year === selectedYear
    ? { interest: openingProfit.interest, penalties: openingProfit.penalties, absences: openingProfit.absences }
    : null;
  // The year in the paper registers is charged its absences under the rule then, entered in the
  // opening-balances file (Rs 50 for 2026, user 20/12/2026); years kept in the app, the absence
  // penalty in Settings.
  const absenceFine = registers && openingProfit ? registersAbsenceFine(openingProfit) : settings.absencePenaltyPerMeeting;
  const plan = useMemo(
    () => planYearEnd(books, {
      year: selectedYear,
      bankProfit,
      bankCharges,
      reservePercent: settings.reservePercent,
      absenceFine,
      registers,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [books, selectedYear, bankProfit, bankCharges, settings.reservePercent, absenceFine, openingProfit],
  );
  // A year already distributed shows what was saved; any other year shows the live preview.
  const saved = history.find((d) => yearOf(d) === selectedYear);

  // A distributed year's main reports, saved as PDFs for the committee's file. Not for a year in
  // the paper registers (ending on or before the cut-over): the app holds only its closing balances.
  const { saveReports, openSavedFolder } = useReportViewer();
  const [savingReports, setSavingReports] = useState(false);
  const canSaveReports = !!saved && `${selectedYear}-12-31` > (cutover ?? "");
  const saveYearReports = async () => {
    if (!saved) return;
    const year = selectedYear;
    const period = { from: `${year}-01-01`, to: `${year}-12-31` };
    const kinds: ReportKind[] = ["financial-statements", "trial-balance", "cash-book", "contribution-register", "meetings-register", "reserve-ledger", "loan-portfolio", "member-register"];
    const requests: ReportRequest[] = [...kinds.map((kind) => ({ kind, period })), { kind: "profit-distribution", period, distributionId: saved.id }];
    setSavingReports(true);
    try {
      const res = await saveReports(requests, `MSO ${year} reports`, `Choose where to save the ${year} reports`);
      if ("error" in res) toast.error("Reports not saved", { description: res.error });
      else if ("folder" in res) {
        toast.success(`The ${year} reports are saved`, {
          description: `${res.count} PDFs in ${res.folder}`,
          action: { label: "Open folder", onClick: () => { openSavedFolder(); } },
        });
      }
    } finally {
      setSavingReports(false);
    }
  };
  const view = saved ? savedView(saved, books, plan, absenceFine) : plan;
  // For the details under the breakdown: each loan's interest and penalties.
  const loanInterestListed = r2(view.collectedLoans.reduce((s, l) => s + l.interest, 0));
  const loanPenaltiesListed = r2(view.collectedLoans.reduce((s, l) => s + l.penalties, 0));
  const membersPaged = usePaged(view.rows, selectedYear);
  const historyPaged = usePaged(history);
  const bankProfitsPaged = usePaged(yearBankProfits, selectedYear);
  const accountChargesPaged = usePaged(yearAccountCharges, selectedYear);
  // The bank charges were more than all the rest of the year's profit: the reserve fund pays the difference.
  const shortfall = view.totalProfit < -EPS;

  // The AGM is held in July of the following year: default to a July meeting if one is recorded.
  const agmYear = selectedYear + 1;
  const julyMeeting = books.meetings.map((m) => m.date).filter((d) => d.startsWith(`${agmYear}-07`)).sort()[0];
  const dateKey = saved ? String(saved.date).slice(0, 10) : pickedDate ? format(pickedDate, "yyyy-MM-dd") : julyMeeting ?? `${agmYear}-07-01`;
  // Each member's savings on the AGM day: before the AGM, and after their dividend is credited and
  // any absence charge is taken. A saved distribution's own entries are already in the books.
  // A leaver's dividend paid out the same day (Settle balance) comes after the AGM, so it is left out.
  const paidOutOnDay = (memberId: string) => {
    const ids = new Set((books.memberById.get(memberId)?.source.payouts ?? []).filter((p) => p.kind === "balance" && dayKey(p.date) === dateKey).map((p) => p.id));
    return ids.size ? books.entries.filter((e) => e.memberId === memberId && e.payoutId && ids.has(e.payoutId)).reduce((s, e) => s + savingsEffect(e), 0) : 0;
  };
  const agmSavings = new Map(
    view.rows.map((r) => {
      const onDay = books.memberSavingsAt(r.memberId, dateKey) - paidOutOnDay(r.memberId);
      const before = r2(saved ? onDay - r.net : onDay);
      return [r.memberId, { before, after: r2(before + r.dividend - r.charge) }];
    }),
  );
  const savingsBefore = r2(view.rows.reduce((s, r) => s + (agmSavings.get(r.memberId)?.before ?? 0), 0));
  const savingsAfter = r2(view.rows.reduce((s, r) => s + (agmSavings.get(r.memberId)?.after ?? 0), 0));
  const yearNotOver = format(new Date(), "yyyy-MM-dd") < `${selectedYear}-12-31`;
  const cutoverInYear = !!cutover && cutover >= `${selectedYear}-01-01` && cutover < `${selectedYear}-12-31`;

  const inputProblems = [
    ...(dateKey <= `${selectedYear}-12-31` ? [`The AGM date must be after the year ends (31/12/${selectedYear}).`] : []),
  ];
  const blockers = saved ? [] : [...inputProblems, ...plan.problems];

  const selectYear = (y: number) => {
    setYear(y);
    setPickedDate(undefined);
  };

  const confirmRemove = async () => {
    if (!removing) return;
    const ok = await removeBankProfit(removing.id).catch(() => false);
    setRemoving(null);
    if (ok) {
      toast.success("Bank profit removed");
      await refreshData().catch(() => {});
    } else {
      toast.error("Not removed", { description: "Bank profit can't be removed once its year has been distributed." });
    }
  };

  const confirmRemoveCharge = async () => {
    if (!removingCharge) return;
    const ok = await removeAccountCharge(removingCharge.id).catch(() => false);
    setRemovingCharge(null);
    if (ok) {
      toast.success("Bank charge removed");
      await refreshData().catch(() => {});
    } else {
      toast.error("Not removed", { description: "A bank charge can't be removed once its year has been distributed." });
    }
  };

  const run = async () => {
    setConfirmOpen(false);
    setSaving(true);
    try {
      const ok = await distributeYearEnd(plan, dateKey);
      if (ok) {
        setPickedDate(undefined);
        await refreshData().catch(() => {});
      }
    } catch {
      toast.error("Failed to distribute profit");
    } finally {
      setSaving(false);
    }
  };

  const membersPct = Math.round((100 - view.reservePercent) * 10) / 10;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return (
    <div className="space-y-5">
      {/* Page head: the rule, then the year, its AGM date and whether its figures are saved */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div className="min-w-0 max-w-[55rem]">
          <h1 className="font-headline text-headline-lg text-foreground">
            Profit Distribution
          </h1>
          <p className="text-body-md text-muted-foreground">
            Each year's profit, from January to December, shared at the Annual
            General Meeting in July: {settings.reservePercent}% to the reserve
            fund, the rest to members&nbsp;· <AmountsNote />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <Label
              htmlFor="pd-year"
              className="text-label-sm font-semibold text-foreground"
            >
              Year
            </Label>
            <Select
              value={String(selectedYear)}
              onValueChange={(v) => selectYear(Number(v))}
            >
              <SelectTrigger id="pd-year" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                    {distributedYears.has(y) ? " (distributed)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-label-sm text-foreground">AGM date</span>
            {saved ? (
              <span
                className="figure inline-flex h-8 items-center gap-2 rounded-sm border border-border bg-muted/60 px-2.5 text-body-md text-foreground"
                title="The AGM date saved with this distribution"
              >
                <CalendarDays
                  aria-hidden
                  className="h-4 w-4 text-muted-foreground"
                />
                {fmt(dateKey)}
              </span>
            ) : (
              <div className="w-40">
                <DatePicker
                  date={pickedDate ?? dayOf(dateKey)}
                  onDateChange={setPickedDate}
                  disabledThrough={
                    cutover && cutover > `${selectedYear}-12-31`
                      ? cutover
                      : `${selectedYear}-12-31`
                  }
                />
              </div>
            )}
          </div>
          {saved ? (
            <Badge variant="success" className="px-2.5 py-1">
              <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
              Distributed
            </Badge>
          ) : (
            <Badge variant="outline" className="px-2.5 py-1">
              Preview, not saved
            </Badge>
          )}
        </div>
      </div>

      {/* The figures are to date, or part of the year is in the paper registers */}
      {!saved && (yearNotOver || cutoverInYear) && (
        <div className="flex items-start gap-3 rounded-lg border border-seal-gold bg-warning-soft/40 px-4 py-2.5 text-body-md text-foreground dark:bg-card">
          <AlertTriangle
            aria-hidden
            className="mt-0.5 h-4 w-4 shrink-0 text-warning"
          />
          <div className="space-y-0.5">
            {yearNotOver && (
              <p>
                {selectedYear} isn't over yet. These figures are to date and
                will change until 31/12/{selectedYear}.
              </p>
            )}
            {cutoverInYear && cutover && (
              <p>
                The cut-over ({fmt(cutover)}) is part-way through {selectedYear}
                . Interest collected before it is in the paper registers and
                isn't included.
              </p>
            )}
          </div>
        </div>
      )}

      {/* The year's profit, line by line, beside how the AGM splits it. Keyed by the year, so
          choosing another year writes its figures up afresh, counting up as on opening. */}
      <section
        key={selectedYear}
        className="grid grid-cols-12 gap-4 lg:items-start"
        aria-label={`Profit for ${selectedYear}`}
      >
        <Card
          tone="plum"
          className="ledger-sheet col-span-12 flex flex-col overflow-hidden lg:col-span-7"
        >
          <div className="border-b border-border px-4 py-3">
            <CardTitle>{selectedYear} Profit Breakdown</CardTitle>
            <CardDescription>
              January to December {selectedYear}, shared at the July {agmYear}{" "}
              AGM.
            </CardDescription>
          </div>
          <div className="px-4 pb-4 pt-1">
            <Line
              label="Bank profit"
              value={amount(view.bankProfit)}
              note={
                saved ? undefined : (
                  <>
                    Recorded with the meeting at which the bank's profit is
                    reported (
                    <Link
                      to="/meetings"
                      className="text-primary hover:underline"
                    >
                      Meetings → Add New Meeting
                    </Link>
                    ), dated the day the bank credited it.
                  </>
                )
              }
            >
              {!saved &&
                (yearBankProfits.length === 0 ? (
                  <p className="mt-1.5 rounded-sm border border-dashed border-border px-2.5 py-1.5 text-body-sm text-muted-foreground">
                    No bank profit recorded for {selectedYear} yet.
                  </p>
                ) : (
                  <div className="mt-1.5">
                    <ul
                      className="space-y-0.5 border-l-2 border-ledger-rule pl-3"
                      aria-label={`Bank profit for ${selectedYear}`}
                    >
                      {bankProfitsPaged.rows.map((b) => (
                        <li
                          key={b.id}
                          className="flex min-h-7 items-center gap-2 text-body-sm"
                        >
                          <Landmark
                            aria-hidden
                            className="h-3.5 w-3.5 shrink-0 text-tone"
                          />
                          <span className="min-w-0 flex-1 text-muted-foreground">
                            Credited{" "}
                            <span className="figure text-foreground">
                              {fmt(b.creditedOn)}
                            </span>{" "}
                            ·{" "}
                            {b.isOpening ? (
                              "from the paper registers"
                            ) : b.meetingDate ? (
                              <>
                                recorded at the meeting on{" "}
                                <span className="figure">
                                  {fmt(b.meetingDate)}
                                </span>
                              </>
                            ) : (
                              "its meeting was deleted"
                            )}
                          </span>
                          {isAdmin && !b.isOpening && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 shrink-0 text-destructive hover:bg-destructive-soft hover:text-destructive"
                              onClick={() =>
                                setRemoving({
                                  id: b.id,
                                  amount: b.amount,
                                  creditedOn: b.creditedOn,
                                })
                              }
                              title="Remove this bank profit"
                              aria-label={`Remove the bank profit of ${amount(b.amount)} credited ${fmt(b.creditedOn)}`}
                            >
                              <Trash2 />
                            </Button>
                          )}
                          <span className="figure w-28 shrink-0 text-right text-foreground">
                            {amount(b.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <TablePager
                      paged={bankProfitsPaged}
                      noun="bank profits"
                      className="mt-1 border-t-0 px-0 py-1"
                    />
                  </div>
                ))}
            </Line>
            {(!saved || view.bankCharges > EPS) && (
              <Line
                label="Less: bank charges"
                value={
                  view.bankCharges > EPS
                    ? `−${amount(view.bankCharges)}`
                    : amount(0)
                }
                tone={view.bankCharges > EPS ? "danger" : undefined}
                note={
                  saved ? (
                    "SMS alerts and cheque books, taken by the bank"
                  ) : (
                    <>
                      SMS alerts (once a year) and cheque books, recorded with
                      the meeting at which they are reported (
                      <Link
                        to="/meetings"
                        className="text-primary hover:underline"
                      >
                        Meetings → Add New Meeting
                      </Link>
                      ), dated the day the bank took them.
                    </>
                  )
                }
              >
                {!saved &&
                  (yearAccountCharges.length === 0 ? (
                    <p className="mt-1.5 rounded-sm border border-dashed border-border px-2.5 py-1.5 text-body-sm text-muted-foreground">
                      No bank charges recorded for {selectedYear} yet.
                    </p>
                  ) : (
                    <div className="mt-1.5">
                      <ul
                        className="space-y-0.5 border-l-2 border-ledger-rule pl-3"
                        aria-label={`Bank charges for ${selectedYear}`}
                      >
                        {accountChargesPaged.rows.map((c) => (
                          <li
                            key={c.id}
                            className="flex min-h-7 items-center gap-2 text-body-sm"
                          >
                            <Landmark
                              aria-hidden
                              className="h-3.5 w-3.5 shrink-0 text-tone"
                            />
                            <span className="min-w-0 flex-1 text-muted-foreground">
                              <span className="text-foreground">
                                {ACCOUNT_CHARGE_LABEL[c.kind]}
                              </span>
                              , taken{" "}
                              <span className="figure text-foreground">
                                {fmt(c.chargedOn)}
                              </span>{" "}
                              ·{" "}
                              {c.meetingDate ? (
                                <>
                                  recorded at the meeting on{" "}
                                  <span className="figure">
                                    {fmt(c.meetingDate)}
                                  </span>
                                </>
                              ) : (
                                "its meeting was deleted"
                              )}
                            </span>
                            {isAdmin && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 shrink-0 text-destructive hover:bg-destructive-soft hover:text-destructive"
                                onClick={() =>
                                  setRemovingCharge({
                                    id: c.id,
                                    kind: c.kind,
                                    amount: c.amount,
                                    chargedOn: c.chargedOn,
                                  })
                                }
                                title="Remove this bank charge"
                                aria-label={`Remove the ${ACCOUNT_CHARGE_LABEL[c.kind].toLowerCase()} of ${amount(c.amount)} taken ${fmt(c.chargedOn)}`}
                              >
                                <Trash2 />
                              </Button>
                            )}
                            <span className="figure w-28 shrink-0 text-right text-destructive">
                              −{amount(c.amount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <TablePager
                        paged={accountChargesPaged}
                        noun="bank charges"
                        className="mt-1 border-t-0 px-0 py-1"
                      />
                    </div>
                  ))}
              </Line>
            )}
            <Line
              label="Loan interest collected"
              note={
                view.fromRegisters
                  ? "From the paper registers"
                  : saved
                    ? "Loans repaid in full that year"
                    : `${plural(view.collectedLoans.length, "loan")} repaid in full`
              }
              value={amount(view.loanInterest)}
            />
            <Line
              label="Late penalties collected"
              value={amount(view.loanPenalties)}
            />
            <Line
              label="Absence charges"
              note={`${plural(view.absences, "absence")} × ${amount(view.absenceFine)}${view.fromRegisters ? " (the registers' rule)" : ""}, from members' savings`}
              value={amount(view.absencePenalties)}
            />
            {view.leaverCharges > EPS && (
              <Line
                label="Absence charges of members who left"
                note={`${view.leavers.map((l) => l.name).join(", ") || "Taken"} when they left MSO`}
                value={amount(view.leaverCharges)}
              />
            )}
            <div className="-mt-px flex items-baseline justify-between gap-4 border-t-2 border-foreground pt-2 text-label-lg">
              <span className="text-foreground">
                Total {selectedYear} profit
              </span>
              <span
                className={cn(
                  "figure",
                  shortfall ? "text-destructive" : "text-success",
                )}
              >
                {amount(view.totalProfit)}
              </span>
            </div>
            {shortfall && (
              <p className="mt-3 text-xs text-muted-foreground">
                The bank charges are more than the rest of the {selectedYear}{" "}
                profit, so the reserve fund pays the difference and there are no
                dividends.
              </p>
            )}
            {!saved && registers && (
              <p className="mt-3 text-xs text-muted-foreground">
                {selectedYear} is in the paper registers: its loan interest,
                late penalties and each member's absences are the figures
                entered with the opening balances.
              </p>
            )}
          </div>

          {view.collectedLoans.length > 0 && (
            <div className="border-t border-border">
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                aria-expanded={showDetails}
                aria-controls="pd-loans-repaid"
                className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-label-sm text-muted-foreground transition-colors duration-100 hover:bg-tone/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                {showDetails ? (
                  <ChevronDown aria-hidden className="h-4 w-4" />
                ) : (
                  <ChevronRight aria-hidden className="h-4 w-4" />
                )}
                Details: loans repaid in full in {selectedYear}
                <span className="figure ml-auto font-normal">
                  {plural(view.collectedLoans.length, "loan")}
                </span>
              </button>
              {showDetails && (
                <div id="pd-loans-repaid" className="border-t border-border">
                  <LoansRepaid
                    loans={view.collectedLoans}
                    year={selectedYear}
                    interest={loanInterestListed}
                    penalties={loanPenaltiesListed}
                    amount={amount}
                    fmt={fmt}
                  />
                  <p className="border-t border-ledger-rule px-4 py-2.5 text-xs text-muted-foreground">
                    Each member's absences and absence charge are in the
                    Members' dividends table below.
                  </p>
                </div>
              )}
            </div>
          )}
        </Card>

        <Card
          tone="gold"
          className="ledger-sheet col-span-12 flex flex-col overflow-hidden lg:col-span-5"
        >
          <div className="border-b border-border px-4 py-3">
            <CardTitle>
              {shortfall
                ? "AGM Split"
                : `AGM Split (${view.reservePercent}% / ${membersPct}%)`}
            </CardTitle>
            {saved ? (
              <CardDescription className="flex items-start gap-1.5">
                <CheckCircle2
                  aria-hidden
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success"
                />
                <span>
                  Distributed at the AGM on{" "}
                  <span className="figure font-semibold text-foreground">
                    {fmt(dateKey)}
                  </span>
                  . These are the figures saved then; a year is distributed only
                  once.
                </span>
              </CardDescription>
            ) : (
              <CardDescription>
                The Annual General Meeting in July {agmYear}. Dividends are
                credited to members' savings on this date.
              </CardDescription>
            )}
          </div>
          <div className="flex flex-1 flex-col gap-4 px-4 pb-4 pt-1">
            <div>
              <Line
                label={
                  shortfall
                    ? "Reserve fund: pays the bank charges beyond the profit"
                    : `Reserve fund (${view.reservePercent}%)`
                }
                value={amount(view.reserve)}
                tone={shortfall ? "danger" : "primary"}
              />
              <Line
                label={
                  shortfall
                    ? "Members' dividends"
                    : `Members' dividends (${membersPct}%)`
                }
                value={amount(view.pool)}
                tone="success"
              />
            </div>

            {/* What happens at the AGM: two separate entries in members' savings, never netted, so the
                charges never read as coming off the dividends. */}
            <div>
              <p className="text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-muted-foreground">
                On the AGM day, <span className="figure">{fmt(dateKey)}</span>
              </p>
              <Line
                label="Dividends credited to members' savings, in full"
                value={`+${amount(view.dividends)}`}
                tone="success"
              />
              <Line
                label="Absence charges taken from absent members' savings"
                value={
                  view.absencePenalties > EPS
                    ? `−${amount(view.absencePenalties)}`
                    : amount(view.absencePenalties)
                }
                tone={view.absencePenalties > EPS ? "danger" : undefined}
              />
              {view.absencePenalties > EPS && (
                <p className="mt-2 text-xs text-muted-foreground">
                  The charges come out of the members' own savings at the AGM,
                  not out of their dividends.
                </p>
              )}
              {view.waived > EPS && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {amount(view.waived)} of absence charges was waived: when this
                  distribution was made, a charge was never more than the
                  member's share.
                </p>
              )}
            </div>

            {!saved && (
              <p className="text-xs text-muted-foreground">
                Reserve fund{" "}
                <span className="figure text-foreground">
                  {plan.reservePercent}%
                </span>{" "}
                of the total profit
                {plan.fromRegisters ? " (Settings → Money rules)" : ""}; absence
                charge{" "}
                {/* <span className="figure text-foreground">
                  {amount(absenceFine)}
                </span>{" "} */}
                for each meeting missed, {""}
                {/* {plan.fromRegisters ? `, the registers' rule for ${selectedYear} from the opening-balances file` : ""},  */}
                taken from the member's savings at the AGM
                {plan.fromRegisters ? "" : " (Settings → Money rules)"}.
              </p>
            )}

            {blockers.length > 0 && (
              <ul className="space-y-1 rounded-sm border border-destructive/40 bg-destructive-soft/40 px-3 py-2 text-xs text-destructive dark:bg-card">
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}

            <div className="mt-auto space-y-2">
              <div className="flex flex-wrap gap-2">
                {saved ? (
                  <>
                    {canSaveReports && (
                      <Button
                        type="button"
                        className="flex-1"
                        onClick={saveYearReports}
                        disabled={savingReports}
                      >
                        {savingReports ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <FolderDown />
                        )}
                        {savingReports
                          ? "Saving reports…"
                          : `Save the ${selectedYear} reports`}
                      </Button>
                    )}
                    <ViewReportButton
                      request={{
                        kind: "profit-distribution",
                        distributionId: saved.id,
                      }}
                      label="Profit Distribution Statement"
                      size="default"
                      className="flex-1"
                    />
                  </>
                ) : (
                  <Button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    disabled={saving || blockers.length > 0}
                    className="flex-1"
                  >
                    {saving ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <PieChart />
                    )}
                    {saving
                      ? "Distributing…"
                      : `Distribute the ${selectedYear} profit`}
                  </Button>
                )}
              </div>
              {canSaveReports && (
                <p className="text-xs text-muted-foreground">
                  Saves the year's main reports as PDFs in a folder you choose,
                  for the committee's file: the financial statements, trial
                  balance, cash book, contribution and meetings registers,
                  reserve fund ledger, loan portfolio and register of members
                  for {selectedYear}, and this distribution statement.
                </p>
              )}
            </div>
          </div>
        </Card>
      </section>

      {/* Distribution history: every part of each year's total, one row per year */}
      {history.length > 0 && (
        <Card tone="indigo" className="ledger-sheet overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-3">
            <CardTitle>Distribution History</CardTitle>
            <CardDescription>
              Pick a year to show its distribution.
            </CardDescription>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Year · AGM</TableHead>
                <TableHead className="num">Bank profit</TableHead>
                <TableHead className="num">Loan interest</TableHead>
                <TableHead className="num">Penalties</TableHead>
                <TableHead className="num">Absence charges</TableHead>
                <TableHead className="num">Total</TableHead>
                <TableHead className="num">Reserve</TableHead>
                <TableHead className="num pr-4">Dividends</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {historyPaged.rows.map((d) => {
                const y = yearOf(d);
                const total = Number(d.totalProfit);
                const reserve = Number(d.reserveAllocation);
                const dividends = d.memberAllocations.reduce(
                  (s, a) => s + dividendOf(a),
                  0,
                );
                const oldMethod = !d.profitYear;
                const active = y === selectedYear;
                return (
                  <TableRow
                    key={d.id}
                    onClick={() => selectYear(y)}
                    aria-selected={active}
                    className={cn(
                      "cursor-pointer",
                      active &&
                        "bg-tone/10 hover:bg-tone/15 [&>td:first-child]:shadow-[inset_3px_0_0_hsl(var(--t))]",
                    )}
                  >
                    <TableCell className="pl-4">
                      <p className="figure font-semibold text-foreground">
                        {y}
                      </p>
                      <p className="figure whitespace-nowrap text-xs text-muted-foreground">
                        {fmt(String(d.date))}
                      </p>
                      {oldMethod && (
                        <p className="text-xs text-muted-foreground">
                          Old method: bank profit only
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="figure num">
                      {amount(oldMethod ? total : Number(d.bankProfit || 0))}
                      {Number(d.bankCharges || 0) > EPS && (
                        <span className="block text-xs text-destructive">
                          −{amount(Number(d.bankCharges))} charges
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="figure num">
                      {oldMethod ? "—" : amount(Number(d.loanInterest || 0))}
                    </TableCell>
                    <TableCell className="figure num">
                      {oldMethod ? "—" : amount(Number(d.loanPenalties || 0))}
                    </TableCell>
                    <TableCell className="figure num">
                      {oldMethod
                        ? "—"
                        : amount(Number(d.absencePenalties || 0))}
                    </TableCell>
                    <TableCell className="figure num font-semibold text-foreground">
                      {amount(total)}
                    </TableCell>
                    <TableCell className="figure num text-tone-ink">
                      {amount(reserve)}
                      <span className="block text-xs text-muted-foreground">
                        {total > 0
                          ? `${Math.round((reserve / total) * 1000) / 10}%`
                          : ""}
                      </span>
                    </TableCell>
                    <TableCell className="figure num pr-4 font-semibold text-success">
                      {amount(dividends)}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {d.memberAllocations.length} members
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <TablePager paged={historyPaged} noun="distributions" />
        </Card>
      )}

      {/* Members' dividends: the preview, or the saved figures for a distributed year. Folded by
          default so the page stays short as members and years are added; the head still gives the
          totals. */}
      <Card tone="emerald" className="ledger-sheet overflow-hidden">
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3",
            showMembers && "border-b border-border",
          )}
        >
          <CardTitle>
            <button
              type="button"
              onClick={() => setShowMembers((v) => !v)}
              aria-expanded={showMembers}
              aria-controls="members-dividends"
              className="flex items-center gap-2 rounded-sm text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {showMembers ? (
                <ChevronDown aria-hidden className="h-4 w-4 shrink-0" />
              ) : (
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0" />
              )}
              Members' Dividends ({selectedYear})
              {saved ? (
                <Badge variant="success">Saved {fmt(dateKey)}</Badge>
              ) : (
                <Badge variant="outline">Preview</Badge>
              )}
            </button>
          </CardTitle>
          {showMembers ? (
            <p className="text-body-sm text-muted-foreground">
              Shares in proportion to savings on{" "}
              <span className="figure">31/12/{selectedYear}</span> · savings on
              the AGM day, <span className="figure">{fmt(dateKey)}</span>:
              before + dividend − absence charge = after
            </p>
          ) : (
            <p className="text-body-sm text-muted-foreground">
              <span className="figure">
                {plural(view.rows.length, "member")}
              </span>{" "}
              · dividends{" "}
              <span className="figure font-semibold text-success">
                {amount(view.dividends)}
              </span>
              {view.absencePenalties > EPS && (
                <>
                  {" "}
                  · absence charges{" "}
                  <span className="figure font-semibold text-destructive">
                    {amount(view.absencePenalties)}
                  </span>
                </>
              )}
            </p>
          )}
        </div>
        {showMembers && (
          <div id="members-dividends">
            {view.rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-body-md text-muted-foreground">
                No member has savings on 31/12/{selectedYear}.
              </p>
            ) : (
              // Read across each row: savings before the AGM, plus the dividend, less any absence
              // charge, give the savings after. The share's basis (savings on 31/12) is in its tooltip.
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Member</TableHead>
                    <TableHead
                      className="num"
                      title={`Each member's savings on 31/12/${selectedYear} as a part of all members' savings`}
                    >
                      Share (%)
                    </TableHead>
                    <TableHead className="num">Savings before</TableHead>
                    <TableHead className="num">Dividend</TableHead>
                    <TableHead className="num">Absence charge</TableHead>
                    <TableHead className="num pr-4">Savings after</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {membersPaged.rows.map((r) => {
                    const s = agmSavings.get(r.memberId);
                    return (
                      <TableRow key={r.memberId}>
                        <TableCell className="whitespace-nowrap pl-4 font-semibold text-foreground">
                          {r.name}
                          {r.leftOn && (
                            // A leaver shares in the years they completed (to 31 December), and is
                            // paid the dividend afterwards with Settle balance.
                            <span className="block text-xs font-normal text-muted-foreground">
                              Left MSO {fmt(r.leftOn)}
                              {r.leftOn === `${selectedYear}-12-31` &&
                                ", absence charges taken then"}
                            </span>
                          )}
                        </TableCell>
                        <TableCell
                          className="figure num text-muted-foreground"
                          title={`Savings on 31/12/${selectedYear}: ${amount(r.savings)}`}
                        >
                          {(r.ratio * 100).toFixed(2)}%
                        </TableCell>
                        <TableCell className="figure num">
                          {s ? amount(s.before) : "—"}
                        </TableCell>
                        <TableCell className="figure num font-semibold text-success">
                          +{amount(r.dividend)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "figure num",
                            r.charge > EPS
                              ? "text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {r.charge > EPS ? `−${amount(r.charge)}` : "—"}
                          {r.absences > 0 && (
                            <span className="block text-xs text-muted-foreground">
                              {plural(r.absences, "absence")}
                              {r.waived > EPS && `, ${amount(r.waived)} waived`}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="figure num pr-4 font-semibold text-foreground">
                          {s ? amount(s.after) : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="pl-4">
                      Total ({plural(view.rows.length, "member")})
                    </TableCell>
                    <TableCell className="figure num">100.00%</TableCell>
                    <TableCell className="figure num">
                      {amount(savingsBefore)}
                    </TableCell>
                    <TableCell className="figure num text-success">
                      +{amount(view.dividends)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "figure num",
                        view.absencePenalties > EPS && "text-destructive",
                      )}
                    >
                      {view.absencePenalties > EPS
                        ? `−${amount(view.absencePenalties)}`
                        : "—"}
                      {view.absences > 0 && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {plural(view.absences, "absence")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="figure num pr-4">
                      {amount(savingsAfter)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            )}
            <TablePager paged={membersPaged} noun="members" />
          </div>
        )}
      </Card>

      {/* Distribute: the figures restated as a short ruled statement before anything is saved */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="max-w-md gap-0 overflow-hidden p-0">
          <AlertDialogHeader className="space-y-1 border-b border-border px-5 py-3.5">
            <AlertDialogTitle>
              Distribute the {selectedYear} profit?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              At the AGM on <span className="figure">{fmt(dateKey)}</span>. A
              year can be distributed only once, so check the figures before
              confirming.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 px-5 py-4">
            <dl className="text-body-md [&>div:last-child]:border-b-0">
              <div className="flex items-baseline justify-between gap-4 border-b-2 border-foreground pb-1.5 font-semibold">
                <dt>Total profit</dt>
                <dd className="figure">{amount(plan.totalProfit)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-b border-ledger-rule py-1.5">
                <dt className="text-muted-foreground">
                  {plan.reserve < 0
                    ? "Paid by the reserve fund (bank charges beyond the profit)"
                    : `To the reserve fund (${plan.reservePercent}%)`}
                </dt>
                <dd
                  className={cn(
                    "figure font-semibold",
                    plan.reserve < 0 ? "text-destructive" : "text-tone-ink",
                  )}
                >
                  {amount(plan.reserve)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-b border-ledger-rule py-1.5">
                <dt className="text-muted-foreground">
                  In dividends credited to {plan.rows.length} member
                  {plan.rows.length === 1 ? "'s" : "s'"} savings on{" "}
                  <span className="figure">{fmt(dateKey)}</span>
                </dt>
                <dd className="figure font-semibold text-success">
                  {amount(plan.dividends)}
                </dd>
              </div>
              {plan.absencePenalties > EPS && (
                <div className="flex items-baseline justify-between gap-4 border-b border-ledger-rule py-1.5">
                  <dt className="text-muted-foreground">
                    Absence charges taken the same day from the savings of the{" "}
                    {plural(
                      plan.rows.filter((r) => r.charge > EPS).length,
                      "member",
                    )}{" "}
                    marked absent in {selectedYear}
                  </dt>
                  <dd className="figure font-semibold text-destructive">
                    {amount(plan.absencePenalties)}
                  </dd>
                </div>
              )}
            </dl>
            {plan.bankProfit <= EPS && (
              <p className="flex items-start gap-2 rounded-sm border border-seal-gold bg-warning-soft/40 px-3 py-2 text-body-sm font-medium text-foreground dark:bg-card">
                <AlertTriangle
                  aria-hidden
                  className="mt-px h-4 w-4 shrink-0 text-warning"
                />
                No bank profit is recorded for {selectedYear}. Go ahead only if
                there was none.
              </p>
            )}
          </div>
          <AlertDialogFooter className="border-t border-border bg-muted/50 px-5 py-3">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={run}>
              <PieChart />
              Distribute
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!removing}
        onOpenChange={(o) => {
          if (!o) setRemoving(null);
        }}
      >
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this bank profit?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing && (
                <>
                  <span className="figure font-semibold text-foreground">
                    {amount(removing.amount)}
                  </span>{" "}
                  credited on{" "}
                  <span className="figure">{fmt(removing.creditedOn)}</span>{" "}
                  will be taken out of the {selectedYear} profit and out of
                  Total Savings.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmRemove}
              className={buttonVariants({ variant: "destructive" })}
            >
              <Trash2 />
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!removingCharge}
        onOpenChange={(o) => {
          if (!o) setRemovingCharge(null);
        }}
      >
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this bank charge?</AlertDialogTitle>
            <AlertDialogDescription>
              {removingCharge && (
                <>
                  The {ACCOUNT_CHARGE_LABEL[removingCharge.kind].toLowerCase()}{" "}
                  of{" "}
                  <span className="figure font-semibold text-foreground">
                    {amount(removingCharge.amount)}
                  </span>{" "}
                  taken on{" "}
                  <span className="figure">
                    {fmt(removingCharge.chargedOn)}
                  </span>{" "}
                  will no longer come off the {selectedYear} profit, and Total
                  Savings will go up by it.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmRemoveCharge}
              className={buttonVariants({ variant: "destructive" })}
            >
              <Trash2 />
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** One line of the breakdown or the split: its label (and a note under it) and its figure on the right. */
function Line({ label, note, value, tone, children }: { label: string; note?: ReactNode; value: string; tone?: "primary" | "success" | "danger"; children?: ReactNode }) {
  return (
    <div className="border-b border-ledger-rule py-1.5">
      <div className="flex items-baseline justify-between gap-4">
        <div className="min-w-0">
          <p className="text-body-md text-foreground">{label}</p>
          {note && <p className="text-body-sm text-muted-foreground">{note}</p>}
        </div>
        <p
          className={cn(
            "figure shrink-0 font-semibold",
            tone === "primary" ? "text-tone-ink" : tone === "success" ? "text-success" : tone === "danger" ? "text-destructive" : "text-foreground",
          )}
        >
          <CountUp value={value} />
        </p>
      </div>
      {children}
    </div>
  );
}

/** The loans whose interest and penalties are in the year's profit, with their totals (for every loan, not just the page shown). */
function LoansRepaid({ loans, year, interest, penalties, amount, fmt }: { loans: CollectedLoan[]; year: number; interest: number; penalties: number; amount: (n: number) => string; fmt: (key: string) => string }) {
  const paged = usePaged(loans, year);
  return (
    <>
      <Table>
        <caption className="sr-only">Loans repaid in full in {year}</caption>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Loan</TableHead>
            <TableHead>Member</TableHead>
            <TableHead>Repaid on</TableHead>
            <TableHead className="num">Interest</TableHead>
            <TableHead className="num pr-4">Penalties</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {paged.rows.map((l, i) => (
            <TableRow key={paged.offset + i}>
              <TableCell className="figure whitespace-nowrap pl-4 text-muted-foreground">{l.loanNo}</TableCell>
              <TableCell className="text-foreground">{l.memberName}</TableCell>
              <TableCell className="figure whitespace-nowrap text-muted-foreground">{fmt(l.repaidOn)}</TableCell>
              <TableCell className="figure num">{amount(l.interest)}</TableCell>
              <TableCell className="figure num pr-4">{l.penalties > EPS ? amount(l.penalties) : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={3} className="pl-4">Total</TableCell>
            <TableCell className="figure num">{amount(interest)}</TableCell>
            <TableCell className="figure num pr-4">{amount(penalties)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
      <TablePager paged={paged} noun="loans" />
    </>
  );
}
