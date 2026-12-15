/**
 * A member leaving MSO (user-confirmed rules, 07/12/2026).
 *
 * A member is never deleted once they have records: they leave, and are settled.
 *
 * - Their savings are paid out by cheque, after taking off:
 *   1. the absence charges for the meetings of the year so far that they were absent at (the charge
 *      per meeting in Settings). These are income of that year and part of its profit, shared at the
 *      following AGM like everyone else's charges; and the leaving charge (user, 13/12/2026): the rate
 *      in Settings for each year they were in MSO, from their joining date to the leaving date, any
 *      part of a year counting as a whole year. The same for everyone (the committee can't waive or
 *      reduce it), with no maximum. It goes to the reserve fund, not the year's profit;
 *   2. everything they owe on their loans (late penalties charged up to the leaving date included),
 *      oldest loan first. The loans are set off against their savings: no money moves;
 *   3. the bank's charge on the cheque, when the cheque is above the limit in Settings.
 * - When their loans are more than their savings, the committee decides about the rest: the member
 *   pays it now (in cash), it stays owing on the loan (repaid later from the Loans page), or the loan
 *   is marked defaulted from the leaving date (no late penalties after it).
 * - A member who leaves before the AGM still gets their share of the previous year's profit: they are
 *   in that year's distribution (their savings on 31 December), and their dividend, less that year's
 *   absence charges, is paid out after the AGM as a balance (kind "balance"). They get a share of the
 *   year they leave in only if they completed it, leaving on 31 December (user, 14/12/2026): then they
 *   share on their savings that day before the payout, and their charges for the year are taken now.
 *
 * A negative cheque amount is money the member pays MSO: when their charges are more than their
 * savings, or a balance after the AGM is negative (the year's absence charges more than the dividend).
 */

export type SettlementKind = "leaving" | "balance";
export type ShortfallChoice = "paid" | "owing" | "defaulted";

/** "yyyy-MM-dd" → a local date (no time zone shift). */
const localDate = (key: string) => {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

/**
 * The years charged on leaving: every year begun in MSO counts in full. The leaving day is a day in
 * MSO, so a member who joined on 15/03/2015 has 10 years up to 14/03/2025 and 11 from 15/03/2025.
 * `span` is the time in MSO counted that way, e.g. { years: 10, months: 10, days: 27 }.
 */
export function yearsInMso(joinDate: string, leaveDate: string): { years: number; span: { years: number; months: number; days: number } } {
  if (!joinDate || !leaveDate || leaveDate < joinDate) return { years: 0, span: { years: 0, months: 0, days: 0 } };
  const start = localDate(joinDate);
  const end = localDate(leaveDate);
  end.setDate(end.getDate() + 1);
  // Whole years, months and days from the joining date to the end of the leaving day.
  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();
  if (days < 0) {
    months -= 1;
    days += new Date(end.getFullYear(), end.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years: years + (months > 0 || days > 0 ? 1 : 0), span: { years, months, days } };
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const EPS = 0.005;

export interface SettlementLoan {
  id: string;
  /** yyyy-MM-dd the loan was issued. */
  date: string;
  amount: number;
  status: string;
  defaultedOn: string | null;
  /** remaining_amount as stored when the figures were read (checked again when saving). */
  remainingNow: number;
  /** Owed on the settlement date. */
  owed: number;
}

/** The member's records as they stand, read for a settlement on `date` (hooks/useMemberPayouts.ts). */
export interface SettlementFacts {
  kind: SettlementKind;
  memberId: string;
  name: string;
  joinDate: string;
  leftOn: string | null;
  date: string;
  /** Savings balance now (members.total_budget). */
  savings: number;
  /** The member's latest dated record, which the settlement can't be dated before. */
  lastRecord: { date: string; what: string } | null;
  /** The year whose absence charges are taken (the leaving date's year). */
  absenceYear: number;
  /** Meetings of that year, up to the leaving date, the member was marked absent at. */
  absenceDates: string[];
  /** Unpaid loans, oldest first. */
  loans: SettlementLoan[];
  /** The latest year whose profit has been distributed (its records are settled). */
  settledYear: number | null;
  /** On leaving, the years whose profit they still get a share of at an AGM: the previous year, when
   *  it is still to be distributed and they are in it, and the year itself when they leave on 31 December. */
  pendingShareYears: number[];
  /** The cut-over date's problem, if the date is before it. */
  cutoverProblem: string | null;
}

export interface SettlementOptions {
  absenceFine: number;
  /** The leaving charge for each year in MSO (Settings). */
  leavingChargePerYear: number;
  bankChargeThreshold: number;
  /** The bank's charge on the cheque, as typed. */
  bankCharge: number;
  shortfallChoice: ShortfallChoice | null;
  today: string;
  /** yyyy-MM-dd → the date as the app shows it. */
  day: (key: string) => string;
  money: (n: number) => string;
}

export interface SettlementLoanLine extends SettlementLoan {
  /** Cleared from the member's savings. */
  offset: number;
  /** Paid by the member in cash at the settlement (the committee's choice "paid"). */
  paidCash: number;
  /** Still owed after the settlement. */
  left: number;
}

export interface SettlementPlan {
  kind: SettlementKind;
  facts: SettlementFacts;
  absences: number;
  absenceFine: number;
  /** Absences × the charge per meeting (leaving only). */
  absenceCharge: number;
  /** The years in MSO charged on leaving (a year begun counts in full), with the time in MSO. */
  membershipYears: number;
  membershipSpan: { years: number; months: number; days: number };
  membershipRate: number;
  /** The leaving charge: years × rate, taken from their savings into the reserve fund (leaving only). */
  membershipCharge: number;
  /** Savings less the absence charges and the leaving charge. */
  available: number;
  loans: SettlementLoanLine[];
  loansOwed: number;
  loanOffset: number;
  /** Loans owed beyond what the savings cover. */
  shortfall: number;
  shortfallChoice: ShortfallChoice | null;
  loanPaidCash: number;
  loansLeft: number;
  /** Left of the savings after the charges and loans: what the cheque and its bank charge come from. */
  net: number;
  /** The cheque is above the limit in Settings, so the bank charges for it. */
  bankChargeApplies: boolean;
  bankCharge: number;
  /** Paid to the member; negative when the member pays MSO. */
  chequeAmount: number;
  /** Money the member hands over at the settlement: the rest of their loans (choice "paid") and any
   * savings they owe. */
  receivedFromMember: number;
  problems: string[];
}

export function planSettlement(facts: SettlementFacts, opts: SettlementOptions): SettlementPlan {
  const { kind, date } = facts;
  const { day, money } = opts;
  const problems: string[] = [];
  const leaving = kind === "leaving";

  const absenceFine = r2(Math.max(0, Number(opts.absenceFine) || 0));
  const absences = leaving ? facts.absenceDates.length : 0;
  const absenceCharge = r2(absences * absenceFine);
  const membershipRate = leaving ? r2(Math.max(0, Number(opts.leavingChargePerYear) || 0)) : 0;
  const { years: membershipYears, span: membershipSpan } = leaving ? yearsInMso(facts.joinDate, date) : { years: 0, span: { years: 0, months: 0, days: 0 } };
  const membershipCharge = r2(membershipYears * membershipRate);
  const available = r2(facts.savings - absenceCharge - membershipCharge);

  // Loans are cleared from the savings oldest first.
  let toSetOff = Math.max(0, available);
  const offsets = facts.loans.map((l) => {
    const offset = r2(Math.min(l.owed, toSetOff));
    toSetOff = r2(toSetOff - offset);
    return offset;
  });
  const loansOwed = r2(facts.loans.reduce((s, l) => s + l.owed, 0));
  const loanOffset = r2(offsets.reduce((s, o) => s + o, 0));
  const shortfall = r2(loansOwed - loanOffset);
  const shortfallChoice = shortfall > EPS ? opts.shortfallChoice : null;
  const loans: SettlementLoanLine[] = facts.loans.map((l, i) => {
    const rest = r2(l.owed - offsets[i]);
    return { ...l, offset: offsets[i], paidCash: shortfallChoice === "paid" ? rest : 0, left: shortfallChoice === "paid" ? 0 : rest };
  });
  const loanPaidCash = r2(loans.reduce((s, l) => s + l.paidCash, 0));
  const loansLeft = r2(loans.reduce((s, l) => s + l.left, 0));

  const net = r2(available - loanOffset);
  const threshold = Math.max(0, Number(opts.bankChargeThreshold) || 0);
  const bankChargeApplies = net > EPS && threshold > 0 && net > threshold;
  const bankCharge = bankChargeApplies ? r2(Math.max(0, Number(opts.bankCharge) || 0)) : 0;
  const chequeAmount = r2(net - bankCharge);
  const receivedFromMember = r2(loanPaidCash + Math.max(0, -chequeAmount));

  // ── What stops it being saved
  if (facts.cutoverProblem) problems.push(facts.cutoverProblem);
  if (date > opts.today) problems.push("The date can't be later than today.");
  if (leaving && facts.leftOn) problems.push(`${facts.name} already left MSO on ${day(facts.leftOn)}.`);
  if (!leaving && !facts.leftOn) problems.push(`${facts.name} hasn't left MSO.`);
  if (leaving && date < facts.joinDate) problems.push(`${facts.name} joined on ${day(facts.joinDate)}; the leaving date can't be before that.`);
  if (facts.lastRecord && date < facts.lastRecord.date) {
    problems.push(`${facts.name} has ${facts.lastRecord.what} dated ${day(facts.lastRecord.date)}, so the ${leaving ? "leaving" : "payout"} date can't be before it.`);
  }
  if (facts.settledYear !== null && date <= `${facts.settledYear}-12-31`) {
    problems.push(`The ${facts.settledYear} profit has been distributed, so records dated up to ${day(`${facts.settledYear}-12-31`)} are settled.`);
  }
  if (!leaving && Math.abs(facts.savings) <= EPS && loansOwed <= EPS) problems.push(`${facts.name} has nothing left to settle.`);
  if (shortfall > EPS && !shortfallChoice) {
    problems.push(`The loans are ${money(shortfall)} more than ${leaving ? "the savings left" : "the balance"}. Choose what the committee decided about the rest.`);
  }
  // (net is below 0 when the member owes MSO: there is no cheque then, and no bank charge.)
  if (bankCharge > EPS && bankCharge > net + EPS) problems.push("The bank charge can't be more than the amount paid out.");

  return {
    kind,
    facts,
    absences,
    absenceFine,
    absenceCharge,
    membershipYears,
    membershipSpan,
    membershipRate,
    membershipCharge,
    available,
    loans,
    loansOwed,
    loanOffset,
    shortfall,
    shortfallChoice,
    loanPaidCash,
    loansLeft,
    net,
    bankChargeApplies,
    bankCharge,
    chequeAmount,
    receivedFromMember,
    problems,
  };
}
