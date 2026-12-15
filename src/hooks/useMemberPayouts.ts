import { useEffect, useState } from "react";
import { dbQuery } from "@/lib/db";
import { cutoverBlock } from "@/lib/books";
import { memberLoansOwedOn, syncLoanPenalties } from "@/hooks/useLoans";
import type { MemberPayout } from "@/contexts/OrganizationContext";
import type { SettlementFacts, SettlementKind, SettlementPlan } from "@/utils/settlement";

/**
 * Members leaving MSO (utils/settlement.ts has the rules): their settlement on leaving, and any
 * balance paid out after (a dividend credited at the AGM after they left).
 */

export interface DbMemberPayout {
  id: string;
  member_id: string;
  payout_date: string;
  kind: "leaving" | "balance";
  savings_before: number;
  absence_year: number | null;
  absences: number;
  absence_fine: number;
  absence_charge: number;
  membership_years: number;
  membership_rate: number;
  membership_charge: number;
  loans_owed: number;
  loan_offset: number;
  loan_paid_cash: number;
  loans_left: number;
  shortfall_choice: "paid" | "owing" | "defaulted" | null;
  bank_charge: number;
  cheque_amount: number;
  cheque_no: string | null;
  notes: string | null;
  details: unknown;
  created_at: string;
}

export const toMemberPayout = (p: DbMemberPayout): MemberPayout => ({
  id: p.id,
  date: String(p.payout_date).slice(0, 10),
  kind: p.kind,
  savingsBefore: Number(p.savings_before) || 0,
  absenceYear: p.absence_year === null || p.absence_year === undefined ? null : Number(p.absence_year),
  absences: Number(p.absences) || 0,
  absenceFine: Number(p.absence_fine) || 0,
  absenceCharge: Number(p.absence_charge) || 0,
  membershipYears: Number(p.membership_years) || 0,
  membershipRate: Number(p.membership_rate) || 0,
  membershipCharge: Number(p.membership_charge) || 0,
  loansOwed: Number(p.loans_owed) || 0,
  loanOffset: Number(p.loan_offset) || 0,
  loanPaidCash: Number(p.loan_paid_cash) || 0,
  loansLeft: Number(p.loans_left) || 0,
  shortfallChoice: p.shortfall_choice ?? null,
  bankCharge: Number(p.bank_charge) || 0,
  chequeAmount: Number(p.cheque_amount) || 0,
  chequeNo: p.cheque_no,
  notes: p.notes,
  createdAt: p.created_at,
});

/** The member's records as they stand, for a settlement dated `date`. Late penalties are brought up to date first. */
export async function loadSettlementFacts(memberId: string, date: string, kind: SettlementKind, dateFormat: string): Promise<SettlementFacts> {
  const open = await dbQuery<{ id: string }>("SELECT id FROM public.loans WHERE member_id = $1 AND status <> 'paid'", [memberId]);
  for (const l of open) await syncLoanPenalties(l.id);

  const year = Number(date.slice(0, 4));
  const [[member], [last], absences, loans, [settled], [prev], cutoverProblem] = await Promise.all([
    dbQuery<{ name: string; join_date: string; left_on: string | null; total_budget: number }>(
      "SELECT name, join_date::text AS join_date, left_on::text AS left_on, total_budget FROM public.members WHERE id = $1",
      [memberId],
    ),
    dbQuery<{ date: string; what: string }>(
      `SELECT d::text AS date, what FROM (
         SELECT MAX(contribution_date) AS d, 'a contribution' AS what FROM public.monthly_contributions WHERE member_id = $1
         UNION ALL SELECT MAX(mt.meeting_date), 'attendance marked at a meeting' FROM public.attendance a JOIN public.meetings mt ON mt.id = a.meeting_id WHERE a.member_id = $1
         UNION ALL SELECT MAX(loan_date), 'a loan' FROM public.loans WHERE member_id = $1
         UNION ALL SELECT MAX(i.payment_date), 'a loan repayment' FROM public.loan_installments i JOIN public.loans l ON l.id = i.loan_id WHERE l.member_id = $1
         UNION ALL SELECT MAX(d.distribution_date), 'a dividend' FROM public.profit_allocations pa JOIN public.profit_distributions d ON d.id = pa.distribution_id WHERE pa.member_id = $1
         UNION ALL SELECT MAX(payout_date), 'a payout' FROM public.member_payouts WHERE member_id = $1
       ) x WHERE d IS NOT NULL ORDER BY d DESC LIMIT 1`,
      [memberId],
    ),
    kind === "leaving"
      ? dbQuery<{ meeting_date: string }>(
          `SELECT mt.meeting_date::text AS meeting_date FROM public.attendance a JOIN public.meetings mt ON mt.id = a.meeting_id
           WHERE a.member_id = $1 AND a.present = false AND NOT a.on_leave AND NOT a.out_of_station
             AND mt.meeting_date >= make_date($2, 1, 1) AND mt.meeting_date <= $3::date
           ORDER BY mt.meeting_date`,
          [memberId, year, date],
        )
      : Promise.resolve([]),
    memberLoansOwedOn(memberId, date),
    dbQuery<{ y: number | null }>("SELECT MAX(profit_year)::int AS y FROM public.profit_distributions"),
    // The year before: still to be distributed, with the member in it (they had joined by its end).
    dbQuery<{ pending: boolean }>(
      `SELECT NOT EXISTS (SELECT 1 FROM public.profit_distributions WHERE profit_year = $2)
         AND EXISTS (SELECT 1 FROM public.members WHERE id = $1 AND join_date <= make_date($2, 12, 31)) AS pending`,
      [memberId, year - 1],
    ),
    cutoverBlock(date, dateFormat),
  ]);
  if (!member) throw new Error("Member not found");

  return {
    kind,
    memberId,
    name: member.name,
    joinDate: String(member.join_date).slice(0, 10),
    leftOn: member.left_on ? String(member.left_on).slice(0, 10) : null,
    date,
    savings: Math.round(Number(member.total_budget || 0) * 100) / 100,
    lastRecord: last ? { date: String(last.date).slice(0, 10), what: last.what } : null,
    absenceYear: year,
    absenceDates: absences.map((a) => a.meeting_date.slice(0, 10)),
    loans,
    settledYear: settled?.y == null ? null : Number(settled.y),
    // Leaving on 31 December completes the year, so they share in it too (user, 14/12/2026).
    pendingShareYears: kind === "leaving" ? [...(prev?.pending ? [year - 1] : []), ...(date.slice(5, 10) === "12-31" ? [year] : [])] : [],
    cutoverProblem: cutoverProblem || null,
  };
}

/**
 * Saves a settlement in one statement, so it lands in full or not at all: the payout row, the loans
 * set off (and any rest the member paid in cash), the loans' balances and status, the leaving charge
 * in the reserve fund (a row that belongs to the payout and goes with it), and the member's savings
 * (and, on leaving, the day they left). Refused if the member's savings or loans changed
 * since the figures were worked out. Late penalties are then worked out again for the loans.
 */
export async function recordSettlement(plan: SettlementPlan, chequeNo: string, notes: string): Promise<string> {
  if (plan.problems.length) throw new Error(plan.problems[0]);
  const f = plan.facts;
  const details = {
    loans: plan.loans.map((l) => ({
      loan_id: l.id,
      owed: l.owed,
      offset: l.offset,
      paid_cash: l.paidCash,
      left: l.left,
      remaining_before: l.remainingNow,
      status_before: l.status,
      defaulted_on_before: l.defaultedOn,
    })),
    absence_dates: f.absenceDates,
  };
  // A loan can have two repayments: the part set off against savings and the rest paid in cash.
  const rows = plan.loans.flatMap((l) => [
    ...(l.offset > 0.005 ? [{ id: l.id, amount: l.offset, fromSavings: true }] : []),
    ...(l.paidCash > 0.005 ? [{ id: l.id, amount: l.paidCash, fromSavings: false }] : []),
  ]);
  const [res] = await dbQuery<{ id: string | null }>(
    `WITH g AS (
       SELECT m.id FROM public.members m
       WHERE m.id = $1 AND ABS(COALESCE(m.total_budget, 0) - $4) < 0.005
         AND (CASE WHEN $3 = 'leaving' THEN m.left_on IS NULL ELSE m.left_on IS NOT NULL END)
         AND NOT EXISTS (SELECT 1 FROM public.profit_distributions d WHERE d.profit_year IS NOT NULL AND $2::date <= make_date(d.profit_year, 12, 31))
         -- The loans are as they were read, and no other unpaid loan has appeared.
         AND NOT EXISTS (
           SELECT 1 FROM unnest($18::uuid[], $19::numeric[]) AS t(id, remaining)
           LEFT JOIN public.loans l ON l.id = t.id
           WHERE l.id IS NULL OR l.member_id <> $1 OR ABS(l.remaining_amount - t.remaining) >= 0.005 OR l.status = 'paid'
         )
         AND NOT EXISTS (SELECT 1 FROM public.loans l WHERE l.member_id = $1 AND l.status <> 'paid' AND NOT (l.id = ANY($18::uuid[])))
       FOR UPDATE
     ),
     p AS (
       INSERT INTO public.member_payouts
         (member_id, payout_date, kind, savings_before, absence_year, absences, absence_fine, absence_charge,
          loans_owed, loan_offset, loan_paid_cash, loans_left, shortfall_choice, bank_charge, cheque_amount, cheque_no, notes, details,
          membership_years, membership_rate, membership_charge)
       SELECT $1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NULLIF($16, ''), NULLIF($17, ''), $20::jsonb, $26::int, $27::numeric, $28::numeric FROM g
       RETURNING id
     ),
     -- The leaving charge goes to the reserve fund, named by the member.
     r AS (
       INSERT INTO public.reserve_transactions (transaction_type, amount, transaction_date, member_id, payout_id, donor_name, notes)
       SELECT 'membership_charge', $28::numeric, $2::date, $1, p.id, $29, $30 FROM p WHERE $28::numeric > 0.005
       RETURNING id
     ),
     i AS (
       INSERT INTO public.loan_installments (loan_id, amount, payment_date, payout_id, from_savings)
       SELECT t.id, t.amount, $2::date, p.id, t.from_savings
       FROM p, unnest($21::uuid[], $22::numeric[], $23::boolean[]) AS t(id, amount, from_savings)
       RETURNING id
     ),
     l AS (
       UPDATE public.loans SET
         remaining_amount = loans.remaining_amount - t.paid,
         status = CASE WHEN loans.remaining_amount - t.paid <= 0.005 THEN 'paid'
                       WHEN $13 = 'defaulted' AND t.left_owing > 0.005 THEN 'defaulted'
                       ELSE loans.status END,
         defaulted_on = CASE WHEN $13 = 'defaulted' AND t.left_owing > 0.005 AND loans.status = 'active' THEN $2::date ELSE loans.defaulted_on END
       FROM p, unnest($18::uuid[], $24::numeric[], $25::numeric[]) AS t(id, paid, left_owing)
       WHERE loans.id = t.id AND (t.paid > 0.005 OR ($13 = 'defaulted' AND t.left_owing > 0.005))
       RETURNING loans.id
     ),
     m AS (
       UPDATE public.members SET
         total_budget = COALESCE(members.total_budget, 0) - ($8 + $28::numeric + $10 + $14 + $15),
         left_on = CASE WHEN $3 = 'leaving' THEN $2::date ELSE members.left_on END
       FROM p WHERE members.id = $1
       RETURNING members.id
     )
     SELECT (SELECT id FROM p) AS id, (SELECT COUNT(*) FROM i)::int AS repayments, (SELECT COUNT(*) FROM l)::int AS loans, (SELECT COUNT(*) FROM m)::int AS members, (SELECT COUNT(*) FROM r)::int AS charges`,
    [
      f.memberId, f.date, plan.kind, f.savings, plan.kind === "leaving" ? f.absenceYear : null, plan.absences, plan.absenceFine, plan.absenceCharge,
      plan.loansOwed, plan.loanOffset, plan.loanPaidCash, plan.loansLeft, plan.shortfallChoice, plan.bankCharge, plan.chequeAmount,
      chequeNo.trim(), notes.trim(),
      plan.loans.map((l) => l.id), plan.loans.map((l) => l.remainingNow),
      JSON.stringify(details),
      rows.map((r) => r.id), rows.map((r) => r.amount), rows.map((r) => r.fromSavings),
      plan.loans.map((l) => l.offset + l.paidCash), plan.loans.map((l) => l.left),
      plan.membershipYears, plan.membershipRate, plan.membershipCharge,
      f.name, `${plan.membershipYears} year${plan.membershipYears === 1 ? "" : "s"} in MSO x ${plan.membershipRate.toLocaleString("en-US")}`,
    ],
  );
  if (!res?.id) throw new Error("The member's savings or loans changed while the settlement was open, so nothing was saved. Open it again to see the figures as they are now.");
  // A loan cleared on a date before today owes no late penalty charged after it; one left owing keeps being charged.
  for (const l of plan.loans) await syncLoanPenalties(l.id);
  return res.id;
}

export function useMemberPayouts() {
  const [payouts, setPayouts] = useState<DbMemberPayout[]>([]);

  const fetchPayouts = async () => {
    try {
      setPayouts(await dbQuery<DbMemberPayout>("SELECT p.*, p.payout_date::text AS payout_date FROM public.member_payouts p ORDER BY p.payout_date, p.created_at"));
    } catch (err) {
      // Without them every leaver's savings would look unsettled, so say so rather than fail quietly.
      console.error("Could not load members' payouts:", err);
      setPayouts([]);
    }
  };

  useEffect(() => { fetchPayouts(); }, []);

  return { payouts, fetchPayouts };
}
