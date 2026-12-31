import { useEffect, useMemo, useState } from "react";
import { endOfMonth, format, subMonths } from "date-fns";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useBooksConfig } from "@/lib/books";
import { buildBooks, type Balances } from "@/utils/accounting";
import { onMeetingSaved } from "@/lib/events";

/**
 * Total savings: the money in the organisation's bank account today. Meeting collections are banked
 * straight away, so it is every amount received (the balance brought forward at the cut-over,
 * contributions, loan repayments, donations, registration and documentation fees, bank profit) less every amount paid out (loans issued,
 * reserve fund expenses). It is the books' cash balance — the same figure as "Cash and cash
 * equivalents" in the Financial Statements.
 */
export interface BalancePoint {
  /** yyyy-MM-dd: a month end, the day the records begin, or today (the last point). */
  date: string;
  cash: number;
}

/**
 * With `trendMonths`, also the balance at the end of each of that many months before this one, and
 * today (the Dashboard's line under the figure). `funds` is all of today's balances from the same
 * books, for the Savings page's Total MSO Funds.
 */
export function useTotalSavings(trendMonths = 0): { totalSavings: number; funds: Balances; trend: BalancePoint[]; isLoading: boolean } {
  const { members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit, refreshData } = useOrganization();
  const { config, loading: configLoading } = useBooksConfig();
  const cutover = config.cutoverDate;
  const [isLoading, setIsLoading] = useState(true);

  // The organisation data loads once; refresh it so payments recorded on other pages are in.
  useEffect(() => {
    let active = true;
    refreshData()
      .catch(() => {})
      .finally(() => { if (active) setIsLoading(false); });
    const off = onMeetingSaved(() => { refreshData().catch(() => {}); });
    return () => { active = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { totalSavings, funds, trend } = useMemo(() => {
    const books = buildBooks({ members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit });
    const now = new Date();
    const today = format(now, "yyyy-MM-dd");
    const funds = books.balancesAt(today);
    const totalSavings = funds.cash;
    if (trendMonths <= 0 || books.entries.length === 0) return { totalSavings, funds, trend: [] as BalancePoint[] };
    // The month ends before this month, oldest first; none before the records begin (the cut-over),
    // where the balance would read 0. If they begin inside the span, that day starts the line.
    // Loans brought in from the registers are dated before the cut-over but the savings that paid for
    // them on it, so nothing before the cut-over is a balance.
    const earliest = books.entries.reduce((d, e) => (e.date < d ? e.date : d), books.entries[0].date);
    const first = cutover && earliest < cutover ? cutover : earliest;
    const monthEnds = Array.from({ length: trendMonths }, (_, i) => format(endOfMonth(subMonths(now, trendMonths - i)), "yyyy-MM-dd"));
    const dates = monthEnds.filter((d) => d >= first && d < today);
    if (dates.length < monthEnds.length && first < today && dates[0] !== first) dates.unshift(first);
    const trend = [...dates, today].map((date) => ({ date, cash: date === today ? totalSavings : books.balancesAt(date).cash }));
    return { totalSavings, funds, trend };
  }, [members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit, trendMonths, cutover]);
  return { totalSavings, funds, trend, isLoading: isLoading || configLoading };
}
