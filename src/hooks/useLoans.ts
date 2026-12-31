import { useState, useEffect } from "react";
import { format } from "date-fns";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/contexts/SettingsContext";
import { loanDueDate, penaltiesDue, type PenaltyInput } from "@/utils/loanPenalty";
import { cutoverBlock, entryDateProblem } from "@/lib/books";

export interface DbLoan {
  id: string;
  member_id: string;
  amount: number;
  /** Everything still owed: principal + profit + late penalties charged, less repayments. */
  remaining_amount: number;
  loan_date: string;
  status: string;
  term_months: number;
  interest_rate: number;
  total_payable: number;
  penalty_per_month: number;
  /** Set on loans brought in from the paper registers: the cut-over date they were open at. */
  opening_as_at?: string | null;
  /** Set when the committee marks the loan defaulted: the day it did. Penalties stop then. */
  defaulted_on?: string | null;
  /** The bank's charge on the cheque withdrawal, owed by the member with the loan (no interest on it). */
  bank_charge?: number;
  created_at: string;
  updated_at: string;
}

export interface DbLoanPenalty {
  id: string;
  loan_id: string;
  penalty_month: number;
  charge_date: string;
  amount: number;
  created_at: string;
}

export interface DbLoanInstallment {
  id: string;
  loan_id: string;
  amount: number;
  payment_date: string;
  /** The settlement of a member leaving MSO that made this repayment (hooks/useMemberPayouts.ts). */
  payout_id?: string | null;
  /** Set off against the member's savings (no money moved); otherwise paid in cash. */
  from_savings?: boolean;
  created_at: string;
}

export interface LoanWithMember extends DbLoan {
  member_name?: string;
  penalty_total: number;
  /** The documentation fee paid when the loan was issued (0 if none): in the reserve fund, not in the balance. */
  documentation_fee: number;
}

export interface LoanFormData {
  member_id: string;
  amount: number;
  loan_date: string;
  /** Flat interest (%) on the amount lent, charged once when the loan is issued; agreed for this loan. */
  interest_rate: number;
  /** Months the member has to repay it: the loan is due that long after the loan date. */
  term_months: number;
  /** The bank's charge on the cheque withdrawal (loans above the limit in Settings); the member repays it with the loan. */
  bank_charge?: number;
  /** Collected from the member when the loan is issued, into the reserve fund; not owed with the loan. */
  documentation_fee?: number;
}

export interface InstallmentFormData {
  loan_id: string;
  amount: number;
  payment_date: string;
}

// Parsed as local calendar components (not `new Date(str)`, which parses as UTC and
// can shift a day in timezones behind UTC once reformatted).
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const todayKey = () => format(new Date(), "yyyy-MM-dd");

// A loan with its charged penalties and payments, read in one statement so a concurrent
// payment or penalty sync is never half-seen.
interface PenaltySnapshot {
  id: string;
  amount: number;
  loan_date: string;
  term_months: number;
  total_payable: number;
  bank_charge: number;
  remaining_amount: number;
  penalty_per_month: number;
  opening_as_at: string | null;
  status: string;
  defaulted_on: string | null;
  penalties: { month: number; date: string; amount: number }[];
  payments: { date: string; amount: number }[];
}

const SNAPSHOT_SQL = `SELECT l.id, l.amount, l.loan_date, l.term_months, l.total_payable, l.bank_charge, l.remaining_amount, l.penalty_per_month, l.opening_as_at, l.status, l.defaulted_on,
  COALESCE((SELECT json_agg(json_build_object('month', p.penalty_month, 'date', p.charge_date, 'amount', p.amount)) FROM public.loan_penalties p WHERE p.loan_id = l.id), '[]') AS penalties,
  COALESCE((SELECT json_agg(json_build_object('date', i.payment_date, 'amount', i.amount)) FROM public.loan_installments i WHERE i.loan_id = l.id), '[]') AS payments
  FROM public.loans l`;

function penaltyInput(s: PenaltySnapshot): PenaltyInput {
  const charged = s.penalties.reduce((sum, p) => sum + Number(p.amount), 0);
  const itemised = s.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  // Owed before penalties: the total payable plus the bank charge.
  const owedBase = Number(s.total_payable) + (Number(s.bank_charge) || 0);
  const paidEver = owedBase + charged - Number(s.remaining_amount);
  return {
    loanDate: s.loan_date,
    termMonths: s.term_months,
    totalPayable: owedBase,
    penaltyPerMonth: Number(s.penalty_per_month),
    paidUndated: Math.max(0, r2(paidEver - itemised)),
    payments: s.payments,
    // Month 0 is the penalty total a loan from the paper registers came in with.
    openingAsAt: s.opening_as_at,
    openingPenalty: s.penalties.filter((p) => p.month === 0).reduce((sum, p) => sum + Number(p.amount), 0),
    defaultedOn: s.defaulted_on,
  };
}

/**
 * What a loan owes once a payment is counted, before it is taken off: the balance with late penalties
 * worked out again, since a payment dated before a penalty was charged can cancel that penalty. A
 * payment above this is more than the member owes. Null if the loan doesn't exist.
 */
export async function owedWithPayment(loanId: string, payment: { date: string; amount: number }): Promise<number | null> {
  const [snapshot] = await dbQuery<PenaltySnapshot>(`${SNAPSHOT_SQL} WHERE l.id = $1`, [loanId]);
  if (!snapshot) return null;
  const input = penaltyInput(snapshot);
  // Only the penalties the app works out can change; month 0 came from the paper registers.
  const chargedNow = snapshot.penalties.filter((p) => p.month !== 0).reduce((s, p) => s + Number(p.amount), 0);
  const chargedAfter = penaltiesDue({ ...input, payments: [...input.payments, payment] }, todayKey()).reduce((s, c) => s + c.amount, 0);
  return r2(Number(snapshot.remaining_amount) - chargedNow + chargedAfter);
}

/** One of a member's unpaid loans, with what it owed on a given day. */
export interface LoanOwedOn {
  id: string;
  date: string;
  amount: number;
  status: string;
  defaultedOn: string | null;
  /** remaining_amount as stored now (late penalties up to today included). */
  remainingNow: number;
  /** Owed on the day: the total payable, bank charge and late penalties charged by then, less what
   * was repaid by then. */
  owed: number;
}

/**
 * What each of a member's unpaid loans owed on `date`, oldest first: late penalties are counted up
 * to that day only, as penaltiesDue() charges them, so a loan cleared on `date` owes no later ones.
 */
export async function memberLoansOwedOn(memberId: string, date: string): Promise<LoanOwedOn[]> {
  const snapshots = await dbQuery<PenaltySnapshot>(
    `${SNAPSHOT_SQL} WHERE l.member_id = $1 AND l.status <> 'paid' ORDER BY l.loan_date, l.created_at, l.id`,
    [memberId]
  );
  return snapshots
    .map((s) => {
      const input = penaltyInput(s);
      const charged = penaltiesDue(input, date).reduce((sum, c) => sum + c.amount, 0);
      const paid = input.payments.reduce((sum, p) => (String(p.date).slice(0, 10) <= date ? sum + Number(p.amount) : sum), input.paidUndated);
      return {
        id: s.id,
        date: String(s.loan_date).slice(0, 10),
        amount: Number(s.amount),
        status: s.status,
        defaultedOn: s.defaulted_on ? String(s.defaulted_on).slice(0, 10) : null,
        remainingNow: r2(Number(s.remaining_amount)),
        owed: r2(Math.max(0, input.totalPayable + (input.openingPenalty || 0) + charged - paid)),
      };
    })
    .filter((l) => l.remainingNow > 0.005 || l.owed > 0.005);
}

// Brings stored late penalties in line with penaltiesDue() for every unpaid loan (or just one).
// Charges are added as months pass and removed if a back-dated payment means they no longer
// apply; a charge stored on another day than the rule now gives (one made before the rule for loans
// overdue at the cut-over, 20/12/2026) is moved to that day. Each loan is updated in one statement that changes the charges and remaining_amount
// together, and only if remaining_amount still matches what was read, so two screens syncing
// at once can't apply a charge twice.
export async function syncLoanPenalties(loanId?: string) {
  try {
    const today = todayKey();
    const snapshots = await dbQuery<PenaltySnapshot>(
      loanId ? `${SNAPSHOT_SQL} WHERE l.id = $1` : `${SNAPSHOT_SQL} WHERE l.status <> 'paid'`,
      loanId ? [loanId] : []
    );
    for (const s of snapshots) {
      // Marked defaulted with no date (a backup restored from before the date was kept): leave its
      // penalties as they are until the next start-up gives it one.
      if (s.status === "defaulted" && !s.defaulted_on) continue;
      const expected = penaltiesDue(penaltyInput(s), today);
      const expectedMonths = new Set(expected.map((c) => c.month));
      // Month 0 (penalties brought forward from the paper registers) is never recalculated.
      const chargedOn = new Map(s.penalties.filter((p) => p.month !== 0).map((p) => [p.month, String(p.date).slice(0, 10)]));
      const charged = new Set(chargedOn.keys());
      const missing = expected.filter((c) => !charged.has(c.month));
      const hasExtra = [...charged].some((m) => !expectedMonths.has(m));
      const misdated = expected.some((c) => charged.has(c.month) && chargedOn.get(c.month) !== c.chargeDate);
      if (!missing.length && !hasExtra && !misdated) continue;
      await dbQuery(
        `WITH cur AS (SELECT 1 FROM public.loans WHERE id = $1 AND remaining_amount = $2),
         del AS (
           DELETE FROM public.loan_penalties
           WHERE loan_id = $1 AND penalty_month <> 0 AND NOT (penalty_month = ANY($3::int[])) AND EXISTS (SELECT 1 FROM cur)
           RETURNING -amount AS change
         ),
         moved AS (
           UPDATE public.loan_penalties p SET charge_date = t.charge_date
           FROM unnest($3::int[], $7::date[]) AS t(month, charge_date)
           WHERE p.loan_id = $1 AND p.penalty_month = t.month AND p.charge_date <> t.charge_date AND EXISTS (SELECT 1 FROM cur)
           RETURNING p.id
         ),
         ins AS (
           INSERT INTO public.loan_penalties (loan_id, penalty_month, charge_date, amount)
           SELECT $1, t.month, t.charge_date, t.amount
           FROM unnest($4::int[], $5::date[], $6::numeric[]) AS t(month, charge_date, amount)
           WHERE EXISTS (SELECT 1 FROM cur)
           ON CONFLICT (loan_id, penalty_month) DO NOTHING
           RETURNING amount AS change
         ),
         delta AS (SELECT COALESCE(SUM(change), 0) AS change FROM (SELECT change FROM del UNION ALL SELECT change FROM ins) c)
         UPDATE public.loans l
         SET remaining_amount = l.remaining_amount + delta.change,
             status = CASE WHEN l.remaining_amount + delta.change <= 0.005 THEN 'paid' ELSE l.status END
         FROM delta WHERE l.id = $1 AND delta.change <> 0`,
        [s.id, s.remaining_amount, expected.map((c) => c.month), missing.map((c) => c.month), missing.map((c) => c.chargeDate), missing.map((c) => c.amount), expected.map((c) => c.chargeDate)]
      );
    }
  } catch (err) {
    console.error("Error updating loan penalties:", err);
  }
}

export function useLoans() {
  const [loans, setLoans] = useState<LoanWithMember[]>([]);
  const [installments, setInstallments] = useState<DbLoanInstallment[]>([]);
  const [penalties, setPenalties] = useState<DbLoanPenalty[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const { settings } = useSettings();

  const fetchLoans = async () => {
    setIsLoading(true);
    await syncLoanPenalties();
    try {
      const [data, penaltyRows] = await Promise.all([
        dbQuery<LoanWithMember>(
          `SELECT l.*, m.name as member_name,
             COALESCE((SELECT SUM(p.amount) FROM public.loan_penalties p WHERE p.loan_id = l.id), 0) AS penalty_total,
             COALESCE((SELECT SUM(r.amount) FROM public.reserve_transactions r WHERE r.loan_id = l.id AND r.transaction_type = 'documentation_fee'), 0) AS documentation_fee
           FROM public.loans l LEFT JOIN public.members m ON m.id = l.member_id ORDER BY l.created_at DESC`
        ),
        dbQuery<DbLoanPenalty>('SELECT * FROM public.loan_penalties ORDER BY loan_id, penalty_month'),
      ]);
      setLoans(data);
      setPenalties(penaltyRows);
    } catch (err: any) {
      toast({ title: "Error", description: "Failed to load loans", variant: "destructive" });
    }
    setIsLoading(false);
  };

  const fetchInstallments = async (loanId?: string) => {
    try {
      const sql = loanId
        ? 'SELECT * FROM public.loan_installments WHERE loan_id=$1 ORDER BY payment_date DESC'
        : 'SELECT * FROM public.loan_installments ORDER BY payment_date DESC';
      const data = await dbQuery<DbLoanInstallment>(sql, loanId ? [loanId] : []);
      setInstallments(data);
    } catch (err: any) {
      console.error("Error fetching installments:", err);
    }
  };


  const issueLoan = async (formData: LoanFormData) => {
    try {
      const block = await entryDateProblem(formData.loan_date, settings.dateFormat);
      if (block) { toast({ title: "Check the date", description: block, variant: "destructive" }); return null; }
      const [borrower] = await dbQuery<{ left_on: string | null; join_date: string }>("SELECT left_on::text AS left_on, join_date::text AS join_date FROM public.members WHERE id = $1", [formData.member_id]);
      if (borrower?.left_on) { toast({ title: "Loan not issued", description: "This member has left MSO.", variant: "destructive" }); return null; }
      if (borrower && formData.loan_date < borrower.join_date.slice(0, 10)) {
        toast({ title: "Loan not issued", description: `This member joined on ${format(parseLocalDate(borrower.join_date.slice(0, 10)), settings.dateFormat)}; the loan can't be dated before that.`, variant: "destructive" });
        return null;
      }
      // The interest rate and duration are agreed for each loan. The whole amount owed is due by the
      // end of the duration, and may be repaid in any amounts at any time before then. There is no
      // instalment plan.
      const rate = Number(formData.interest_rate);
      const termMonths = Number(formData.term_months);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100 || !Number.isInteger(termMonths) || termMonths < 1) {
        toast({ title: "Loan not issued", description: "Enter an interest rate from 0 to 100% and a duration of at least 1 month.", variant: "destructive" });
        return null;
      }
      const totalPayable = Math.round(formData.amount * (1 + rate / 100) * 100) / 100;
      const penaltyPerMonth = Math.max(0, Number(settings.latePenaltyPerMonth) || 0);
      // The bank's charge on the withdrawal is repaid with the loan, so it is in the balance owed;
      // interest is still worked out on the amount lent only.
      const bankCharge = r2(Math.max(0, Number(formData.bank_charge) || 0));
      const owed = r2(totalPayable + bankCharge);

      // The documentation fee is paid there and then, into the reserve fund, so it is never in the
      // balance owed. One statement, so the loan and its fee are never saved without each other.
      const documentationFee = r2(Math.max(0, Number(formData.documentation_fee) || 0));

      const rows = await dbQuery<DbLoan>(
        `WITH l AS (
           INSERT INTO public.loans (member_id, amount, remaining_amount, loan_date, status, term_months, interest_rate, total_payable, penalty_per_month, bank_charge)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *
         ),
         fee AS (
           INSERT INTO public.reserve_transactions (transaction_type, amount, transaction_date, member_id, loan_id, donor_name, notes)
           SELECT 'documentation_fee', $11::numeric, l.loan_date, l.member_id, l.id, (SELECT name FROM public.members WHERE id = l.member_id), 'Documentation fee, paid when the loan was issued'
           FROM l WHERE $11::numeric > 0
         )
         SELECT * FROM l`,
        [formData.member_id, formData.amount, owed, formData.loan_date, 'active', termMonths, rate, totalPayable, penaltyPerMonth, bankCharge, documentationFee]
      );
      const loan = rows[0];

      toast({ title: "Loan Issued", description: `Loan of ${settings.currency} ${formData.amount.toLocaleString()} has been issued.${documentationFee > 0 ? ` The documentation fee of ${settings.currency} ${documentationFee.toLocaleString()} is in the reserve fund.` : ""}` });
      await fetchLoans();
      return loan;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to issue loan", variant: "destructive" });
      return null;
    }
  };

  const recordPayment = async (formData: InstallmentFormData) => {
    try {
      const block = await entryDateProblem(formData.payment_date, settings.dateFormat);
      if (block) { toast({ title: "Check the date", description: block, variant: "destructive" }); return false; }
      const [loan] = await dbQuery<{ loan_date: string }>("SELECT loan_date::text AS loan_date FROM public.loans WHERE id = $1", [formData.loan_id]);
      if (loan && formData.payment_date < loan.loan_date.slice(0, 10)) {
        toast({ title: "Check the date", description: `This loan was issued on ${format(parseLocalDate(loan.loan_date.slice(0, 10)), settings.dateFormat)}; a repayment can't be dated before that.`, variant: "destructive" });
        return false;
      }
      const owed = await owedWithPayment(formData.loan_id, { date: formData.payment_date, amount: formData.amount });
      if (owed === null) { toast({ title: "Error", description: "Loan not found", variant: "destructive" }); return false; }
      if (formData.amount > owed + 0.005) {
        toast({ title: "Error", description: `Payment exceeds the balance owed (${settings.currency} ${owed.toLocaleString()})`, variant: "destructive" });
        return false;
      }

      // A payment of any amount reduces the balance owed (penalties included); at zero the loan is
      // repaid. A defaulted loan stays defaulted until then (user, 2026-12-31). One statement, so the repayment and the balance are never saved without each other.
      const saved = await dbQuery(
        `WITH p AS (
           INSERT INTO public.loan_installments (loan_id, amount, payment_date)
           SELECT l.id, $2::numeric, $3::date FROM public.loans l WHERE l.id = $1
           RETURNING loan_id, amount
         )
         UPDATE public.loans l SET remaining_amount = l.remaining_amount - p.amount,
           status = CASE WHEN l.remaining_amount - p.amount <= 0.005 THEN 'paid' ELSE l.status END
         FROM p WHERE l.id = p.loan_id RETURNING l.id`,
        [formData.loan_id, formData.amount, formData.payment_date]
      );
      if (!saved.length) { toast({ title: "Error", description: "Loan not found", variant: "destructive" }); return false; }
      await syncLoanPenalties(formData.loan_id);

      toast({ title: "Payment Recorded", description: `Payment of ${settings.currency} ${formData.amount.toLocaleString()} has been recorded.` });
      await fetchLoans();
      // All loans' payments, not just this one's: the Loans page's interest & penalties section needs every loan's.
      await fetchInstallments();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to record payment", variant: "destructive" });
      return false;
    }
  };

  // `date` (yyyy-MM-dd) is the day the committee decided. No late penalty is charged after it, and
  // any already charged for later months (the decision entered after the fact) are taken off.
  /**
   * Sets the bank charge on a loan's withdrawal once the bank statement shows it (or corrects it).
   * The difference goes on the balance owed; if that leaves nothing owed, the loan is repaid.
   */
  const setBankCharge = async (loanId: string, charge: number) => {
    const value = r2(Number(charge));
    if (!Number.isFinite(value) || value < 0) {
      toast({ title: "Not saved", description: "Enter the bank charge as an amount of 0 or more.", variant: "destructive" });
      return false;
    }
    try {
      const [res] = await dbQuery<{ n: number }>(
        `WITH l AS (
           SELECT id, bank_charge FROM public.loans WHERE id = $1 AND status = 'active' FOR UPDATE
         ),
         u AS (
           UPDATE public.loans SET bank_charge = $2, remaining_amount = loans.remaining_amount + ($2 - l.bank_charge),
             status = CASE WHEN loans.remaining_amount + ($2 - l.bank_charge) <= 0.005 THEN 'paid' ELSE loans.status END
           FROM l WHERE loans.id = l.id AND loans.remaining_amount + ($2 - l.bank_charge) >= 0
           RETURNING loans.id
         )
         SELECT (SELECT COUNT(*) FROM u)::int AS n`,
        [loanId, value]
      );
      if (!res || Number(res.n) === 0) {
        toast({ title: "Not saved", description: "A bank charge can only be set on an active loan, and not below what is still owed.", variant: "destructive" });
        return false;
      }
      await syncLoanPenalties(loanId);
      toast({ title: "Bank charge saved", description: `${settings.currency} ${value.toLocaleString()} is owed with the loan.` });
      await fetchLoans();
      return true;
    } catch (err: unknown) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Failed to save the bank charge", variant: "destructive" });
      return false;
    }
  };

  const markDefaulted = async (loanId: string, date: string) => {
    try {
      const block = await cutoverBlock(date, settings.dateFormat);
      if (block) { toast({ title: "Date is before the cut-over", description: block, variant: "destructive" }); return false; }
      const rows = await dbQuery<DbLoan>(
        "UPDATE public.loans SET status = 'defaulted', defaulted_on = $2 WHERE id = $1 AND status = 'active' AND loan_date <= $2 RETURNING *",
        [loanId, date]
      );
      if (!rows.length) {
        toast({ title: "Not marked defaulted", description: "Only an active loan can be marked defaulted, on or after the day it was issued.", variant: "destructive" });
        return false;
      }
      await syncLoanPenalties(loanId);
      toast({ title: "Loan Marked Defaulted", description: `No late penalties will be added after ${format(parseLocalDate(date), settings.dateFormat)}.` });
      await fetchLoans();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to update loan status", variant: "destructive" });
      return false;
    }
  };

  const getLoansByMember = async (memberId: string) => {
    try {
      return await dbQuery<DbLoan>('SELECT * FROM public.loans WHERE member_id=$1 ORDER BY loan_date DESC', [memberId]);
    } catch { return []; }
  };

  const getActiveLoans = () => loans.filter(l => l.status === 'active');

  // A loan is overdue only once its duration has ended with money still owed; before then it may be
  // repaid in any amounts, at any time.
  const isOverdue = (loan: DbLoan) =>
    loan.status === 'active' && Number(loan.remaining_amount) > 0.005 && loanDueDate(loan.loan_date, loan.term_months) < todayKey();

  const getOverdueStats = () => {
    const overdue = loans.filter(isOverdue);
    return {
      overdueCount: overdue.length,
      overdueAmount: r2(overdue.reduce((sum, l) => sum + Number(l.remaining_amount), 0)),
    };
  };

  const getLoanStats = () => {
    const activeLoans = getActiveLoans();
    const overdue = getOverdueStats();
    return {
      totalOutstanding: activeLoans.reduce((s, l) => s + Number(l.remaining_amount), 0),
      totalIssued: loans.reduce((s, l) => s + Number(l.amount), 0),
      totalRecovered: r2(loans.reduce((s, l) => s + (Number(l.total_payable) + (Number(l.bank_charge) || 0) + Number(l.penalty_total) - Number(l.remaining_amount)), 0)),
      activeLoansCount: activeLoans.length,
      membersWithLoans: new Set(activeLoans.map(l => l.member_id)).size,
      overdueCount: overdue.overdueCount,
      overdueAmount: overdue.overdueAmount,
    };
  };

  useEffect(() => { fetchLoans(); fetchInstallments(); }, []);

  return {
    loans, installments, penalties, isLoading,
    fetchLoans, fetchInstallments,
    issueLoan, recordPayment, markDefaulted, setBankCharge,
    getLoansByMember, getActiveLoans, getLoanStats, isOverdue,
  };
}
