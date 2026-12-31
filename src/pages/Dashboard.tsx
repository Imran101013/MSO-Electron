import StatCard from "@/components/StatCard";
import CountUp from "@/components/CountUp";
import BackupReminder from "@/components/BackupReminder";
import AmountsNote from "@/components/AmountsNote";
import CircularShareDialog from "@/components/CircularShareDialog";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type RectangleProps,
  type TooltipProps,
} from "recharts";
import { useMembers } from "@/hooks/useMembers";
import NamesakeNote from "@/components/NamesakeNote";
import { namesakesOf } from "@/lib/namesakes";
import { useMeetings } from "@/hooks/useMeetings";
import { parseLocalDate, useLoans } from "@/hooks/useLoans";
import { useContributions } from "@/hooks/useContributions";
import { useReserveTransactions } from "@/hooks/useReserveTransactions";
import { useTotalSavings, type BalancePoint } from "@/hooks/useTotalSavings";
import { loanDueDate } from "@/utils/loanPenalty";
import { getMeetingRecord, type MeetingRecord } from "@/utils/meetingShare";
import { useSettings } from "@/contexts/SettingsContext";
import { chartMotion, useMotionAllowed } from "@/lib/motion";
import { Link, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { differenceInCalendarDays, format, isLastDayOfMonth, isSameDay, startOfDay } from "date-fns";
import { Cell } from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn, formatTime } from "@/lib/utils";
import { tinted } from "@/lib/tones";
import { AlertTriangle, Banknote, CalendarDays, Landmark, MapPin, PiggyBank, Plus, Users } from "lucide-react";

const LOAN_ROWS = 5;

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const localDate = (date: string) => parseLocalDate(String(date).slice(0, 10));

/** Round axis steps (0, 10K, 20K…) instead of whatever evenly divides the tallest bar. */
function niceTicks(max: number, count = 4) {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

const axisTick = { fontSize: 11, fontFamily: "Encode Sans", fill: "hsl(var(--muted-foreground))" };
// Month names under the bars are small labels (label-sm), as in the ledger's column heads.
const monthTick = { ...axisTick, fontWeight: 600 };

/** A month-end balance with its change from the month before, for the Dashboard's balance bars. */
interface BalanceBarPoint extends BalancePoint {
  change: number | null;
  previousDate: string | null;
  direction: "up" | "down" | "flat";
}

const balanceBarFill = (direction: BalanceBarPoint["direction"]) =>
  direction === "up"
    ? "hsl(var(--success))"
    : direction === "down"
      ? "hsl(var(--destructive))"
      : "hsl(var(--t))";

/** A link in a panel's head or foot ("View all →"). */
const panelLink = "whitespace-nowrap rounded-sm text-[11px] font-semibold text-tone-ink hover:underline";
/** The inline link in an empty state or a note. */
const textLink = "text-primary underline underline-offset-4 hover:text-primary/80 transition-colors";

export default function Dashboard() {
  const { settings } = useSettings();
  // The charts draw themselves in when the page opens (lib/motion.ts).
  const motion = useMotionAllowed();
  const navigate = useNavigate();
  const { members, isLoading: membersLoading } = useMembers();
  const namesakes = useMemo(() => namesakesOf(members), [members]);
  const { meetings, upcomingMeetings, unrecordedMeetings, isLoading: meetingsLoading } = useMeetings();
  const { loans, installments, getLoanStats, isOverdue, isLoading: loansLoading } = useLoans();
  const { contributions, isLoading: contributionsLoading } = useContributions();
  const { getReserveFundTotal, isLoading: reserveLoading } = useReserveTransactions();
  const [circularOpen, setCircularOpen] = useState(false);

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  // The last meeting held. One recorded today counts as held: its attendance and savings are in.
  const lastMeeting = useMemo(() => {
    return meetings
      .filter(m => localDate(m.meeting_date) <= todayStart)
      .reduce<(typeof meetings)[number] | null>((a, b) => (!a || b.meeting_date > a.meeting_date ? b : a), null);
    // todayStart only changes with the calendar day, which a remount picks up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetings]);

  // Get future meetings from both tables
  const allUpcomingMeetings = useMemo(() => {
    // Future meetings from meetings table (with agenda)
    const futureMeetings = meetings
      .filter(m => localDate(m.meeting_date) > todayStart)
      .map(m => ({
        id: m.id,
        date: m.meeting_date,
        venue: m.agenda,
        time: null as string | null,
        type: 'meeting' as const,
      }));

    // Scheduled upcoming meetings (with venue/time), except one already held today.
    const scheduled = upcomingMeetings
      .filter(m => m.meeting_date.slice(0, 10) !== lastMeeting?.meeting_date.slice(0, 10))
      .map(m => ({
        id: m.id,
        date: m.meeting_date,
        venue: m.venue,
        time: m.meeting_time,
        type: 'upcoming' as const,
      }));

    // Combine and sort by date
    return [...futureMeetings, ...scheduled].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetings, upcomingMeetings, lastMeeting]);
  // The Dashboard shows only the next one; the Meetings page lists them all.
  const nextMeeting = allUpcomingMeetings[0] ?? null;

  // What happened at the last meeting: the same record the Meetings page shows and shares on
  // WhatsApp, so the figures always agree. record is null when it couldn't be loaded.
  const [lastRecord, setLastRecord] = useState<{ id: string; record: MeetingRecord | null } | null>(null);
  useEffect(() => {
    if (!lastMeeting) return;
    let cancelled = false;
    getMeetingRecord(lastMeeting)
      .then((record) => { if (!cancelled) setLastRecord({ id: lastMeeting.id, record }); })
      .catch(() => { if (!cancelled) setLastRecord({ id: lastMeeting.id, record: null }); });
    return () => { cancelled = true; };
  }, [lastMeeting]);
  const lastLoaded = lastMeeting !== null && lastRecord?.id === lastMeeting.id;
  const last = lastLoaded ? lastRecord.record : null;

  // Members now: not those who left MSO.
  const totalMembers = useMemo(() => members.filter((m) => !m.left_on).length, [members]);
  const leftCount = members.length - totalMembers;

  // Total savings: the money in the bank account (see hooks/useTotalSavings.ts).
  // With the balance at each month end for the last 12 months, for the line on its card.
  const { totalSavings, trend: balanceTrend, isLoading: savingsLoading } = useTotalSavings(12);
  const balanceChange = balanceTrend.length > 1 ? totalSavings - balanceTrend[0].cash : null;
  // The line's scale: from a little under its lowest point to a little over its highest, so the
  // months' rises and falls show (a sparkline, so no axis and not from zero).
  const balanceDomain = useMemo<[number, number]>(() => {
    const values = balanceTrend.map((p) => p.cash);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.05 || 1;
    return [lo - pad, hi + pad];
  }, [balanceTrend]);

  // Each bar's rise or fall from the month before: green for a rise, rose for a decrease,
  // the card's own navy for the starting point and for months with no change.
  const balanceBars = useMemo<BalanceBarPoint[]>(
    () =>
      balanceTrend.map((point, i) => {
        const previous = i > 0 ? balanceTrend[i - 1] : null;
        const change = previous ? point.cash - previous.cash : null;
        return {
          ...point,
          change,
          previousDate: previous?.date ?? null,
          direction: change === null || change === 0 ? "flat" : change > 0 ? "up" : "down",
        };
      }),
    [balanceTrend],
  );
  const balanceRises = balanceBars.filter((p) => p.direction === "up").length;
  const balanceFalls = balanceBars.filter((p) => p.direction === "down").length;

  // Calculate active loans (remaining amount)
  const activeLoans = useMemo(() => {
    return loans
      .filter(loan => loan.status === "active")
      .reduce((sum, loan) => sum + loan.remaining_amount, 0);
  }, [loans]);

  // Reserve fund total
  const reserveFund = useMemo(() => {
    return getReserveFundTotal();
  }, [getReserveFundTotal]);

  const loanStats = useMemo(() => getLoanStats(), [getLoanStats, loans]);

  // Active loans for the register: overdue ones first, then by the date they fall due. What the
  // member owes is the amount lent plus the interest fixed at issue plus the bank's charge on the
  // withdrawal, as on the Loans page; Outstanding is what is left of that after repayments.
  const activeLoanRows = loans
    .filter(loan => loan.status === "active")
    .map(loan => ({
      ...loan,
      due: loanDueDate(loan.loan_date, loan.term_months),
      overdue: isOverdue(loan),
      interest: Math.round((Number(loan.total_payable) - Number(loan.amount)) * 100) / 100,
      bankCharge: Number(loan.bank_charge) || 0,
    }))
    .sort((a, b) => (a.overdue === b.overdue ? a.due.localeCompare(b.due) : a.overdue ? -1 : 1));

  // Aggregate savings contributions by month-year
  const savingsData = useMemo(() => {
    const monthlyData: { [key: string]: number } = {};
    // Balances brought forward from the paper registers are not a month's contributions.
    contributions.filter((c) => !c.is_opening).forEach((contribution) => {
      const date = new Date(contribution.contribution_date);
      const monthKey = format(date, "yyyy-MM");
      monthlyData[monthKey] = (monthlyData[monthKey] || 0) + contribution.amount;
    });
    return Object.entries(monthlyData)
      .map(([key, savings]) => ({
        key,
        month: format(new Date(key + "-01"), "MMM yy"),
        savings,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [contributions]);

  // Aggregate loan issued by month-year
  const loanIssuedData = useMemo(() => {
    const monthlyData: { [key: string]: number } = {};
    // Loans brought in from the paper registers were lent before the cut-over; their repayments up
    // to then are in the registers too, so neither side belongs on the app's monthly trend.
    loans.filter((loan) => !loan.opening_as_at).forEach((loan) => {
      const date = new Date(loan.loan_date);
      const monthKey = format(date, "yyyy-MM");
      monthlyData[monthKey] = (monthlyData[monthKey] || 0) + loan.amount;
    });
    return monthlyData;
  }, [loans]);

  // Aggregate loan recovered by month-year from installments
  const loanRecoveredData = useMemo(() => {
    const monthlyData: { [key: string]: number } = {};
    installments.forEach((installment) => {
      const date = new Date(installment.payment_date);
      const monthKey = format(date, "yyyy-MM");
      monthlyData[monthKey] = (monthlyData[monthKey] || 0) + installment.amount;
    });
    return monthlyData;
  }, [installments]);

  // Combine issued and recovered for loans trend
  const loansData = useMemo(() => {
    const allMonths = new Set([
      ...Object.keys(loanIssuedData),
      ...Object.keys(loanRecoveredData),
    ]);
    return Array.from(allMonths)
      .map((key) => ({
        key,
        month: format(new Date(key + "-01"), "MMM yy"),
        issued: loanIssuedData[key] || 0,
        recovered: loanRecoveredData[key] || 0,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [loanIssuedData, loanRecoveredData]);

  const savingsTicks = niceTicks(Math.max(0, ...savingsData.map(d => d.savings)));
  const loansTicks = niceTicks(Math.max(0, ...loansData.map(d => Math.max(d.issued, d.recovered))));

  const isLoading = membersLoading || meetingsLoading || loansLoading || contributionsLoading || reserveLoading;

  const today = useMemo(() => format(new Date(), "EEEE, dd MMMM yyyy"), []);
  const amount = (n: number) => Number(n).toLocaleString();

  const whenLabel = (date: string) => {
    const days = differenceInCalendarDays(localDate(date), todayStart);
    return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
  };

  const penaltyRate = Number(settings.latePenaltyPerMonth) || 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Page head: title, the organisation and today's date, and the two everyday actions. The
          Loans and Meetings pages open the dialog named in the router state. */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div>
          <h1 className="font-headline text-headline-lg text-foreground">Dashboard</h1>
          <p className="text-body-md text-muted-foreground">
            Mogh Students Organisation · <span className="figure">{today}</span> · <AmountsNote />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => navigate("/loans", { state: { open: "record-payment" } })}>
            <Banknote aria-hidden /> Record Loan Payment
          </Button>
          <Button onClick={() => navigate("/meetings", { state: { open: "add-meeting" } })}>
            <Plus aria-hidden /> Add New Meeting
          </Button>
        </div>
      </div>

      <BackupReminder />

      {/* Top band: the balance the khata is kept for (the money in the bank) beside the four slips. */}
      <section className="grid grid-cols-12 items-stretch gap-4" aria-label="Key balances">
        {/* The balance, then a bar chart of it at each month end over the last 12 months filling the
            card (it stretches to the slips' height), and how much it has moved in that time. */}
        <article className={cn("ledger-sheet col-span-12 flex flex-col gap-1 rounded-lg border p-5 text-card-foreground lg:col-span-5", tinted("navy"))}>
          <div className="flex items-start justify-between gap-1">
            <div>
              <p className="text-label-sm uppercase tracking-wider text-tone-ink">Total Savings (bank balance)</p>
              <p className="figure mt-1 font-display text-[20px] text-foreground">
                <CountUp value={isLoading || savingsLoading ? "—" : totalSavings.toLocaleString()} duration={1100} />
              </p>
              <p className="figure text-body-sm text-muted-foreground">As at {today}</p>
            </div>
            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-tone/15">
              <Landmark className="h-5 w-5 text-tone" />
            </span>
          </div>

          {!savingsLoading && balanceTrend.length > 1 && (
            <div className="flex min-h-[80px] flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <p className="text-body-sm text-muted-foreground">Balance at each month end, last 12 months</p>
                {/* <p className="flex items-center gap-2.5 text-label-sm text-muted-foreground" aria-label="Green ▲ rise, rose ▼ decrease">
                  <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-[1px] bg-success" />▲ Rise</span>
                  <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-[1px] bg-destructive" />▼ Decrease</span>
                </p> */}
              </div>
              <div
                role="img"
                aria-label={`Bank balance from ${balanceTrend[0].cash.toLocaleString()} on ${format(parseLocalDate(balanceTrend[0].date), settings.dateFormat)} to ${totalSavings.toLocaleString()} today; ${balanceRises} months up, ${balanceFalls} months down`}
                className="relative min-h-14 flex-1"
              >
                <div className="absolute inset-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={balanceBars} margin={{ top: 14, right: 6, bottom: 0, left: 6 }}>
                      <XAxis
                        dataKey="date"
                        tick={{ ...axisTick, fontSize: 10 }}
                        tickFormatter={(d: string) => format(parseLocalDate(d), "MMM yy")}
                        tickLine={false}
                        axisLine={{ stroke: "hsl(var(--border))" }}
                        interval="preserveStartEnd"
                        minTickGap={12}
                      />
                      <YAxis hide domain={balanceDomain} />
                      <Tooltip
                        cursor={{ fill: "hsl(var(--t))", fillOpacity: 0.12 }}
                        content={<BalanceTooltip dateFormat={settings.dateFormat} />}
                      />
                      <Bar dataKey="cash" shape={<BalanceBarShape />} maxBarSize={18} {...chartMotion(motion, 800, 250)} />
                      {/* Today, the figure above. */}
                      <ReferenceDot
                        x={balanceBars[balanceBars.length - 1].date}
                        y={totalSavings}
                        r={4}
                        fill="hsl(var(--t))"
                        stroke="hsl(var(--t-soft))"
                        strokeWidth={2}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          <div className="mt-auto flex items-center justify-between gap-3 border-t border-border/60 pt-3">
            {balanceChange !== null ? (
              <p className="figure text-body-sm text-muted-foreground">
                {balanceChange === 0 ? (
                  "No change"
                ) : (
                  <>
                    {balanceChange > 0 ? "Up" : "Down"}{" "}
                    <span className="font-semibold text-foreground"><CountUp value={Math.abs(balanceChange).toLocaleString()} /></span>
                  </>
                )}{" "}
                since {format(parseLocalDate(balanceTrend[0].date), settings.dateFormat)}
              </p>
            ) : (
              <span />
            )}
            <Link to="/savings" className={panelLink}>
              Monthly Savings →
            </Link>
          </div>
        </article>

        <div className="stagger col-span-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
          <StatCard
            title="Total Members"
            color="sky"
            value={isLoading ? "—" : totalMembers.toString()}
            icon={Users}
            note={isLoading ? undefined : leftCount > 0 ? `Active members · ${leftCount} left MSO` : "Active members"}
          />
          <StatCard
            title="Loans Outstanding"
            color="teal"
            value={isLoading ? "—" : activeLoans.toLocaleString()}
            icon={Banknote}
            note={
              isLoading
                ? undefined
                : `Across ${activeLoanRows.length} active loan${activeLoanRows.length === 1 ? "" : "s"}`
            }
          />
          <StatCard
            title="Reserve Fund"
            value={isLoading ? "—" : reserveFund.toLocaleString()}
            icon={PiggyBank}
            color="gold"
            note={`${settings.reservePercent}% AGM profit share each year + donations + registration & documentation fees + leaving charges`}
          />
          <StatCard
            title="Overdue Loans"
            tone="danger"
            value={
              isLoading
                ? "—"
                : `${loanStats.overdueCount} loan${loanStats.overdueCount === 1 ? "" : "s"} · ${loanStats.overdueAmount.toLocaleString()}`
            }
            icon={AlertTriangle}
            note={penaltyRate > 0 ? `Includes late penalties, ${penaltyRate.toLocaleString()} per full month late` : undefined}
          />
        </div>
      </section>

      {/* The active loan book beside the meeting calendar */}
      <section className="grid grid-cols-12 items-start gap-4">
        <Card tone="teal" className="ledger-sheet col-span-12 flex flex-col overflow-hidden lg:col-span-8">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <CardTitle className="flex items-baseline gap-2">
                Active Loans
                {!loansLoading && activeLoanRows.length > 0 && (
                  <span className="figure text-body-sm text-muted-foreground"><CountUp value={activeLoanRows.length} /></span>
                )}
              </CardTitle>
              <CardDescription>Overdue loans listed first</CardDescription>
            </div>
            <Link to="/loans" className={panelLink}>
              View all →
            </Link>
          </div>
          {loansLoading ? (
            <p className="px-4 py-6 text-body-md text-muted-foreground">Loading loans…</p>
          ) : activeLoanRows.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">Member</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead>Due by</TableHead>
                  <TableHead className="num px-4">Outstanding</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activeLoanRows.slice(0, LOAN_ROWS).map((loan) => (
                  <TableRow key={loan.id} className={cn(loan.overdue && "bg-destructive-soft/20")}>
                    <TableCell className="px-4">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-label-lg text-foreground">
                          {loan.member_name || "Unknown member"}
                          <NamesakeNote note={namesakes.get(loan.member_id)} />
                        </span>
                        {loan.overdue && <Badge variant="destructive">Overdue</Badge>}
                      </div>
                      {/* Lent + interest + bank charge; it wraps between the parts, never inside one. */}
                      <p className="figure flex flex-wrap gap-x-1.5 text-body-sm text-muted-foreground">
                        <span className="whitespace-nowrap">{amount(loan.amount)}</span>
                        {loan.interest > 0.005 && (
                          <span className="whitespace-nowrap">+ {amount(loan.interest)} interest</span>
                        )}
                        {loan.bankCharge > 0.005 && (
                          <span
                            className="whitespace-nowrap"
                            title="The bank's charge on the cheque withdrawal, repaid with the loan"
                          >
                            + {amount(loan.bankCharge)} bank charge
                          </span>
                        )}
                      </p>
                    </TableCell>
                    <TableCell className="figure whitespace-nowrap text-muted-foreground">
                      {format(localDate(loan.loan_date), settings.dateFormat)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "figure whitespace-nowrap",
                        loan.overdue ? "font-medium text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {format(parseLocalDate(loan.due), settings.dateFormat)}
                    </TableCell>
                    <TableCell className="num px-4">
                      <p
                        className={cn(
                          "figure whitespace-nowrap text-label-lg",
                          loan.overdue ? "text-destructive" : "text-foreground",
                        )}
                      >
                        {amount(loan.remaining_amount)}
                      </p>
                      {Number(loan.penalty_total) > 0 && (
                        <p className="figure whitespace-nowrap text-body-sm text-muted-foreground">
                          incl. {amount(loan.penalty_total)} penalty
                        </p>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} className="px-4 text-label-lg">
                    Total outstanding
                    <span className="figure ml-1.5 text-body-sm font-normal text-muted-foreground">
                      {activeLoanRows.length} loan{activeLoanRows.length === 1 ? "" : "s"}
                    </span>
                  </TableCell>
                  <TableCell className="num figure px-4 text-label-lg text-foreground">{amount(activeLoans)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          ) : (
            <div className="px-4 py-5">
              <p className="text-label-lg text-foreground">No active loans</p>
              <p className="mt-0.5 text-body-sm text-muted-foreground">
                <Link to="/loans" className={textLink}>
                  Issue a loan from the Loans page
                </Link>
              </p>
            </div>
          )}
          {activeLoanRows.length > LOAN_ROWS && (
            <p className="border-t border-border px-4 py-2.5 text-body-sm text-muted-foreground">
              <span className="figure">{activeLoanRows.length - LOAN_ROWS}</span> more on the{" "}
              <Link to="/loans" className={textLink}>
                Loans page
              </Link>
            </p>
          )}
        </Card>

        <div className="col-span-12 grid items-start gap-4 md:grid-cols-2 lg:col-span-4 lg:grid-cols-1">
          {/* The next meeting, with its circular for the WhatsApp group. */}
          <Card tone="violet" className="ledger-sheet flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-headline-md text-foreground">Upcoming Meeting</h2>
              {!meetingsLoading && nextMeeting && (
                <Badge variant="warning" className="figure">{whenLabel(nextMeeting.date)}</Badge>
              )}
            </div>
            {/* Scheduled meetings whose day has passed with nothing recorded. */}
            {unrecordedMeetings.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 rounded-sm border border-warning/40 bg-warning-soft px-3 py-2 text-warning-soft-foreground">
                <p className="min-w-0 text-body-sm">
                  <span className="figure font-semibold">{format(localDate(m.meeting_date), "EEE")} {format(localDate(m.meeting_date), settings.dateFormat)}</span>
                  {" "}not recorded yet
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 text-label-sm"
                  aria-label={`Record the meeting of ${format(localDate(m.meeting_date), settings.dateFormat)}`}
                  onClick={() => navigate("/meetings", { state: { open: "add-meeting", date: m.meeting_date.slice(0, 10) } })}
                >
                  Record
                </Button>
              </div>
            ))}
            {meetingsLoading ? (
              <p className="text-body-md text-muted-foreground">Loading meetings…</p>
            ) : nextMeeting ? (
              (() => {
                const d = localDate(nextMeeting.date);
                return (
                  <div className="flex flex-col gap-1.5">
                    <p className="flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 shrink-0 text-tone" aria-hidden />
                      <span className="figure text-label-lg text-foreground">
                        {format(d, "EEEE")}, {format(d, settings.dateFormat)}
                        {nextMeeting.time && <> · {formatTime(nextMeeting.time, settings.timeFormat)}</>}
                      </span>
                    </p>
                    <p className="flex min-w-0 items-center gap-2 text-muted-foreground" title={nextMeeting.venue || undefined}>
                      <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                      <span className="sr-only">Venue: </span>
                      <span className="truncate">{nextMeeting.venue || "TBD"}</span>
                    </p>
                  </div>
                );
              })()
            ) : (
              <div>
                <p className="text-label-lg text-foreground">No upcoming meeting</p>
                <p className="mt-0.5 text-body-sm text-muted-foreground">
                  <Link to="/meetings" className={textLink}>
                    Schedule one from the Meetings page
                  </Link>
                </p>
              </div>
            )}
            {!meetingsLoading && (
              <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2">
                {nextMeeting ? (
                  <button type="button" className={panelLink} onClick={() => setCircularOpen(true)}>
                    Share circular on WhatsApp
                  </button>
                ) : (
                  <span />
                )}
                <Link to="/meetings" className={cn(panelLink, "text-muted-foreground")}>
                  Meetings →
                </Link>
              </div>
            )}
          </Card>

          {/* What happened at the last meeting: attendance, and what was collected. */}
          {!meetingsLoading &&
            lastMeeting &&
            (() => {
              const d = localDate(lastMeeting.meeting_date);
              // The record's venue also covers a meeting saved before venues were kept (the
              // venue it was scheduled with); until the record loads, the meeting's own.
              const venue = (last?.venue ?? lastMeeting.venue)?.trim();
              return (
                <Card tone="indigo" className="ledger-sheet flex flex-col gap-3 p-4">
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="font-headline text-headline-md text-foreground">Last Meeting</h2>
                      <p className="figure whitespace-nowrap text-body-sm text-muted-foreground">
                        {format(d, "EEE")} {format(d, settings.dateFormat)}
                      </p>
                    </div>
                    {venue && (
                      <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-body-sm text-muted-foreground" title={venue}>
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span className="sr-only">Venue: </span>
                        <span className="truncate">{venue}</span>
                      </p>
                    )}
                  </div>

                  {!lastLoaded ? (
                    <p className="text-body-sm text-muted-foreground">Loading the meeting record…</p>
                  ) : !last ? (
                    <p className="text-body-sm text-muted-foreground">
                      Couldn't load this meeting's record. It's on the{" "}
                      <Link to="/meetings" className={textLink}>
                        Meetings page
                      </Link>
                      .
                    </p>
                  ) : (
                    <>
                      {last.attendance.length > 0 ? (
                        <dl className="grid grid-cols-2 gap-2 text-body-sm">
                          <AttendanceTile label="Present" count={last.presentCount} className="bg-success-soft/60 text-success-soft-foreground" />
                          <AttendanceTile label="Absent" count={last.absent.length} className="bg-destructive-soft/60 text-destructive-soft-foreground" />
                          <AttendanceTile label="On leave" count={last.onLeave.length} className="bg-warning-soft/60 text-warning-soft-foreground" />
                          <AttendanceTile label="Out of station" count={last.outOfStation.length} className="tone-sky bg-tone-wash/70 text-tone-ink" />
                        </dl>
                      ) : (
                        <p className="text-body-sm text-muted-foreground">No attendance recorded.</p>
                      )}

                      <dl className="flex flex-col gap-1 border-t border-border/60 pt-2 text-body-sm">
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-muted-foreground">Savings collected</dt>
                          <dd className="figure whitespace-nowrap font-semibold text-success">
                            <CountUp value={amount(last.totals.savings)} />
                          </dd>
                        </div>
                        {/* Loan repayments since the previous meeting, as on the Meetings page. */}
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-muted-foreground">Loans collected</dt>
                          <dd className="figure whitespace-nowrap font-semibold text-success">
                            <CountUp value={amount(last.totals.collected)} />
                          </dd>
                        </div>
                        <div className="mt-0.5 flex items-baseline justify-between gap-3 border-t border-border/60 pt-1.5">
                          <dt className="text-label-lg text-foreground">
                            Total <span className="whitespace-nowrap">(savings + loans)</span>
                          </dt>
                          <dd className="figure whitespace-nowrap text-label-lg text-foreground">
                            <CountUp value={amount(last.totals.totalCollected)} />
                          </dd>
                        </div>
                      </dl>
                    </>
                  )}
                </Card>
              );
            })()}
        </div>
      </section>

      {/* Trend charts */}
      <section className="grid grid-cols-12 gap-4">
        <Card tone="emerald" className="ledger-sheet col-span-12 flex flex-col gap-3 p-4 lg:col-span-6">
          <div>
            <h2 className="font-headline text-headline-md text-foreground">Monthly Contributions</h2>
            <p className="text-body-sm text-muted-foreground">Contributions collected each month</p>
          </div>
          {savingsData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={savingsData} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--ledger-rule))" />
                <XAxis
                  dataKey="month"
                  tick={monthTick}
                  tickLine={false}
                  axisLine={{ stroke: "hsl(var(--border))" }}
                  interval="preserveStartEnd"
                  minTickGap={18}
                />
                <YAxis
                  ticks={savingsTicks}
                  domain={[0, savingsTicks[savingsTicks.length - 1] || 1]}
                  tickFormatter={(v: number) => compact.format(v)}
                  tick={axisTick}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                <Tooltip cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.6 }} content={<ChartTooltip />} />
                <Bar dataKey="savings" fill="hsl(var(--tone-emerald))" name="Contributions" radius={[3, 3, 0, 0]} maxBarSize={28} {...chartMotion(motion, 700, 300)}>
                  {/* The latest month in full emerald; the months before it a shade lighter. */}
                  {savingsData.map((d, i) => (
                    <Cell key={d.key} fillOpacity={i === savingsData.length - 1 ? 1 : 0.85} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="py-8 text-center">
              <p className="text-body-md text-muted-foreground">No data available yet</p>
              <p className="mt-1 text-body-sm text-muted-foreground">
                <Link to="/meetings" className={textLink}>
                  Record a meeting to see this chart populate
                </Link>
              </p>
            </div>
          )}
        </Card>

        <Card tone="cyan" className="ledger-sheet col-span-12 flex flex-col gap-3 p-4 lg:col-span-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-headline text-headline-md text-foreground">Monthly Loans</h2>
              <p className="text-body-sm text-muted-foreground">Loans issued and repayments received each month</p>
            </div>
            {loansData.length > 0 && (
              <ul className="flex shrink-0 flex-wrap justify-end gap-x-3 gap-y-1 pt-1 text-body-sm text-foreground" aria-label="Chart legend">
                <li className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[hsl(var(--chart-issued))]" aria-hidden /> Issued
                </li>
                <li className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[hsl(var(--chart-recovered))]" aria-hidden /> Recovered
                </li>
              </ul>
            )}
          </div>
          {loansData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={loansData} barGap={2} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--ledger-rule))" />
                <XAxis
                  dataKey="month"
                  tick={monthTick}
                  tickLine={false}
                  axisLine={{ stroke: "hsl(var(--border))" }}
                  interval="preserveStartEnd"
                  minTickGap={18}
                />
                <YAxis
                  ticks={loansTicks}
                  domain={[0, loansTicks[loansTicks.length - 1] || 1]}
                  tickFormatter={(v: number) => compact.format(v)}
                  tick={axisTick}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                <Tooltip cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.6 }} content={<ChartTooltip />} />
                <Bar dataKey="issued" fill="hsl(var(--chart-issued))" name="Loans issued" radius={[3, 3, 0, 0]} maxBarSize={20} {...chartMotion(motion, 700, 300)} />
                <Bar dataKey="recovered" fill="hsl(var(--chart-recovered))" name="Recovered" radius={[3, 3, 0, 0]} maxBarSize={20} {...chartMotion(motion, 700, 380)} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="py-8 text-center">
              <p className="text-body-md text-muted-foreground">No data available yet</p>
              <p className="mt-1 text-body-sm text-muted-foreground">
                <Link to="/loans" className={textLink}>
                  Issue or record a loan to see this chart populate
                </Link>
              </p>
            </div>
          )}
        </Card>
      </section>

      <CircularShareDialog open={circularOpen} onOpenChange={setCircularOpen} template={settings.circularTemplate} />
    </div>
  );
}

/** One tinted attendance tile of the last meeting: the mark and how many members had it. */
function AttendanceTile({ label, count, className }: { label: string; count: number; className: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-2 rounded-sm px-2.5 py-1.5", className)}>
      <dt>{label}</dt>
      <dd className="figure text-label-sm"><CountUp value={count} /></dd>
    </div>
  );
}

/** One balance bar, coloured by its rise or fall from the month before and marked with ▲ / ▼. */
function BalanceBarShape({ x, y, width, height, payload }: RectangleProps & { payload?: BalanceBarPoint }) {
  if (x == null || y == null || width == null || height == null) return null;
  const direction = payload?.direction ?? "flat";
  const fill = balanceBarFill(direction);
  return (
    <g>
      <rect x={x} y={y} width={width} height={Math.max(0, height)} rx={2} ry={2} fill={fill} />
      {direction !== "flat" && height > 0 && (
        <text
          x={x + width / 2}
          y={y - 5}
          textAnchor="middle"
          fontSize={9}
          fontWeight={700}
          fill={fill}
          aria-hidden
        >
          {direction === "up" ? "▲" : "▼"}
        </text>
      )}
    </g>
  );
}

/** Hover card for the bank balance bars: the balance, the day it is for, and the month's change. */
function BalanceTooltip({ active, payload, dateFormat }: TooltipProps<number, string> & { dateFormat: string }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as BalanceBarPoint;
  const d = parseLocalDate(point.date);
  const when =
    point.date === format(new Date(), "yyyy-MM-dd")
      ? `Today, ${format(d, dateFormat)}`
      : isLastDayOfMonth(d)
        ? `End of ${format(d, "MMMM yyyy")}`
        : format(d, dateFormat);
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-body-sm shadow-md">
      <p className="figure font-semibold text-foreground">{point.cash.toLocaleString()}</p>
      <p className="text-muted-foreground">{when}</p>
      {point.change !== null && (
        <p
          className={cn(
            "figure mt-0.5 flex items-center gap-1 font-semibold",
            point.change > 0 ? "text-success" : point.change < 0 ? "text-destructive" : "text-muted-foreground",
          )}
        >
          <span aria-hidden>{point.direction === "up" ? "▲" : point.direction === "down" ? "▼" : "—"}</span>
          {point.change === 0
            ? "No change"
            : `${Math.abs(point.change).toLocaleString()} ${point.direction === "up" ? "rise" : "decrease"} from ${point.previousDate ? format(parseLocalDate(point.previousDate), dateFormat) : "the month before"}`}
        </p>
      )}
    </div>
  );
}

/** Chart hover card in the statement style: month, then each series with its figure. */
function ChartTooltip({ active, payload, label }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-body-sm shadow-md">
      <p className="font-semibold text-foreground">
        {payload[0]?.payload?.key ? format(new Date(payload[0].payload.key + "-01"), "MMMM yyyy") : label}
      </p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="mt-1 flex items-center gap-2 text-muted-foreground">
          <span className="h-2 w-2 rounded-[1px]" style={{ background: p.color }} aria-hidden />
          {p.name}
          <span className="figure ml-auto pl-4 font-semibold text-foreground">
            {Number(p.value).toLocaleString()}
          </span>
        </p>
      ))}
    </div>
  );
}
