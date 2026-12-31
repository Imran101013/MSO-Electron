/**
 * Derived double-entry ledger for MSO's records.
 *
 * The app stores operational rows (contributions, loans, installments, reserve
 * transactions, profit distributions) rather than journal entries. This module
 * turns those rows into a dated general ledger so every PDF report is produced
 * from one consistent set of balances — the Statement of Financial Position,
 * Trial Balance, Cash Book, and member/loan statements all agree by construction.
 *
 * Postings (Dr / Cr):
 *   Contribution received     Cash               / Members' savings
 *   Loan disbursed            Loans (total payable) / Cash (principal) + Interest income (flat interest)
 *   Late penalty charged      Loans              / Penalty income
 *   Loan repayment            Cash               / Loans (the whole repayment; never split)
 *   Reserve donation          Cash               / Reserve fund
 *   Registration fee          Cash               / Reserve fund (paid by a new member on joining)
 *   Documentation fee         Cash               / Reserve fund (paid by a borrower when the loan is issued)
 *   Reserve expense           Reserve fund       / Cash
 *   Bank profit received      Cash               / Bank profit income
 *   Bank charge on account    Bank charges       / Cash (SMS alerts, cheque books: off that year's profit)
 *   Profit to members         Accumulated surplus/ Members' savings
 *   Profit to reserve         Accumulated surplus/ Reserve fund
 *   Member leaves MSO:
 *     Absence charges so far  Members' savings   / Accumulated surplus (part of that year's profit)
 *     Leaving charge          Members' savings   / Reserve fund (one fixed amount)
 *     Loan set off            Members' savings   / Loans (no money moves)
 *     Cheque paid out         Members' savings   / Cash (the bank's charge on it too)
 *
 * Profit distributions share out the bank's annual profit on the funds held in the
 * account (entered on the Profit Distribution page). Each one is posted as bank profit
 * received and then fully appropriated — the reserve's share (set per distribution), the rest to members by contributions — so
 * it never draws on loan interest, which stays in the accumulated surplus.
 *   Impairment                Impairment expense / Allowance for loan losses
 *
 * Accounting policies applied (disclosed in the Financial Statements notes):
 * - Loans carry flat interest worked out once, when the loan is issued (loans.total_payable).
 *   That interest is income on the issue date, and the loan is carried at the balance the member
 *   owes. Repayments (of any amount, at any time) only reduce that balance; they are never split
 *   between the amount lent, interest and penalties.
 * - Loans run for the duration agreed for each (utils/loanPenalty.ts), with no instalment plan: the whole balance is
 *   due by the due date. A loan still owing after that is overdue and aged from its due date.
 *   Each monthly late penalty is added to the balance owed and taken to income when it is charged.
 * - A loan's interest and penalties count as received when the loan is repaid in full
 *   (utils/loanInterest.ts) — this drives the Interest & Penalties sections, not the postings.
 * - The bank's charge on a loan's cheque withdrawal leaves the bank on the loan date and is owed back
 *   by the member with the loan: it is part of the balance owed, but it is neither interest nor income.
 * - The bank's own charges on the account (the yearly SMS alert charge and each cheque book's charge,
 *   hooks/useAccountCharges.ts) are an expense on the day the bank takes them; they come off the profit
 *   of their year before it is shared at the AGM (user, 17/12/2026).
 * - Loans flagged "defaulted" are provided for in full (100% of the balance still owed, which
 *   includes interest and penalties already taken to income) from the day the committee marked
 *   them defaulted; no late penalty is charged after that day.
 */
import { addDays, differenceInCalendarDays, format } from "date-fns";
import { loanDueDate, registersOverdueFrom } from "@/utils/loanPenalty";
import { paidInFullOn } from "@/utils/loanInterest";
import type {
  AccountCharge,
  BankProfit,
  Member,
  Meeting,
  ProfitDistribution,
  ReserveTransaction,
} from "@/contexts/OrganizationContext";
import type { OpeningProfit } from "@/lib/books";

export interface AccountingInput {
  members: Member[];
  meetings: Meeting[];
  reserveTransactions: ReserveTransaction[];
  profitDistributions: ProfitDistribution[];
  /** The bank's profit, counted on the day the bank credited it (hooks/useBankProfits.ts). */
  bankProfits?: BankProfit[];
  /** The bank's SMS alert and cheque-book charges, counted on the day the bank took them (hooks/useAccountCharges.ts). */
  accountCharges?: AccountCharge[];
  /** The year's profit not yet shared at the cut-over, from the paper registers. */
  openingProfit?: OpeningProfit | null;
}

/** Inclusive reporting period as yyyy-MM-dd keys; `from: null` means since inception. */
export interface ReportPeriod {
  from: string | null;
  to: string;
}

export const EPS = 0.005;

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const sum = <T>(items: T[], pick: (t: T) => number) =>
  r2(items.reduce((s, t) => s + (pick(t) || 0), 0));

/** Normalises a DB date string or Date into a local yyyy-MM-dd key (no UTC shift). */
export function dayKey(d: string | Date): string {
  if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  return format(new Date(d), "yyyy-MM-dd");
}

export function parseDay(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export const dayBefore = (key: string) => format(addDays(parseDay(key), -1), "yyyy-MM-dd");

export const todayKey = () => format(new Date(), "yyyy-MM-dd");

/** 1 January of this year to today: the period the yearly registers open with. */
export const thisYearToDate = (): ReportPeriod => {
  const today = todayKey();
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
};

const inPeriod = (date: string, p: ReportPeriod) =>
  (p.from === null || date >= p.from) && date <= p.to;

/** Closing date of the day before the period starts, or null when the period starts at inception. */
export const openingDate = (p: ReportPeriod) => (p.from ? dayBefore(p.from) : null);

// ───────────────────────── Members ─────────────────────────

export interface MemberRecord {
  dbId: string;
  name: string;
  fatherName: string;
  phone: string;
  email: string;
  address: string;
  joinDate: string;
  /** Balance per the member master record (members.total_budget) — used as a control total. */
  masterBalance: number;
  /** The day the member left MSO (null while a member). */
  leftOn: string | null;
  source: Member;
}

// ───────────────────────── Loans ─────────────────────────

export type LoanState = "active" | "paid" | "defaulted";

export interface LoanReceipt {
  date: string;
  sourceId: string;
  amount: number;
  /** Balance owed after this receipt, including penalties charged up to its date. */
  balanceAfter: number;
  itemised: boolean;
  /** Set off against the member's savings when they left MSO: no money moved. */
  fromSavings: boolean;
  payoutId?: string;
  voucher: string;
}

export interface PenaltyRow {
  month: number;
  date: string;
  amount: number;
}

export interface LoanRecord {
  loanNo: string;
  dbId: string;
  memberId: string;
  memberName: string;
  date: string;
  principal: number;
  interestRate: number;
  interest: number;
  totalPayable: number;
  /** The bank's charge on the withdrawal, owed by the member with the loan (not interest). */
  bankCharge: number;
  termMonths: number;
  state: LoanState;
  /** The day the loan was marked defaulted; a position before it reads as not defaulted. */
  defaultedOn: string | null;
  /** remaining_amount as stored on the loan row (includes penalties charged). */
  systemOutstanding: number;
  receipts: LoanReceipt[];
  /** Date the loan must be repaid by: its duration (termMonths) after disbursement. */
  maturityDate: string;
  penaltyPerMonth: number;
  /** For a loan already past its due date when brought in from the paper registers: the cut-over
   * date, from which its late penalties are counted instead of the due date (utils/loanPenalty.ts).
   * Null for every other loan. */
  registersOverdueFrom: string | null;
  /** Late penalties charged, oldest first. */
  penalties: PenaltyRow[];
  penaltyTotal: number;
  /** Date the loan was repaid in full, which is when its interest and penalties count as received (utils/loanInterest.ts). */
  paidInFullOn: string | null;
  disbursementVoucher: string;
}

export type AgingBucket = "current" | "1-30" | "31-60" | "61-90" | "90+" | "defaulted";

export const AGING_LABELS: Record<AgingBucket, string> = {
  current: "Current (not overdue)",
  "1-30": "1 - 30 days past due",
  "31-60": "31 - 60 days past due",
  "61-90": "61 - 90 days past due",
  "90+": "Over 90 days past due",
  defaulted: "Defaulted (flagged)",
};

export interface LoanPosition {
  loan: LoanRecord;
  asAt: string;
  repaid: number;
  /** Balance owed: total payable + penalties charged by `asAt`, less repayments. */
  outstanding: number;
  /** The loan's interest once it is repaid in full by `asAt`, else 0. */
  interestReceived: number;
  /** Interest still inside `outstanding`. */
  interestOutstanding: number;
  penaltiesCharged: number;
  /** Penalties charged, once the loan is repaid in full by `asAt`; else 0. */
  penaltyReceived: number;
  penaltyOutstanding: number;
  /** Everything owed once the due date has passed; 0 before it. */
  arrears: number;
  daysPastDue: number;
  state: LoanState;
  bucket: AgingBucket | null;
}

/** Whether a loan counts as defaulted at `asAt`: marked defaulted on or before that day. */
function defaultedBy(loan: LoanRecord, asAt: string): boolean {
  return loan.state === "defaulted" && (!loan.defaultedOn || loan.defaultedOn <= asAt);
}

function normaliseLoanState(status: string): LoanState {
  const s = String(status || "").toLowerCase();
  if (s === "paid") return "paid";
  if (s === "defaulted") return "defaulted";
  return "active";
}

// ───────────────────────── Ledger ─────────────────────────

export type EntryKind =
  | "contribution"
  | "repayment"
  | "donation"
  /** Paid in full by a new member on joining, into the reserve fund (not their savings). */
  | "registration_fee"
  /** Paid by a borrower when their loan is issued, into the reserve fund (not owed with the loan). */
  | "documentation_fee"
  | "disbursement"
  | "expense"
  | "bank_profit"
  | "profit_member"
  | "profit_reserve"
  | "penalty_charge"
  /** The bank's charge on a loan's cheque withdrawal: paid out of the bank, owed back by the member. */
  | "bank_charge"
  /** The bank's own charge on the account (SMS alerts once a year, a cheque book): an expense that
   *  comes off the year's profit before it is shared. */
  | "account_charge"
  /** Loan interest and penalties collected in the paper registers' last year, not yet shared at the cut-over. */
  | "opening_profit"
  /** A member who left MSO: their absence charges for the year so far, taken from their savings. */
  | "leaving_charge"
  /** A member who left MSO: the leaving charge, from their savings to the
   *  reserve fund (no money moves). Posted from the settlement; its reserve fund row is not posted. */
  | "membership_charge"
  /** A member who left MSO: a loan cleared from their savings (no money moves). */
  | "loan_offset"
  /** Savings paid out to a member who left MSO (the cheque, and the bank's charge on it), or a
   *  balance received from one (a negative amount). */
  | "payout";

const KIND_ORDER: Record<EntryKind, number> = {
  contribution: 1,
  repayment: 2,
  donation: 3,
  disbursement: 4,
  expense: 5,
  bank_profit: 6,
  profit_member: 7,
  profit_reserve: 8,
  penalty_charge: 9,
  opening_profit: 10,
  bank_charge: 11,
  account_charge: 11,
  leaving_charge: 12,
  membership_charge: 13,
  loan_offset: 14,
  payout: 15,
  registration_fee: 3,
  documentation_fee: 3,
};

export const KIND_LABELS: Record<EntryKind, string> = {
  contribution: "Member contribution",
  repayment: "Loan repayment",
  donation: "Reserve fund donation",
  disbursement: "Loan disbursement",
  expense: "Reserve fund expense",
  bank_profit: "Bank profit received",
  profit_member: "Profit share to member",
  profit_reserve: "Profit share to reserve fund",
  penalty_charge: "Late payment penalty charged",
  opening_profit: "Profit not yet shared, from the paper registers",
  bank_charge: "Bank charge on a loan withdrawal",
  account_charge: "Bank charges on the account (SMS alerts, cheque books, other)",
  leaving_charge: "Absence charges of a member who left",
  membership_charge: "Leaving charge",
  loan_offset: "Loan set off against savings",
  payout: "Savings paid out to a member who left",
  registration_fee: "Registration fee",
  documentation_fee: "Documentation fee on a loan",
};

/** What a ledger entry does to the member's savings: contributions and dividends add to them; the
 *  absence charges, leaving charge, loans set off and payouts of a member who left take from them. */
export function savingsEffect(e: Pick<LedgerEntry, "kind" | "amount">): number {
  switch (e.kind) {
    case "contribution":
    case "profit_member":
      return e.amount;
    case "leaving_charge":
    case "membership_charge":
    case "loan_offset":
    case "payout":
      return -e.amount;
    default:
      return 0;
  }
}

/** The kinds that change a member's savings, for their savings account. */
export const SAVINGS_KINDS: ReadonlySet<EntryKind> = new Set<EntryKind>(["contribution", "profit_member", "leaving_charge", "membership_charge", "loan_offset", "payout"]);

/**
 * A member's dividend from a distribution: their full share, before the absence charges taken from
 * their savings at the same AGM (`amount` is what their savings changed by: the dividend less the
 * charges). Early bank-profit-only rows have no gross amount and no charges.
 */
export function dividendOf(a: { amount: number; grossAmount?: number | null; absencePenalty?: number | null }): number {
  const gross = a.grossAmount === undefined || a.grossAmount === null ? null : Number(a.grossAmount);
  return r2(gross ?? (Number(a.amount) || 0) + (Number(a.absencePenalty) || 0));
}

/** Before 20/07/2026 the app saved the reserve's share of a distribution as a "donation" row with this donor name. */
const LEGACY_RESERVE_SHARE = "yearly profit distribution";
/** Donor name on the reserve fund's entries from a year-end distribution; their notes say what each is. */
const YEAR_END_SOURCE = "year-end profit distribution";

/** Epoch ms for ISO or Postgres timestamps ("2026-08-08 15:55:11.383953+05"). */
export function toEpoch(ts: string): number {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(ts.trim());
  if (m) {
    let tz = m[4] ?? "";
    if (/^[+-]\d{2}$/.test(tz)) tz += ":00";
    else if (/^[+-]\d{4}$/.test(tz)) tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
    const t = Date.parse(`${m[1]}T${m[2]}${(m[3] ?? "").slice(0, 4)}${tz}`);
    if (!Number.isNaN(t)) return t;
  }
  return Date.parse(ts);
}

export interface LedgerEntry {
  date: string;
  kind: EntryKind;
  voucher: string;
  particulars: string;
  /** Donor / payee / notes as entered, for reserve fund entries. */
  detail?: string;
  sourceId: string;
  memberId?: string;
  memberName?: string;
  loanNo?: string;
  loanId?: string;
  meetingId?: string | null;
  /** The member's settlement on leaving (or balance paid out) the entry is part of. */
  payoutId?: string;
  /** When the row was recorded (contributions), used to rebuild a distribution's basis. */
  createdAt?: string;
  amount: number;
  /** Posted to Loans to members: the total payable on a disbursement, a penalty charged, or a whole repayment. */
  loans: number;
  /** Flat interest charged, on disbursements only. */
  interest: number;
  /** Late penalty charged, on penalty charges only. */
  penalty: number;
  cashIn: number;
  cashOut: number;
}

export interface Balances {
  asAt: string | null;
  cash: number;
  /** Balance still owed on loans: total payable + penalties charged, less repayments. */
  loansReceivable: number;
  allowance: number;
  netLoans: number;
  totalAssets: number;
  savings: number;
  reserve: number;
  surplus: number;
  totalFunds: number;
  /** Assets − funds; always ~0 because every posting is balanced. */
  difference: number;
}

export interface Movements {
  contributions: number;
  disbursements: number;
  /** Bank charges on loan withdrawals: paid out of the bank, owed back by the borrowers. */
  bankCharges: number;
  /** The bank's SMS alert and cheque-book charges on the account (an expense, off the year's profit). */
  accountCharges: number;
  repayments: number;
  /** Loans cleared from the savings of members who left MSO (no money moved). */
  loanOffsets: number;
  /** Absence charges taken from members who left MSO, for the year so far (income). */
  leavingCharges: number;
  /** Leaving charges, taken from the savings of members who left (reserve fund). */
  membershipCharges: number;
  /** Savings paid out to members who left MSO, the bank's charges on the cheques included, less any
   *  balance received from them. */
  paidOut: number;
  /** Flat interest charged on loans issued in the period (income). */
  interestIncome: number;
  /** Late penalties charged in the period (income). */
  penaltyIncome: number;
  /** Interest on loans repaid in full in the period. */
  interestReceived: number;
  /** Penalties on loans repaid in full in the period. */
  penaltiesReceived: number;
  donations: number;
  /** Registration fees paid by new members on joining (reserve fund). */
  registrationFees: number;
  /** Documentation fees paid by borrowers when their loans were issued (reserve fund). */
  documentationFees: number;
  expenses: number;
  bankProfit: number;
  /** Loan interest and penalties the paper registers collected in their last year, not yet shared. */
  openingProfit: number;
  profitToMembers: number;
  profitToReserve: number;
  impairment: number;
  cashIn: number;
  cashOut: number;
}

export interface ControlCheck {
  label: string;
  expected: number;
  actual: number;
  difference: number;
  ok: boolean;
  note?: string;
}

export interface MeetingRecord {
  dbId: string;
  date: string;
  agenda: string;
  decisions: string;
  present: number;
  absent: number;
  /** Excused: not at the meeting, but not counted as absent. */
  leave: number;
  /** Out of station: not at the meeting, and never counted as absent. */
  out: number;
  recorded: boolean;
  collections: number;
  contributionCount: number;
}

export interface AttendanceSummaryRow {
  member: MemberRecord;
  eligible: number;
  present: number;
  absent: number;
  /** Meetings on leave: left out of the rate. */
  leave: number;
  /** Meetings out of station: left out of the rate too. */
  out: number;
  rate: number | null;
}

export interface Books {
  members: MemberRecord[];
  memberById: Map<string, MemberRecord>;
  /** Sorts by the order members are listed in (date of admission, then name); unknown ids first. */
  memberOrder(aId: string | null | undefined, bId: string | null | undefined): number;
  loans: LoanRecord[];
  loanById: Map<string, LoanRecord>;
  entries: LedgerEntry[];
  distributions: Array<ProfitDistribution & { voucher: string }>;
  meetings: MeetingRecord[];
  /** The year's profit not yet shared at the cut-over, as brought in from the paper registers. */
  openingProfit: OpeningProfit | null;
  firstActivity: string | null;
  balancesAt(asAt: string | null): Balances;
  movements(period: ReportPeriod): Movements;
  allowanceAt(asAt: string | null): number;
  loanPositionAt(loan: LoanRecord, asAt: string): LoanPosition | null;
  memberSavingsAt(memberId: string, asAt: string | null): number;
  memberLoanOwedAt(memberId: string, asAt: string | null): number;
  controls(asAt: string): ControlCheck[];
  attendanceSummary(period: ReportPeriod): AttendanceSummaryRow[];
  distributionBasis(distributionId: string): DistributionBasis | null;
}

/** Each member's contributions that a distribution's shares were calculated from. */
export interface DistributionBasis {
  byMember: Map<string, number>;
  total: number;
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");

type RegisterKey = { join: string; name: string; id: string };

/** The order members are listed in: date of admission, then name, then id. */
export const registerOrder = (a: RegisterKey, b: RegisterKey) =>
  a.join.localeCompare(b.join) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

export function buildBooks(input: AccountingInput): Books {
  // ── Members, in order of admission.
  const members: MemberRecord[] = [...input.members]
    .map((m) => ({ m, join: dayKey(m.joinDate) }))
    .sort((a, b) => registerOrder({ join: a.join, name: a.m.name, id: a.m.dbId }, { join: b.join, name: b.m.name, id: b.m.dbId }))
    .map(({ m, join }) => ({
      dbId: m.dbId,
      name: m.name,
      fatherName: m.fatherName || "",
      phone: m.phone || "",
      email: m.email || "",
      address: m.address || "",
      joinDate: join,
      masterBalance: r2(Number(m.totalSavings) || 0),
      leftOn: m.leftOn ? dayKey(m.leftOn) : null,
      source: m,
    }));
  const memberById = new Map(members.map((m) => [m.dbId, m]));
  const memberRank = new Map(members.map((m, i) => [m.dbId, i]));
  const memberOrder = (aId: string | null | undefined, bId: string | null | undefined) =>
    (aId ? memberRank.get(aId) ?? -1 : -1) - (bId ? memberRank.get(bId) ?? -1 : -1);

  // ── Loans
  const rawLoans = members.flatMap((mr) => mr.source.loans.map((loan) => ({ mr, loan })));
  rawLoans.sort((a, b) => dayKey(a.loan.date).localeCompare(dayKey(b.loan.date)) || a.loan.dbId.localeCompare(b.loan.dbId));

  const loans: LoanRecord[] = rawLoans.map(({ mr, loan }, i) => {
    const date = dayKey(loan.date);
    const principal = r2(Number(loan.amount) || 0);
    const totalPayable = r2(Math.max(Number(loan.totalPayable) || principal, principal));
    const interest = r2(totalPayable - principal);
    // Owed before penalties: the total payable plus the bank's charge on the withdrawal.
    const bankCharge = r2(Math.max(0, Number(loan.bankCharge) || 0));
    const owedBase = r2(totalPayable + bankCharge);
    const termMonths = Math.max(1, Math.round(loan.termMonths || 1));
    const systemOutstanding = r2(Math.max(0, Number(loan.remainingAmount) || 0));
    const penalties: PenaltyRow[] = (loan.penalties || [])
      .map((p) => ({ month: p.month, date: dayKey(p.chargeDate), amount: r2(Number(p.amount) || 0) }))
      .sort((a, b) => a.month - b.month);
    const penaltyTotal = sum(penalties, (p) => p.amount);
    const penaltiesBy = (asAt: string) => sum(penalties.filter((p) => p.date <= asAt), (p) => p.amount);

    // Itemised receipts, plus any repayment the loan row reflects but no installment row explains
    // (loans recorded before per-payment tracking existed) — carried as a dated opening receipt.
    const itemised = [...(loan.installments || [])]
      .map((inst, k) => ({ date: dayKey(inst.date), amount: r2(Number(inst.amount) || 0), sourceId: inst.id || `${loan.dbId}-i${k}`, itemised: true, fromSavings: !!inst.fromSavings, payoutId: inst.payoutId ?? undefined }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.sourceId.localeCompare(b.sourceId));
    const itemisedTotal = sum(itemised, (x) => x.amount);
    const unitemised = r2(owedBase + penaltyTotal - systemOutstanding - itemisedTotal);
    const rawReceipts = unitemised > EPS
      ? [{ date, amount: unitemised, sourceId: `${loan.dbId}-bf`, itemised: false, fromSavings: false, payoutId: undefined }, ...itemised]
      : itemised;

    // Interest (at issue) and penalties (as charged) are already in the balance owed, so a receipt
    // just reduces it — it is never split between the amount lent, interest and penalties.
    let cumRepaid = 0;
    const receipts: LoanReceipt[] = rawReceipts.map((rc) => {
      cumRepaid = r2(cumRepaid + rc.amount);
      return { ...rc, balanceAfter: r2(owedBase + penaltiesBy(rc.date) - cumRepaid), voucher: "" };
    });

    return {
      loanNo: `LN-${pad(i + 1, 4)}`,
      dbId: loan.dbId,
      memberId: mr.dbId,
      memberName: mr.name,
      date,
      principal,
      interestRate: Number(loan.interestRate) || (principal > 0 ? r2((interest / principal) * 100) : 0),
      interest,
      totalPayable,
      bankCharge,
      termMonths,
      state: normaliseLoanState(loan.status),
      defaultedOn: loan.defaultedOn ? String(loan.defaultedOn).slice(0, 10) : null,
      systemOutstanding,
      receipts,
      maturityDate: loanDueDate(date, termMonths),
      penaltyPerMonth: r2(Number(loan.penaltyPerMonth) || 0),
      registersOverdueFrom: registersOverdueFrom(date, termMonths, loan.openingAsAt),
      penalties,
      penaltyTotal,
      paidInFullOn: paidInFullOn(r2(owedBase + penaltyTotal), date, rawReceipts),
      disbursementVoucher: "",
    };
  });
  const loanById = new Map(loans.map((l) => [l.dbId, l]));

  // ── Ledger entries
  const entries: LedgerEntry[] = [];
  const base = { loans: 0, interest: 0, penalty: 0, cashIn: 0, cashOut: 0 };

  for (const mr of members) {
    for (const c of mr.source.monthlyContributions) {
      const amount = r2(Number(c.amount) || 0);
      entries.push({
        ...base,
        date: dayKey(c.month),
        kind: "contribution",
        voucher: "",
        particulars: c.isOpening ? "Savings brought forward from the paper registers" : "Monthly contribution",
        sourceId: c.id || `${mr.dbId}-${dayKey(c.month)}-${amount}`,
        memberId: mr.dbId,
        memberName: mr.name,
        meetingId: c.meetingId ?? null,
        createdAt: c.createdAt,
        amount,
        cashIn: amount,
      });
    }
  }

  for (const loan of loans) {
    entries.push({
      ...base,
      date: loan.date,
      kind: "disbursement",
      voucher: "",
      particulars: `Loan ${loan.loanNo} disbursed`,
      sourceId: loan.dbId,
      memberId: loan.memberId,
      memberName: loan.memberName,
      loanNo: loan.loanNo,
      loanId: loan.dbId,
      amount: loan.principal,
      loans: loan.totalPayable,
      interest: loan.interest,
      cashOut: loan.principal,
    });
    if (loan.bankCharge > EPS) {
      entries.push({
        ...base,
        date: loan.date,
        kind: "bank_charge",
        voucher: "",
        particulars: `Bank charge on the withdrawal for loan ${loan.loanNo} - owed by the member`,
        sourceId: `${loan.dbId}-bank-charge`,
        memberId: loan.memberId,
        memberName: loan.memberName,
        loanNo: loan.loanNo,
        loanId: loan.dbId,
        amount: loan.bankCharge,
        loans: loan.bankCharge,
        cashOut: loan.bankCharge,
      });
    }
    for (const pen of loan.penalties) {
      entries.push({
        ...base,
        date: pen.date,
        kind: "penalty_charge",
        voucher: "",
        particulars: pen.month === 0
          ? `Late penalties brought forward from the paper registers - ${loan.loanNo}`
          : `Late payment penalty - month ${pen.month} past due - ${loan.loanNo}`,
        sourceId: `${loan.dbId}-p${pen.month}`,
        memberId: loan.memberId,
        memberName: loan.memberName,
        loanNo: loan.loanNo,
        loanId: loan.dbId,
        amount: pen.amount,
        loans: pen.amount,
        penalty: pen.amount,
      });
    }
    for (const rc of loan.receipts) {
      entries.push({
        ...base,
        date: rc.date,
        // A loan cleared from the savings of a member who left: off the loan and off their savings,
        // with no money moving.
        kind: rc.fromSavings ? "loan_offset" : "repayment",
        voucher: "",
        particulars: rc.fromSavings
          ? `Loan ${loan.loanNo} set off against savings on leaving MSO`
          : rc.itemised ? `Repayment - ${loan.loanNo}` : `Repayment b/f (not itemised) - ${loan.loanNo}`,
        sourceId: rc.sourceId,
        memberId: loan.memberId,
        memberName: loan.memberName,
        loanNo: loan.loanNo,
        loanId: loan.dbId,
        payoutId: rc.payoutId,
        amount: rc.amount,
        loans: rc.amount,
        cashIn: rc.fromSavings ? 0 : rc.amount,
      });
    }
  }

  // ── Members who left MSO: the year's absence charges so far, taken from their savings; then what
  // is left of their savings paid out by cheque (with the bank's charge on it), or received from them.
  // Loans set off against their savings are loan receipts (above).
  for (const mr of members) {
    for (const p of mr.source.payouts ?? []) {
      const date = dayKey(p.date);
      const line = { ...base, date, voucher: "", memberId: mr.dbId, memberName: mr.name, payoutId: p.id };
      const leaving = p.kind === "leaving";
      const charge = r2(Number(p.absenceCharge) || 0);
      if (charge > EPS) {
        const fine = Number(p.absenceFine) || 0;
        entries.push({
          ...line,
          kind: "leaving_charge",
          particulars: `Absence charges for ${p.absenceYear ?? date.slice(0, 4)} so far${p.absences && fine ? ` (${p.absences} x ${fine.toLocaleString("en-US")})` : ""} - left MSO`,
          sourceId: `${p.id}-absence`,
          amount: charge,
        });
      }
      const membership = r2(Number(p.membershipCharge) || 0);
      if (membership > EPS) {
        // Years only on settlements made when it was a rate for each year in MSO.
        const years = Number(p.membershipYears) || 0;
        const rate = Number(p.membershipRate) || 0;
        entries.push({
          ...line,
          kind: "membership_charge",
          particulars: !years ? "Leaving charge on leaving MSO - to the reserve fund" : `Leaving charge for ${years} year${years === 1 ? "" : "s"} in MSO${rate ? ` (${years} x ${rate.toLocaleString("en-US")})` : ""} - to the reserve fund`,
          detail: years ? `${years} year${years === 1 ? "" : "s"} in MSO` : "",
          sourceId: `${p.id}-membership`,
          amount: membership,
        });
      }
      const bank = r2(Number(p.bankCharge) || 0);
      if (bank > EPS) {
        entries.push({
          ...line,
          kind: "payout",
          particulars: "Bank charge on the payout cheque - from the member's savings",
          sourceId: `${p.id}-bank-charge`,
          amount: bank,
          cashOut: bank,
        });
      }
      const cheque = r2(Number(p.chequeAmount) || 0);
      if (Math.abs(cheque) > EPS) {
        const no = p.chequeNo ? ` (cheque no. ${p.chequeNo})` : "";
        entries.push({
          ...line,
          kind: "payout",
          particulars: cheque < 0
            ? `Received from the member${leaving ? " on leaving MSO" : ", who has left MSO"}`
            : leaving ? `Savings paid out on leaving MSO${no}` : `Balance paid out after leaving MSO${no}`,
          sourceId: p.id,
          amount: cheque,
          cashIn: cheque < 0 ? -cheque : 0,
          cashOut: cheque > 0 ? cheque : 0,
        });
      }
    }
  }

  for (const t of input.reserveTransactions) {
    const amount = r2(Number(t.amount) || 0);
    const date = dayKey(t.date);
    const detail = [t.donorName, t.notes].filter(Boolean).join(" - ");
    if (t.type === "expense") {
      entries.push({ ...base, date, kind: "expense", voucher: "", particulars: detail || KIND_LABELS.expense, detail, sourceId: t.id, amount, cashOut: amount });
    } else if (t.type === "profit_allocation" || (t.donorName || "").trim().toLowerCase() === LEGACY_RESERVE_SHARE) {
      const yearEnd = (t.donorName || "").trim().toLowerCase() === YEAR_END_SOURCE;
      entries.push({ ...base, date, kind: "profit_reserve", voucher: "", particulars: yearEnd && t.notes ? t.notes : "Reserve share of bank profit", detail, sourceId: t.id, amount });
    } else if (t.type === "registration_fee") {
      // The name is the member's as it is now (OrganizationContext), so the books follow a renamed member.
      const mr = t.memberId ? memberById.get(t.memberId) : undefined;
      entries.push({ ...base, date, kind: "registration_fee", voucher: "", particulars: "Registration fee on joining MSO", detail: mr?.name ?? t.donorName ?? "", sourceId: t.id, memberId: t.memberId, memberName: mr?.name ?? t.donorName, amount, cashIn: amount });
    } else if (t.type === "documentation_fee") {
      const mr = t.memberId ? memberById.get(t.memberId) : undefined;
      const loan = t.loanId ? loanById.get(t.loanId) : undefined;
      entries.push({ ...base, date, kind: "documentation_fee", voucher: "", particulars: `Documentation fee on loan${loan ? ` ${loan.loanNo}` : ""}`, detail: mr?.name ?? t.donorName ?? "", sourceId: t.id, memberId: t.memberId, memberName: mr?.name ?? t.donorName, loanNo: loan?.loanNo, loanId: t.loanId, amount, cashIn: amount });
    } else if (t.type === "membership_charge") {
      // Posted from its settlement (above), with the member's savings; this row is the reserve fund's copy.
      continue;
    } else if (t.type === "opening") {
      entries.push({ ...base, date, kind: "donation", voucher: "", particulars: "Reserve balance brought forward from the paper registers", detail: "", sourceId: t.id, amount, cashIn: amount });
    } else {
      entries.push({ ...base, date, kind: "donation", voucher: "", particulars: detail || KIND_LABELS.donation, detail, sourceId: t.id, amount, cashIn: amount });
    }
  }

  const distributions = [...input.profitDistributions]
    .sort((a, b) => dayKey(a.date).localeCompare(dayKey(b.date)) || a.id.localeCompare(b.id))
    .map((d, i) => ({ ...d, voucher: `JV-${pad(i + 1, 4)}` }));

  for (const d of distributions) {
    // Only the bank's profit is new money. A year-end distribution's loan interest and penalties
    // were taken to income when charged and collected with the repayments, so sharing them out
    // draws on the accumulated surplus. Earlier distributions were bank profit only.
    // When the bank profit came from the recorded entries, it was counted on the day the bank
    // credited it (below), so the AGM moves no money.
    const bankProfit = r2(Number(d.profitYear ? d.bankProfit : d.totalProfit) || 0);
    if ((bankProfit > EPS || !d.profitYear) && !d.bankProfitRecorded) {
      entries.push({
        ...base,
        date: dayKey(d.date),
        kind: "bank_profit",
        voucher: "",
        particulars: d.profitYear
          ? `Bank profit for ${d.profitYear} - distributed under ${d.voucher}`
          : `Bank profit on funds held in the account - distributed under ${d.voucher}`,
        sourceId: `${d.id}-bank`,
        amount: bankProfit,
        cashIn: bankProfit,
      });
    }
    // Each member's dividend is credited in full, and their absence charges for the year are taken
    // from their savings on the same day: two lines of the member's account, both under the
    // distribution's journal voucher, which together are what their savings changed by.
    for (const a of d.memberAllocations) {
      const mr = memberById.get(a.memberId);
      const net = r2(Number(a.amount) || 0);
      const charge = r2(Number(a.absencePenalty) || 0);
      const line = { ...base, date: dayKey(d.date), kind: "profit_member" as const, voucher: d.voucher, memberId: a.memberId, memberName: mr?.name ?? a.memberName };
      entries.push({
        ...line,
        particulars: d.profitYear ? `Dividend for ${d.profitYear} - ${d.voucher}` : `Share of bank profit - ${d.voucher}`,
        sourceId: `${d.id}-${a.memberId}`,
        amount: charge > EPS ? r2(net + charge) : net,
      });
      if (charge > EPS) {
        const absences = Number(a.absences) || 0;
        const fine = Number(d.absenceFine) || 0;
        entries.push({
          ...line,
          particulars: `Absence charges for ${d.profitYear ?? dayKey(d.date).slice(0, 4)}${absences && fine ? ` (${absences} x ${fine.toLocaleString("en-US")})` : ""} - ${d.voucher}`,
          sourceId: `${d.id}-${a.memberId}-absence`,
          amount: -charge,
        });
      }
    }
  }

  // ── The bank's profit, counted when the bank credited it; shared out at the following July AGM.
  for (const b of input.bankProfits ?? []) {
    const amount = r2(Number(b.amount) || 0);
    if (amount <= EPS) continue;
    entries.push({
      ...base,
      date: dayKey(b.creditedOn),
      kind: "bank_profit",
      voucher: "",
      particulars: b.isOpening
        ? `Bank profit for ${b.profitYear} - from the paper registers, not yet shared`
        : `Bank profit for ${b.profitYear} - credited by the bank`,
      sourceId: `bp-${b.id}`,
      amount,
      cashIn: amount,
    });
  }

  // ── The bank's own charges on the account (SMS alerts, cheque books), counted when the bank took
  // them; they come off the profit of their year at the following July AGM.
  for (const c of input.accountCharges ?? []) {
    const amount = r2(Number(c.amount) || 0);
    if (amount <= EPS) continue;
    entries.push({
      ...base,
      date: dayKey(c.chargedOn),
      kind: "account_charge",
      voucher: "",
      particulars: `${c.kind === "sms" ? "SMS alert charges" : c.kind === "other" ? `Miscellaneous charges${c.description ? ` (${c.description})` : ""}` : "Cheque book charge"} - taken by the bank, off the ${c.profitYear} profit`,
      sourceId: `ac-${c.id}`,
      amount,
      cashOut: amount,
    });
  }

  // ── Loan interest and penalties the registers collected in their last year, not yet shared: the
  // money is in the bank at the cut-over and is part of that year's profit.
  const op = input.openingProfit;
  const opCollected = op ? r2((Number(op.interest) || 0) + (Number(op.penalties) || 0)) : 0;
  if (op && opCollected > EPS) {
    entries.push({
      ...base,
      date: dayKey(op.asAt),
      kind: "opening_profit",
      voucher: "",
      particulars: `Loan interest and penalties collected in ${op.year} - from the paper registers, not yet shared`,
      sourceId: "opening-profit",
      amount: opCollected,
      cashIn: opCollected,
    });
  }

  entries.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      memberOrder(a.memberId, b.memberId) ||
      (a.loanNo || "").localeCompare(b.loanNo || "") ||
      a.sourceId.localeCompare(b.sourceId),
  );

  // ── Voucher numbering: receipt (RV), payment (PV) and journal (JV) series in date order.
  let rv = 0;
  let pv = 0;
  let jv = distributions.length;
  const jvByDate = new Map(distributions.map((d) => [dayKey(d.date), d.voucher]));
  // One journal voucher for each settlement's charges and loans set off.
  const jvByPayout = new Map<string, string>();
  for (const e of entries) {
    if (e.kind === "profit_member") continue;
    if (e.kind === "leaving_charge" || e.kind === "membership_charge" || e.kind === "loan_offset") {
      const id = e.payoutId ?? e.sourceId;
      if (!jvByPayout.has(id)) jvByPayout.set(id, `JV-${pad(++jv, 4)}`);
      e.voucher = jvByPayout.get(id) as string;
      continue;
    }
    // A penalty charge moves no cash; like the interest charged at issue, it is referenced by its loan number.
    if (e.kind === "penalty_charge") e.voucher = e.loanNo ?? "";
    else if (e.kind === "profit_reserve") e.voucher = jvByDate.get(e.date) ?? `JV-${pad(++jv, 4)}`;
    else if (e.cashIn > 0 || e.kind === "contribution" || e.kind === "repayment" || e.kind === "donation") e.voucher = `RV-${pad(++rv, 5)}`;
    else e.voucher = `PV-${pad(++pv, 5)}`;
  }
  for (const loan of loans) {
    loan.disbursementVoucher = entries.find((e) => e.kind === "disbursement" && e.loanId === loan.dbId)?.voucher ?? "";
    for (const rc of loan.receipts) {
      rc.voucher = entries.find((e) => (e.kind === "repayment" || e.kind === "loan_offset") && e.sourceId === rc.sourceId)?.voucher ?? "";
    }
  }

  // ── Meetings, attendance and meeting-linked collections
  const attendanceByMeeting = new Map<string, { present: number; absent: number; leave: number; out: number }>();
  for (const mr of members) {
    for (const a of mr.source.attendance) {
      if (!a.meetingId) continue;
      const agg = attendanceByMeeting.get(a.meetingId) ?? { present: 0, absent: 0, leave: 0, out: 0 };
      if (a.present) agg.present++;
      else if (a.outOfStation) agg.out++;
      else if (a.onLeave) agg.leave++;
      else agg.absent++;
      attendanceByMeeting.set(a.meetingId, agg);
    }
  }
  const meetings: MeetingRecord[] = [...input.meetings]
    .filter((m) => m.dbId)
    .map((m) => {
      const att = attendanceByMeeting.get(m.dbId);
      const linked = entries.filter((e) => e.kind === "contribution" && e.meetingId === m.dbId);
      return {
        dbId: m.dbId,
        date: dayKey(m.date),
        agenda: m.agenda || "",
        decisions: m.decisions || "",
        present: att?.present ?? 0,
        absent: att?.absent ?? 0,
        leave: att?.leave ?? 0,
        out: att?.out ?? 0,
        recorded: !!att,
        collections: sum(linked, (e) => e.amount),
        contributionCount: linked.length,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  // ── Helpers over the ledger
  const upTo = (asAt: string | null) => (asAt === null ? [] : entries.filter((e) => e.date <= asAt));

  const loanPositionAt = (loan: LoanRecord, asAt: string): LoanPosition | null => {
    if (loan.date > asAt) return null;
    const received = loan.receipts.filter((r) => r.date <= asAt);
    const repaid = sum(received, (r) => r.amount);
    const penaltiesCharged = sum(loan.penalties.filter((p) => p.date <= asAt), (p) => p.amount);
    const outstanding = r2(Math.max(0, loan.totalPayable + loan.bankCharge + penaltiesCharged - repaid));
    // Interest and penalties are received together, when the loan is repaid in full.
    const paidInFull = loan.paidInFullOn !== null && loan.paidInFullOn <= asAt;
    const interestReceived = paidInFull ? loan.interest : 0;
    const penaltyReceived = paidInFull ? penaltiesCharged : 0;

    // There is no instalment plan: nothing is overdue until the loan's due date has passed.
    const pastDue = asAt > loan.maturityDate && outstanding > EPS;
    const daysPastDue = pastDue ? differenceInCalendarDays(parseDay(asAt), parseDay(loan.maturityDate)) : 0;
    const arrears = pastDue ? outstanding : 0;
    const state: LoanState = outstanding <= EPS ? "paid" : defaultedBy(loan, asAt) ? "defaulted" : "active";

    let bucket: AgingBucket | null = null;
    if (state === "defaulted") bucket = "defaulted";
    else if (state === "active") {
      bucket = daysPastDue <= 0 ? "current" : daysPastDue <= 30 ? "1-30" : daysPastDue <= 60 ? "31-60" : daysPastDue <= 90 ? "61-90" : "90+";
    }

    return {
      loan,
      asAt,
      repaid,
      outstanding,
      interestReceived,
      interestOutstanding: r2(loan.interest - interestReceived),
      penaltiesCharged,
      penaltyReceived,
      penaltyOutstanding: r2(penaltiesCharged - penaltyReceived),
      arrears,
      daysPastDue,
      state,
      bucket,
    };
  };

  const allowanceAt = (asAt: string | null) => {
    if (asAt === null) return 0;
    return sum(
      loans.filter((l) => defaultedBy(l, asAt)),
      (l) => loanPositionAt(l, asAt)?.outstanding ?? 0,
    );
  };

  const balancesAt = (asAt: string | null): Balances => {
    const es = upTo(asAt);
    const of = (k: EntryKind, pick: (e: LedgerEntry) => number = (e) => e.amount) => sum(es.filter((e) => e.kind === k), pick);
    const cash = r2(sum(es, (e) => e.cashIn) - sum(es, (e) => e.cashOut));
    const loansReceivable = r2(of("disbursement", (e) => e.loans) + of("bank_charge", (e) => e.loans) + of("penalty_charge", (e) => e.loans) - of("repayment", (e) => e.loans) - of("loan_offset", (e) => e.loans));
    const allowance = allowanceAt(asAt);
    const netLoans = r2(loansReceivable - allowance);
    const savings = sum(es, savingsEffect);
    const reserve = r2(of("donation") + of("registration_fee") + of("documentation_fee") + of("membership_charge") + of("profit_reserve") - of("expense"));
    const surplus = r2(of("disbursement", (e) => e.interest) + of("penalty_charge", (e) => e.penalty) + of("bank_profit") + of("opening_profit") + of("leaving_charge") - of("account_charge") - of("profit_member") - of("profit_reserve") - allowance);
    const totalAssets = r2(cash + netLoans);
    const totalFunds = r2(savings + reserve + surplus);
    return { asAt, cash, loansReceivable, allowance, netLoans, totalAssets, savings, reserve, surplus, totalFunds, difference: r2(totalAssets - totalFunds) };
  };

  const movements = (period: ReportPeriod): Movements => {
    const es = entries.filter((e) => inPeriod(e.date, period));
    const of = (k: EntryKind, pick: (e: LedgerEntry) => number = (e) => e.amount) => sum(es.filter((e) => e.kind === k), pick);
    const paidInPeriod = loans.filter((l) => l.paidInFullOn !== null && inPeriod(l.paidInFullOn, period));
    return {
      contributions: of("contribution"),
      disbursements: of("disbursement"),
      bankCharges: of("bank_charge"),
      accountCharges: of("account_charge"),
      repayments: of("repayment"),
      loanOffsets: of("loan_offset"),
      leavingCharges: of("leaving_charge"),
      membershipCharges: of("membership_charge"),
      paidOut: of("payout"),
      interestIncome: of("disbursement", (e) => e.interest),
      penaltyIncome: of("penalty_charge", (e) => e.penalty),
      interestReceived: sum(paidInPeriod, (l) => l.interest),
      penaltiesReceived: sum(paidInPeriod, (l) => l.penaltyTotal),
      donations: of("donation"),
      registrationFees: of("registration_fee"),
      documentationFees: of("documentation_fee"),
      expenses: of("expense"),
      bankProfit: of("bank_profit"),
      openingProfit: of("opening_profit"),
      profitToMembers: of("profit_member"),
      profitToReserve: of("profit_reserve"),
      impairment: r2(allowanceAt(period.to) - allowanceAt(openingDate(period))),
      cashIn: sum(es, (e) => e.cashIn),
      cashOut: sum(es, (e) => e.cashOut),
    };
  };

  const memberSavingsAt = (memberId: string, asAt: string | null) =>
    sum(upTo(asAt).filter((e) => e.memberId === memberId), savingsEffect);

  const memberLoanOwedAt = (memberId: string, asAt: string | null) =>
    asAt === null ? 0 : sum(loans.filter((l) => l.memberId === memberId), (l) => loanPositionAt(l, asAt)?.outstanding ?? 0);

  const controls = (asAt: string): ControlCheck[] => {
    const check = (label: string, expected: number, actual: number, note?: string, tolerance = 0.005): ControlCheck => {
      const difference = r2(actual - expected);
      return { label, expected: r2(expected), actual: r2(actual), difference, ok: Math.abs(difference) <= tolerance + 1e-9, note };
    };
    const current = asAt >= todayKey();
    const out: ControlCheck[] = [];
    const bs = balancesAt(asAt);
    out.push(check("Total assets agree with total funds", bs.totalFunds, bs.totalAssets));
    if (current) {
      out.push(
        check(
          "Members' savings: ledger vs. member master balances",
          bs.savings,
          sum(members, (m) => m.masterBalance),
          "Master balance is members.total_budget; a difference means a balance was edited outside the contribution/profit workflows.",
        ),
      );
      const ledgerOwed = (l: LoanRecord) => r2(l.totalPayable + l.bankCharge + l.penaltyTotal - sum(l.receipts, (r) => r.amount));
      const mismatched = loans.filter((l) => Math.abs(ledgerOwed(l) - l.systemOutstanding) >= 0.01);
      out.push(
        check(
          "Loan balances: repayment ledger vs. stored remaining amount",
          sum(loans, (l) => l.systemOutstanding),
          sum(loans, ledgerOwed),
          mismatched.length ? `Differences on ${mismatched.map((l) => l.loanNo).join(", ")}.` : undefined,
        ),
      );
    }
    // Leaving charges are posted from the settlements; the reserve fund's own rows (the Reserve page,
    // and the balance an expense is checked against) must hold the same amounts.
    const chargesPosted = sum(entries.filter((e) => e.kind === "membership_charge" && e.date <= asAt), (e) => e.amount);
    const chargesInFund = sum(input.reserveTransactions.filter((t) => t.type === "membership_charge" && dayKey(t.date) <= asAt), (t) => r2(Number(t.amount) || 0));
    if (chargesPosted > EPS || chargesInFund > EPS) {
      out.push(
        check(
          "Leaving charges: settlements vs. reserve fund entries",
          chargesPosted,
          chargesInFund,
          "Each settlement's leaving charge has one reserve fund entry; a difference means one is missing or was changed outside the settlement.",
        ),
      );
    }
    const distUpTo = distributions.filter((d) => dayKey(d.date) <= asAt);
    if (distUpTo.length) {
      out.push(
        check(
          "Reserve share of the year's profit: distributions vs. reserve ledger",
          sum(distUpTo, (d) => d.reserveAllocation),
          sum(entries.filter((e) => e.kind === "profit_reserve" && e.date <= asAt), (e) => e.amount),
          "A shortfall indicates a distribution whose reserve posting was not recorded.",
        ),
      );
      out.push(
        check(
          "Members' share of the year's profit: declared vs. credited",
          // Each member's savings are credited with their dividend less their absence charges.
          sum(distUpTo, (d) => d.totalProfit - d.reserveAllocation - (Number(d.absencePenalties) || 0)),
          sum(distUpTo, (d) => sum(d.memberAllocations, (a) => a.amount)),
          "Small differences arise from rounding each member's share to the nearest paisa.",
          // each share may round by up to half a paisa
          0.005 * Math.max(1, sum(distUpTo, (d) => d.memberAllocations.length)),
        ),
      );
    }
    return out;
  };

  const attendanceSummary = (period: ReportPeriod): AttendanceSummaryRow[] => {
    const held = meetings.filter((m) => m.recorded && inPeriod(m.date, period));
    return members.map((mr) => {
      // From joining until leaving MSO.
      const eligibleMeetings = held.filter((m) => m.date >= mr.joinDate && (!mr.leftOn || m.date <= mr.leftOn));
      const ids = new Set(eligibleMeetings.map((m) => m.dbId));
      const marked = mr.source.attendance.filter((a) => a.meetingId && ids.has(a.meetingId));
      const present = marked.filter((a) => a.present).length;
      const out = marked.filter((a) => !a.present && a.outOfStation).length;
      const leave = marked.filter((a) => !a.present && !a.outOfStation && a.onLeave).length;
      const eligible = eligibleMeetings.length;
      const counted = eligible - leave - out;
      return { member: mr, eligible, present, absent: counted - present, leave, out, rate: counted ? present / counted : null };
    });
  };

  // The app shares a distribution by each member's contributions on record at the moment it
  // was made. Rebuild that from record timestamps (falling back to contribution dates), and
  // only return it if it reproduces the stored ratios, so the statement never shows a basis
  // that differs from what was actually used.
  const distributionBasis = (distributionId: string): DistributionBasis | null => {
    const d = distributions.find((x) => x.id === distributionId);
    if (!d || !d.memberAllocations.length) return null;
    // Year-end distributions store the savings each share was based on.
    if (d.memberAllocations.every((a) => a.savingsBasis !== undefined && a.savingsBasis !== null)) {
      const byMember = new Map(d.memberAllocations.map((a) => [a.memberId, r2(Number(a.savingsBasis) || 0)]));
      return { byMember, total: r2([...byMember.values()].reduce((s, v) => s + v, 0)) };
    }
    const cutoff = d.createdAt ? toEpoch(d.createdAt) : NaN;
    const counted = (e: LedgerEntry) =>
      e.createdAt && !Number.isNaN(cutoff) ? toEpoch(e.createdAt) <= cutoff : e.date <= dayKey(d.date);
    const byMember = new Map<string, number>();
    for (const e of entries) {
      if (e.kind !== "contribution" || !e.memberId || !counted(e)) continue;
      byMember.set(e.memberId, r2((byMember.get(e.memberId) ?? 0) + e.amount));
    }
    const total = r2([...byMember.values()].reduce((s, v) => s + v, 0));
    if (total <= 0) return null;
    const allocated = new Set(d.memberAllocations.map((a) => a.memberId));
    const matches =
      d.memberAllocations.every((a) => Math.abs((byMember.get(a.memberId) ?? 0) / total - Number(a.ratio)) < 0.0001) &&
      [...byMember.keys()].every((id) => allocated.has(id));
    return matches ? { byMember, total } : null;
  };

  const dates = entries.map((e) => e.date);
  return {
    members,
    memberById,
    memberOrder,
    loans,
    loanById,
    entries,
    distributions,
    meetings,
    openingProfit: input.openingProfit ?? null,
    firstActivity: dates.length ? dates[0] : null,
    balancesAt,
    movements,
    allowanceAt,
    loanPositionAt,
    memberSavingsAt,
    memberLoanOwedAt,
    controls,
    attendanceSummary,
    distributionBasis,
  };
}

export const entriesInPeriod = (books: Books, period: ReportPeriod) => books.entries.filter((e) => inPeriod(e.date, period));

export { inPeriod };
