import { addDays, addMonths, differenceInCalendarDays, differenceInMonths, format } from "date-fns";

const toKey = (d: Date) => format(d, "yyyy-MM-dd");

// Local calendar date, not `new Date(str)` (which parses as UTC and can shift a day).
const fromKey = (key: string) => {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** yyyy-MM-dd by which a loan must be repaid in full: its duration (set when it was issued) after the loan date. */
export function loanDueDate(loanDate: string, termMonths: number): string {
  return toKey(addMonths(fromKey(loanDate), termMonths));
}

/**
 * How long until a loan's due date, or how late it is: "5 months left", "12 days left", "due
 * today", "423 days late". There is no instalment plan, so this is the one date a loan works to.
 */
export function dueIn(dueDate: string, asOf: string): { late: boolean; text: string } {
  const due = fromKey(dueDate);
  const today = fromKey(asOf);
  const days = differenceInCalendarDays(due, today);
  if (days < 0) return { late: true, text: `${-days} day${days === -1 ? "" : "s"} late` };
  if (days === 0) return { late: false, text: "due today" };
  const months = differenceInMonths(due, today);
  return { late: false, text: months >= 1 ? `${months} month${months === 1 ? "" : "s"} left` : `${days} day${days === 1 ? "" : "s"} left` };
}

/**
 * For a loan brought in from the paper registers that was already past its due date on the cut-over
 * day: the cut-over date. Its late penalties are counted from the cut-over instead of the due date,
 * the first month after it being the first month charged (user, 20/12/2026: cut-over 31/12/2026, so
 * Rs 500 for January 2027, added on 1 February 2027 if the loan is still unpaid at the end of
 * January, and so on). Null for every other loan, counted from its own due date.
 */
export function registersOverdueFrom(loanDate: string, termMonths: number, openingAsAt: string | null | undefined): string | null {
  if (!openingAsAt) return null;
  const cutover = openingAsAt.slice(0, 10);
  return loanDueDate(loanDate, termMonths) < cutover ? cutover : null;
}

/** True if the day is the last of its month (a cut-over on 31/12/2026 is; one on 15/03/2026 isn't). */
export function endsMonth(key: string): boolean {
  return addDays(fromKey(key), 1).getDate() === 1;
}

/** The month a penalty charged on `chargeDate` is for, as words, when counted from a month end: the
 * month that ended the day before ("January 2027" for 01/02/2027). */
export function penaltyMonthFor(chargeDate: string): string {
  return format(addDays(fromKey(chargeDate), -1), "MMMM yyyy");
}

export interface PenaltyCharge {
  /** 1 for the first full month late, 2 for the second, and so on (for a loan overdue when brought
   * in from the paper registers: 1 for the first month after the cut-over). */
  month: number;
  /** The day the charge applies: the day after that month ends. */
  chargeDate: string;
  amount: number;
}

export interface PenaltyInput {
  loanDate: string;
  /** The loan's duration in months: it is due that long after the loan date. */
  termMonths: number;
  /** Amount lent + interest. */
  totalPayable: number;
  penaltyPerMonth: number;
  /** Repayment the loan row reflects but no dated payment explains (loans recorded before
   * per-payment tracking); counted as paid from the start. */
  paidUndated: number;
  payments: { date: string; amount: number }[];
  /**
   * For a loan brought in from the paper registers: the cut-over date. Penalties up to then are the
   * registers' figure (`openingPenalty`), not worked out here. If the loan was already past its due
   * date then, its penalties are counted from the cut-over instead (registersOverdueFrom).
   */
  openingAsAt?: string | null;
  openingPenalty?: number;
  /** The day the committee marked the loan defaulted: no penalty is charged after it. */
  defaultedOn?: string | null;
}

/**
 * Late penalties a loan has incurred by `asOf` (yyyy-MM-dd).
 *
 * A loan may be repaid in any amounts, at any time before its due date. For each
 * full month after the due date that the loan is still not cleared, a flat penalty is added to what
 * is owed: due 1 Jan and still unpaid at the end of 1 Feb gives the first charge on 2 Feb. "Cleared"
 * means everything owed — the total payable plus every penalty charged so far — so penalties keep
 * being added each month until the member has paid all of it, penalties included, or until the
 * committee marks the loan defaulted: charges falling after that day are not made.
 *
 * A loan brought in from the paper registers that was already past its due date at the cut-over is
 * counted from the cut-over instead, as if it fell due that day: with the cut-over on 31 December, the
 * charge for January is made on 1 February if anything is still owed at the end of January, the one
 * for February on 1 March, and so on. Penalties for the time before the cut-over are the registers'
 * figure.
 */
export function penaltiesDue(loan: PenaltyInput, asOf: string): PenaltyCharge[] {
  const charges: PenaltyCharge[] = [];
  if (!(loan.penaltyPerMonth > 0)) return charges;
  // Counted from the due date, or for a loan overdue when brought in from the registers, the cut-over.
  const start = fromKey(registersOverdueFrom(loan.loanDate, loan.termMonths, loan.openingAsAt) ?? loanDueDate(loan.loanDate, loan.termMonths));
  // A charge falls the day after its month ends, so it is made only if that day is on or before both
  // today and the day the loan was marked defaulted.
  const until = loan.defaultedOn && loan.defaultedOn.slice(0, 10) < asOf ? loan.defaultedOn.slice(0, 10) : asOf;
  for (let month = 1; month <= 1200; month++) {
    // Computed from the start each time so month-end clamping (31 Jan -> 28 Feb) doesn't drift.
    const monthEnd = toKey(addMonths(start, month));
    if (monthEnd >= until) break;
    const paid = loan.payments.reduce((s, p) => (p.date.slice(0, 10) <= monthEnd ? s + Number(p.amount) : s), loan.paidUndated);
    // Owed at this month's end: the total payable plus the penalties charged in earlier months
    // (for a loan from the registers, including the penalties it came in with).
    const owed = loan.totalPayable + (loan.openingPenalty || 0) + charges.reduce((s, c) => s + c.amount, 0);
    if (paid >= owed - 0.005) break;
    charges.push({ month, chargeDate: toKey(addDays(fromKey(monthEnd), 1)), amount: loan.penaltyPerMonth });
  }
  return charges;
}
