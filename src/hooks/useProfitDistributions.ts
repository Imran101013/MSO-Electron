import { useState, useEffect } from "react";
import { format } from "date-fns";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/contexts/SettingsContext";
import { cutoverBlock } from "@/lib/books";
import type { YearEndPlan } from "@/utils/yearEndProfit";

export interface DbProfitDistribution {
  id: string;
  distribution_date: string;
  /** The year's total profit: bank profit + loan interest + late penalties collected + absence charges. */
  total_profit: number;
  /** The reserve fund's share of the total. */
  reserve_allocation: number;
  /** Set on year-end distributions; null on earlier bank-profit-only ones. */
  profit_year?: number | null;
  bank_profit?: number | null;
  loan_interest?: number;
  loan_penalties?: number;
  absence_penalties?: number;
  absence_fine?: number | null;
  /** Absence charges taken during the year from members who left MSO (part of total_profit). */
  leaver_charges?: number;
  /** The bank's SMS alert and cheque-book charges for the year (hooks/useAccountCharges.ts), taken
   * off total_profit before the split. */
  bank_charges?: number;
  /** The bank profit came from the year's recorded bank profit entries (hooks/useBankProfits.ts). */
  bank_profit_recorded?: boolean;
  created_at: string;
}

export interface DbProfitAllocation {
  id: string;
  distribution_id: string;
  member_id: string;
  /** What the member's savings changed by: gross_amount less absence_penalty (negative when the
   * charges were more than the dividend). */
  amount: number;
  ratio: number;
  /** The dividend: the member's share of the members' part (null on early bank-profit-only rows, where it is amount). */
  gross_amount?: number | null;
  absences?: number;
  /** Absence charges, taken from the member's savings at the AGM (until 07/12/2026: from the dividend,
   * never more than it). */
  absence_penalty?: number;
  savings_basis?: number | null;
  created_at: string;
}

export function useProfitDistributions() {
  const [distributions, setDistributions] = useState<DbProfitDistribution[]>([]);
  const [allocations, setAllocations] = useState<DbProfitAllocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const { settings } = useSettings();

  const fetchDistributions = async () => {
    setIsLoading(true);
    try {
      const [dists, allocs] = await Promise.all([
        dbQuery<DbProfitDistribution>('SELECT * FROM public.profit_distributions ORDER BY distribution_date DESC'),
        dbQuery<DbProfitAllocation>('SELECT * FROM public.profit_allocations ORDER BY created_at DESC'),
      ]);
      setDistributions(dists);
      setAllocations(allocs);
    } catch {
      toast({ title: "Error", description: "Failed to load profit distributions", variant: "destructive" });
    }
    setIsLoading(false);
  };

  /**
   * Records an annual distribution (utils/yearEndProfit.ts) in one statement, so it lands in full
   * or not at all: the distribution, one line per member, each member's savings credited with their
   * dividend less their absence charges, and the reserve fund's share.
   */
  const recordYearEnd = async (plan: YearEndPlan, distributionDate: string) => {
    try {
      const block = await cutoverBlock(distributionDate, settings.dateFormat);
      if (block) { toast({ title: "Date is before the cut-over", description: block, variant: "destructive" }); return null; }
      if (distributionDate > format(new Date(), "yyyy-MM-dd")) {
        toast({ title: "The AGM hasn't been held yet", description: "The profit is distributed on or after the day of the AGM. Pick the day it was held.", variant: "destructive" });
        return null;
      }
      if (plan.problems.length > 0) { toast({ title: "Can't distribute yet", description: plan.problems[0], variant: "destructive" }); return null; }

      const existing = await dbQuery<{ id: string }>(
        "SELECT id FROM public.profit_distributions WHERE profit_year = $1 OR (profit_year IS NULL AND EXTRACT(year FROM distribution_date::date) = $1)",
        [plan.year]
      );
      if (existing.length > 0) {
        toast({ title: "Already Distributed", description: `The profit for ${plan.year} has already been distributed.`, variant: "destructive" });
        return null;
      }
      // Years are shared out in order: each year's dividends are in the savings the next is shared on.
      const [later] = await dbQuery<{ y: number | null }>("SELECT MAX(profit_year)::int AS y FROM public.profit_distributions WHERE profit_year > $1", [plan.year]);
      if (later?.y != null) {
        toast({ title: "A later year is already distributed", description: `The ${later.y} profit has been distributed, so ${plan.year} is closed. Undo the ${later.y} distribution in the Audit Log first.`, variant: "destructive" });
        return null;
      }
      // The bank profit is the year's recorded bank profit entries (hooks/useBankProfits.ts); make
      // sure none was added or removed since the figures on screen were worked out.
      const [recorded] = await dbQuery<{ total: number }>(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM public.bank_profits WHERE profit_year = $1",
        [plan.year]
      );
      if (Math.abs(Number(recorded?.total || 0) - plan.bankProfit) > 0.005) {
        toast({ title: "Bank profit has changed", description: `The bank profit recorded for ${plan.year} is now ${settings.currency} ${Number(recorded?.total || 0).toLocaleString()}. Check the figures again before distributing.`, variant: "destructive" });
        return null;
      }
      // Likewise the year's bank charges (hooks/useAccountCharges.ts).
      const [charged] = await dbQuery<{ total: number }>(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM public.account_charges WHERE profit_year = $1",
        [plan.year]
      );
      if (Math.abs(Number(charged?.total || 0) - plan.bankCharges) > 0.005) {
        toast({ title: "Bank charges have changed", description: `The bank charges recorded for ${plan.year} are now ${settings.currency} ${Number(charged?.total || 0).toLocaleString()}. Check the figures again before distributing.`, variant: "destructive" });
        return null;
      }
      // A shortfall (bank charges more than the rest of the year's profit) is paid by the reserve fund.
      if (plan.reserve < 0) {
        const [fund] = await dbQuery<{ balance: number }>(
          "SELECT COALESCE(SUM(CASE WHEN transaction_type = 'expense' THEN -amount ELSE amount END), 0) AS balance FROM public.reserve_transactions",
        );
        if (Number(fund?.balance || 0) + plan.reserve < -0.005) {
          toast({ title: "Reserve fund too low", description: `The ${plan.year} bank charges are ${settings.currency} ${(-plan.reserve).toLocaleString()} more than its profit, and the reserve fund has only ${settings.currency} ${Number(fund?.balance || 0).toLocaleString()} to pay them.`, variant: "destructive" });
          return null;
        }
      }

      const rows = plan.rows;
      const [result] = await dbQuery<{ id: string }>(
        `WITH d AS (
           INSERT INTO public.profit_distributions
             (distribution_date, total_profit, reserve_allocation, profit_year, bank_profit, loan_interest, loan_penalties, absence_penalties, absence_fine, bank_profit_recorded, leaver_charges, bank_charges)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $19, $20) RETURNING id
         ),
         a AS (
           INSERT INTO public.profit_allocations (distribution_id, member_id, amount, ratio, gross_amount, absences, absence_penalty, savings_basis)
           SELECT d.id, t.member_id, t.amount, t.ratio, t.gross, t.absences, t.penalty, t.savings
           FROM d, unnest($10::uuid[], $11::numeric[], $12::numeric[], $13::numeric[], $14::int[], $15::numeric[], $16::numeric[])
             AS t(member_id, amount, ratio, gross, absences, penalty, savings)
           RETURNING member_id, amount
         ),
         m AS (
           UPDATE public.members SET total_budget = COALESCE(members.total_budget, 0) + a.amount
           FROM a WHERE members.id = a.member_id RETURNING members.id
         ),
         r AS (
           INSERT INTO public.reserve_transactions (transaction_type, amount, donor_name, notes, transaction_date)
           SELECT 'profit_allocation', x.amount, 'Year-end profit distribution', x.note, $1
           FROM unnest($17::numeric[], $18::text[]) AS x(amount, note) WHERE x.amount <> 0
           RETURNING id
         )
         SELECT (SELECT id FROM d) AS id, (SELECT COUNT(*) FROM a) AS allocations, (SELECT COUNT(*) FROM m) AS members, (SELECT COUNT(*) FROM r) AS reserve`,
        [
          distributionDate, plan.totalProfit, plan.reserve, plan.year, plan.bankProfit, plan.loanInterest, plan.loanPenalties, plan.absencePenalties, plan.absenceFine,
          rows.map((x) => x.memberId), rows.map((x) => x.net), rows.map((x) => x.ratio), rows.map((x) => x.dividend),
          rows.map((x) => x.absences), rows.map((x) => x.charge), rows.map((x) => x.savings),
          [plan.reserve],
          [plan.reserve < 0
            ? `The ${plan.year} bank charges beyond its profit, paid by the reserve fund`
            : `Reserve share (${plan.reservePercent}%) of the ${plan.year} profit`],
          plan.leaverCharges,
          plan.bankCharges,
        ]
      );

      toast({
        title: "Profit Distributed",
        description: plan.reserve < 0
          ? `The ${plan.year} bank charges were ${settings.currency} ${(-plan.reserve).toLocaleString()} more than its profit; the reserve fund paid the difference and there are no dividends${plan.absencePenalties > 0 ? `. ${settings.currency} ${plan.absencePenalties.toLocaleString()} of absence charges was taken from members' savings` : ""}.`
          : `${settings.currency} ${plan.totalProfit.toLocaleString()} for ${plan.year}: ${settings.currency} ${plan.dividends.toLocaleString()} in dividends to ${rows.length} member(s), ${settings.currency} ${plan.reserve.toLocaleString()} to the reserve fund${plan.absencePenalties > 0 ? `, and ${settings.currency} ${plan.absencePenalties.toLocaleString()} of absence charges taken from members' savings` : ""}.`,
      });
      await fetchDistributions();
      return result ?? null;
    } catch (err: unknown) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Failed to distribute profit", variant: "destructive" });
      return null;
    }
  };

  useEffect(() => { fetchDistributions(); }, []);

  return { distributions, allocations, isLoading, fetchDistributions, recordYearEnd };
}
