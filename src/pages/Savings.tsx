import { Card, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Landmark, PiggyBank, HandCoins } from "lucide-react";
import { TablePager, usePaged } from "@/components/TablePager";
import { useMemo, useEffect, useState } from "react";
import StatCard from "@/components/StatCard";
import TotalFundsCard from "@/components/TotalFundsCard";
import AmountsNote from "@/components/AmountsNote";
import { chartMotion, useMotionAllowed } from "@/lib/motion";
import ViewReportButton from "@/components/ViewReportButton";
import { thisYearToDate } from "@/utils/accounting";
import { format } from "date-fns";
import {
  BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, type TooltipProps,
} from "recharts";
import { useSettings } from "@/contexts/SettingsContext";
import { useMembers } from "@/hooks/useMembers";
import NamesakeNote from "@/components/NamesakeNote";
import { namesakesOf } from "@/lib/namesakes";
import { useContributions } from "@/hooks/useContributions";
import { useMeetings } from "@/hooks/useMeetings";
import { useAttendance } from "@/hooks/useAttendance";
import AwayTag from "@/components/AwayTag";
import { awayMarks } from "@/lib/awayMarks";
import { useLoans } from "@/hooks/useLoans";
import { onMeetingSaved } from "@/lib/events";
import { useTotalSavings } from "@/hooks/useTotalSavings";
import { useLocation } from "react-router-dom";
import { useSettledYear } from "@/lib/openYears";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const axisTick = { fontSize: 11, fontFamily: "Encode Sans", fill: "hsl(var(--muted-foreground))" };
// Month names under the bars are small labels (label-sm), as in the ledger's column heads.
const monthTick = { ...axisTick, fontWeight: 600 };

export default function Savings() {
  const { members, isLoading: membersLoading } = useMembers();
  const namesakes = useMemo(() => namesakesOf(members), [members]);
  const { contributions, isLoading: contributionsLoading, fetchContributions } = useContributions();
  const { meetings, isLoading: meetingsLoading, fetchMeetings } = useMeetings();
  const { installments, isLoading: loansLoading } = useLoans();
  const { attendance, fetchAttendance } = useAttendance();
  const { settings } = useSettings();
  // The chart's bars grow in when the page opens (lib/motion.ts).
  const motion = useMotionAllowed();
  const location = useLocation();
  const isLoading = membersLoading || contributionsLoading || meetingsLoading || loansLoading;

  // Refetch every time user navigates to this page (works in Electron's single window)
  useEffect(() => {
    fetchMeetings();
    fetchContributions();
    fetchAttendance();
  }, [location.pathname]);

  // Also refetch immediately when a meeting is saved from the Meetings page
  useEffect(() => {
    return onMeetingSaved(() => {
      fetchMeetings();
      fetchContributions();
      fetchAttendance();
    });
  }, []);

  // Total savings: the money in the bank account (see hooks/useTotalSavings.ts).
  const { totalSavings, funds, isLoading: savingsLoading } = useTotalSavings();

  // Always the most recent meeting by date — every "latest meeting" figure below tracks it.
  const latestMeeting = useMemo(() => {
    if (!meetings.length) return null;
    return [...meetings].sort((a, b) => new Date(b.meeting_date).getTime() - new Date(a.meeting_date).getTime())[0];
  }, [meetings]);

  const latestMeetingContributions = useMemo(() => {
    if (!latestMeeting) return [];
    return contributions.filter(c => c.meeting_id === latestMeeting.id);
  }, [latestMeeting, contributions]);

  const latestMeetingTotal = useMemo(() =>
    latestMeetingContributions.reduce((s, c) => s + c.amount, 0),
    [latestMeetingContributions]
  );

  const contributionsPaged = usePaged(latestMeetingContributions, latestMeeting?.id ?? null);

  // Who wasn't present at the latest meeting, so a payment from a member on leave or out of station is tagged.
  const latestMarks = useMemo(
    () =>
      awayMarks(
        attendance
          .filter((a) => a.meeting_id === latestMeeting?.id)
          .map((a) => ({ memberId: a.member_id, present: a.present, onLeave: a.on_leave, outOfStation: a.out_of_station })),
      ),
    [attendance, latestMeeting],
  );

  // Loan installments have no meeting_id, only a payment date — members pay both their
  // contribution and any loan installment on meeting day, so same-date installments are
  // what was collected "at" the latest meeting.
  const latestMeetingLoanCollected = useMemo(() => {
    if (!latestMeeting) return 0;
    return installments
      .filter((i) => i.payment_date === latestMeeting.meeting_date)
      .reduce((s, i) => s + i.amount, 0);
  }, [installments, latestMeeting]);

  const isLatestMeetingToday = useMemo(() => {
    if (!latestMeeting) return false;
    return latestMeeting.meeting_date === format(new Date(), "yyyy-MM-dd");
  }, [latestMeeting]);

  // The chart shows the open years (not yet shared out at an AGM); every year on request.
  const { settledYear } = useSettledYear();
  const [allYears, setAllYears] = useState(false);
  const hasClosedMonths = settledYear !== null && contributions.some((c) => !c.is_opening && Number(c.contribution_date.slice(0, 4)) <= settledYear);
  const showAll = allYears || !hasClosedMonths;

  const monthlyTrend = useMemo(() => {
    const map: Record<string, number> = {};
    // Balances brought forward from the paper registers are not a month's contributions.
    contributions.filter((c) => !c.is_opening && (showAll || settledYear === null || Number(c.contribution_date.slice(0, 4)) > settledYear)).forEach((c) => {
      const key = format(new Date(c.contribution_date), "yyyy-MM");
      map[key] = (map[key] || 0) + c.amount;
    });
    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, total]) => ({ key, month: format(new Date(key + "-01"), "MMM yy"), total }));
  }, [contributions, showAll, settledYear]);

  const latestDate = latestMeeting ? format(new Date(latestMeeting.meeting_date), settings.dateFormat) : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Page head */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div>
          <h1 className="font-headline text-headline-lg text-foreground">Savings</h1>
          <p className="text-body-md text-muted-foreground">
            Total savings' running total and the latest meeting's collection · <AmountsNote />
          </p>
        </div>
        <ViewReportButton
          request={{ kind: "contribution-register", period: thisYearToDate() }}
          label="Contribution Register"
          size="default"
        />
      </div>

      {/* Summary slips */}
      <section className="stagger grid gap-4 md:grid-cols-3" aria-label="Balances">
        <StatCard
          title="Total Savings"
          color="navy"
          value={
            isLoading || savingsLoading
              ? "—"
              : totalSavings.toLocaleString()
          }
          note="(In the bank account)"
          icon={Landmark}
        />
        <StatCard
          title={
            isLatestMeetingToday
              ? "Today's Meeting Total"
              : "Latest Meeting Total"
          }
          value={
            isLoading
              ? "—"
              : latestMeetingTotal.toLocaleString()
          }
          icon={PiggyBank}
          color="emerald"
          valueTone="success"
          note={latestDate ? `Savings collected on ${latestDate}` : "No meeting yet"}
        />
        <StatCard
          title="Loans Collected"
          value={
            isLoading
              ? "—"
              : latestMeetingLoanCollected.toLocaleString()
          }
          icon={HandCoins}
          color="teal"
          valueTone="success"
          note={latestDate ? `Loans collected on ${latestDate}` : "No meeting yet"}
        />
      </section>

      <TotalFundsCard funds={funds} loading={isLoading || savingsLoading} />

      {/* The latest meeting's contributions beside the monthly trend. Both panels take the row's
          height; the chart fills its panel. */}
      <section className="grid grid-cols-12 gap-4">
        <Card tone="sky" className="ledger-sheet col-span-12 flex flex-col overflow-hidden lg:col-span-6">
          <div className="border-b border-border px-4 py-3">
            <CardTitle>
              Members Contributions
              {latestDate && <span className="figure"> ({latestDate})</span>}
            </CardTitle>
            <p className="text-body-sm text-muted-foreground">Each member's contribution at the latest meeting</p>
          </div>
          <div className="flex-1">
            {!latestMeeting ? (
              <p className="px-4 py-6 text-center text-body-sm text-muted-foreground">
                No meeting recorded yet
              </p>
            ) : latestMeetingContributions.length === 0 ? (
              <p className="px-4 py-6 text-center text-body-sm text-muted-foreground">
                No contributions recorded for this meeting
              </p>
            ) : (
              <div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-4">Member</TableHead>
                      <TableHead className="num px-4">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {contributionsPaged.rows.map((c) => {
                      const member = members.find((m) => m.id === c.member_id);
                      return (
                        <TableRow key={c.id}>
                          <TableCell className="max-w-0 truncate px-4 py-1.5 text-label-lg text-foreground">
                            {member?.name || "Unknown"}
                            <NamesakeNote note={namesakes.get(c.member_id)} />
                            {latestMarks.has(c.member_id) && <AwayTag mark={latestMarks.get(c.member_id)!} />}
                          </TableCell>
                          <TableCell className="num figure w-32 px-4 py-1.5 font-semibold text-success">
                            {c.amount.toLocaleString()}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell className="px-4 text-label-lg">Total savings collected</TableCell>
                      <TableCell className="num figure px-4 text-label-lg text-success">{latestMeetingTotal.toLocaleString()}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
                <TablePager paged={contributionsPaged} noun="contributions" />
              </div>
            )}
          </div>
        </Card>

        {/* Monthly trend */}
        <Card tone="cyan" className="ledger-sheet col-span-12 flex flex-col gap-3 p-4 lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-headline text-headline-md text-foreground">Monthly Contributions</h2>
              <p className="text-body-sm text-muted-foreground">
                {showAll || settledYear === null
                  ? "Contributions collected each month"
                  : `Contributions collected each month since 1 January ${settledYear + 1}`}
              </p>
            </div>
            {hasClosedMonths && (
              <ToggleGroup
                type="single"
                size="sm"
                value={allYears ? "all" : "open"}
                onValueChange={(v) => v && setAllYears(v === "all")}
                aria-label="Years shown"
                className="shrink-0 gap-0 overflow-hidden rounded-sm border border-border bg-card"
              >
                <ToggleGroupItem value="open" className="rounded-none px-2.5 text-label-sm">Open years</ToggleGroupItem>
                <ToggleGroupItem value="all" className="rounded-none border-l border-border px-2.5 text-label-sm">All years</ToggleGroupItem>
              </ToggleGroup>
            )}
          </div>
          {monthlyTrend.length > 0 ? (
            // Absolutely placed so the chart takes the height the row gives it without adding to it.
            <div className="relative min-h-[240px] flex-1">
              <div className="absolute inset-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyTrend} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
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
                      tickFormatter={(v: number) => compact.format(v)}
                      tick={axisTick}
                      tickLine={false}
                      axisLine={false}
                      width={44}
                    />
                    <Tooltip cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.6 }} content={<TrendTooltip />} />
                    <Bar dataKey="total" fill="hsl(var(--tone-cyan))" name="Collected" radius={[3, 3, 0, 0]} maxBarSize={28} {...chartMotion(motion, 650, 120)}>
                      {/* The latest month in full cyan; the months before it a shade lighter. */}
                      {monthlyTrend.map((d, i) => (
                        <Cell key={d.key} fillOpacity={i === monthlyTrend.length - 1 ? 1 : 0.85} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <p className="py-8 text-center text-body-md text-muted-foreground">
              No contributions recorded yet
            </p>
          )}
        </Card>
      </section>
    </div>
  );
}

/** Chart hover card in the statement style: the month, then what was collected in it. */
function TrendTooltip({ active, payload, label }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const key = payload[0]?.payload?.key as string | undefined;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-body-sm shadow-md">
      <p className="font-semibold text-foreground">{key ? format(new Date(key + "-01"), "MMMM yyyy") : label}</p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="mt-1 flex items-center gap-2 text-muted-foreground">
          <span className="h-2 w-2 rounded-[1px]" style={{ background: p.color }} aria-hidden />
          {p.name}
          <span className="figure ml-auto pl-4 font-semibold text-foreground">{Number(p.value).toLocaleString()}</span>
        </p>
      ))}
    </div>
  );
}
