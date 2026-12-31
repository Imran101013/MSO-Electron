import { differenceInCalendarDays, differenceInMonths, differenceInYears, format } from "date-fns";
import { dbQuery } from "@/lib/db";
import { parseLocalDate, syncLoanPenalties } from "@/hooks/useLoans";
import { dueIn, loanDueDate } from "@/utils/loanPenalty";
import { loanIncome, type LoanIncome } from "@/utils/loanInterest";
import type { DbMember } from "@/hooks/useMembers";
import { attendanceStatus, type AttendanceStatus } from "@/hooks/useAttendance";
import type { Settings } from "@/contexts/SettingsContext";
import { dividendOf } from "@/utils/accounting";
import { toMemberPayout, type DbMemberPayout } from "@/hooks/useMemberPayouts";
import type { MemberPayout } from "@/contexts/OrganizationContext";
import { figureBlock, footer, heading, letterhead } from "@/utils/whatsappFormat";

export type LoanState = "Active" | "Overdue" | "Paid" | "Defaulted";

export interface MemberLoan {
  id: string;
  date: string;
  principal: number;
  interestRate: number;
  totalPayable: number;
  /** The bank's charge on the withdrawal, repaid with the loan (no interest on it). */
  bankCharge: number;
  /** Paid when the loan was issued, into the reserve fund; not in the balance. */
  documentationFee: number;
  repaid: number;
  remaining: number;
  termMonths: number;
  /** Its duration after issue. */
  dueDate: string;
  penaltyPerMonth: number;
  /** Late penalties charged so far (included in `remaining`). */
  penaltyTotal: number;
  state: LoanState;
  /** The day the committee marked it defaulted (null if it hasn't been). */
  defaultedOn: string | null;
  /** Everything owed once the due date has passed; 0 before it. */
  arrears: number;
  /** Days since the due date. */
  daysOverdue: number;
  /** Until the due date, for an active loan: "5 months left" (there is no instalment plan). */
  timeLeft: string | null;
  /** fromSavings: set off against the member's savings when they left MSO. */
  repayments: { date: string; amount: number; fromSavings: boolean }[];
  /** Interest and late penalties: charged, received, outstanding. */
  income: LoanIncome;
}

export interface SavingsEntry {
  date: string;
  /** "opening": the savings balance brought forward from the paper registers at the cut-over;
   * "absence": the year's absence charges, taken from savings at the AGM (a negative amount).
   * On leaving MSO (utils/settlement.ts), all negative except a payout received from the member:
   * "leaving-charge": the absence charges for the year so far; "membership-charge": the leaving
   * charge, to the reserve fund; "loan-offset": loans set off;
   * "bank-charge": the bank's charge on the cheque; "payout": the cheque (positive: received). */
  kind: "contribution" | "profit" | "absence" | "opening" | "leaving-charge" | "membership-charge" | "loan-offset" | "bank-charge" | "payout";
  amount: number;
  /** The profit year, on "profit" and "absence" entries from a year-end distribution. */
  year?: number | null;
  /** The years in MSO charged, on a "membership-charge" entry made when it was a rate per year. */
  years?: number;
  /** Attendance at the meeting the contribution was collected in (null when not recorded / not a meeting). */
  attendance: AttendanceStatus | null;
  /** Balance after this entry. */
  balance: number;
}

/** Everything shown in the Member Details dialog, loaded fresh from the database. */
export interface MemberRecord {
  member: DbMember;
  savingsBalance: number;
  contributionsTotal: number;
  /** Dividends credited, in full. */
  profitTotal: number;
  /** Absence charges taken from savings at the AGMs, and on leaving MSO. */
  absenceChargesTotal: number;
  /** On leaving MSO: the leaving charge, to the reserve fund. */
  leavingChargeTotal: number;
  /** On leaving MSO and after: loans set off against savings. */
  loanOffsetTotal: number;
  /** Paid out to the member by cheque, less any received from them. */
  paidOutTotal: number;
  /** The bank's charges on those cheques, taken from the member's money. */
  bankChargesTotal: number;
  /** The day the member left MSO (null while a member). */
  leftOn: string | null;
  /** The registration fee they paid on joining, into the reserve fund (null: none, e.g. a member from the paper registers). */
  registrationFee: { amount: number; date: string } | null;
  /** Their settlement on leaving and any balance paid out after, oldest first. */
  payouts: MemberPayout[];
  /** Newest first. */
  savings: SavingsEntry[];
  /** The latest year distributed at an AGM (null: none yet); later years are open (lib/openYears.ts). */
  settledYear: number | null;
  /** The member's most recent dividend, as saved with its distribution (null if none yet). */
  lastDividend: { amount: number; date: string; year: number | null; ratio: number | null } | null;
  /** Newest first. */
  loans: MemberLoan[];
  loanOutstanding: number;
  openLoans: number;
  /** Meetings (since the member joined) with attendance recorded, and how many they attended. */
  attended: number;
  /** Not counting the meetings they were on leave for (excused) or out of station. */
  recordedMeetings: number;
  onLeaveMeetings: number;
  outMeetings: number;
  /** The meetings with attendance recorded that they were not present at, oldest first. */
  missed: { date: string; status: Exclude<AttendanceStatus, "present"> }[];
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const todayKey = () => format(new Date(), "yyyy-MM-dd");

export async function getMemberRecord(memberId: string): Promise<MemberRecord> {
  await syncLoanPenalties();
  const [memberRows, contributions, profits, loans, installments, meetings, payoutRows, [settled], [fee]] = await Promise.all([
    dbQuery<DbMember>("SELECT * FROM public.members WHERE id = $1", [memberId]),
    dbQuery<{ amount: number; contribution_date: string; present: boolean | null; on_leave: boolean | null; out_of_station: boolean | null; created_at: string; is_opening: boolean }>(
      `SELECT c.amount, c.contribution_date::text AS contribution_date, a.present, a.on_leave, a.out_of_station, c.created_at::text AS created_at, c.is_opening
       FROM public.monthly_contributions c
       LEFT JOIN public.attendance a ON a.meeting_id = c.meeting_id AND a.member_id = c.member_id
       WHERE c.member_id = $1`,
      [memberId],
    ),
    dbQuery<{ amount: number; gross_amount: number | null; absence_penalty: number | null; distribution_date: string; ratio: number | null; profit_year: number | null }>(
      `SELECT a.amount, a.gross_amount, a.absence_penalty, d.distribution_date::text AS distribution_date, a.ratio, d.profit_year FROM public.profit_allocations a
       JOIN public.profit_distributions d ON d.id = a.distribution_id WHERE a.member_id = $1
       ORDER BY d.distribution_date, d.created_at`,
      [memberId],
    ),
    dbQuery<{ id: string; loan_date: string; amount: number; interest_rate: number; total_payable: number; bank_charge: number; remaining_amount: number; term_months: number; penalty_per_month: number; penalty_total: number; documentation_fee: number; status: string; defaulted_on: string | null }>(
      `SELECT l.id, l.loan_date::text AS loan_date, l.amount, l.interest_rate, l.total_payable, l.bank_charge, l.remaining_amount, l.term_months, l.penalty_per_month,
              COALESCE((SELECT SUM(p.amount) FROM public.loan_penalties p WHERE p.loan_id = l.id), 0) AS penalty_total,
              COALESCE((SELECT SUM(r.amount) FROM public.reserve_transactions r WHERE r.loan_id = l.id AND r.transaction_type = 'documentation_fee'), 0) AS documentation_fee, l.status, l.defaulted_on::text AS defaulted_on
       FROM public.loans l WHERE l.member_id = $1 ORDER BY l.loan_date DESC, l.created_at DESC`,
      [memberId],
    ),
    dbQuery<{ loan_id: string; amount: number; payment_date: string; from_savings: boolean }>(
      `SELECT i.loan_id, i.amount, i.payment_date::text AS payment_date, i.from_savings FROM public.loan_installments i
       JOIN public.loans l ON l.id = i.loan_id WHERE l.member_id = $1 ORDER BY i.payment_date, i.created_at`,
      [memberId],
    ),
    dbQuery<{ meeting_date: string; present: boolean | null; on_leave: boolean | null; out_of_station: boolean | null }>(
      `SELECT mt.meeting_date::text AS meeting_date, a.present, a.on_leave, a.out_of_station FROM public.meetings mt
       JOIN public.members m ON m.id = $1
       LEFT JOIN public.attendance a ON a.meeting_id = mt.id AND a.member_id = m.id
       WHERE (mt.meeting_date >= m.join_date AND (m.left_on IS NULL OR mt.meeting_date <= m.left_on)) OR a.id IS NOT NULL
       ORDER BY mt.meeting_date`,
      [memberId],
    ),
    dbQuery<DbMemberPayout>(
      "SELECT p.*, p.payout_date::text AS payout_date FROM public.member_payouts p WHERE p.member_id = $1 ORDER BY p.payout_date, p.created_at",
      [memberId],
    ),
    dbQuery<{ y: number | null }>("SELECT MAX(profit_year)::int AS y FROM public.profit_distributions"),
    dbQuery<{ amount: number; date: string }>(
      "SELECT amount, transaction_date::text AS date FROM public.reserve_transactions WHERE member_id = $1 AND transaction_type = 'registration_fee'",
      [memberId],
    ),
  ]);
  const payouts = payoutRows.map(toMemberPayout);

  const member = memberRows[0];
  if (!member) throw new Error("Member not found");

  // Savings account: contributions, dividends and the absence charges taken with them, oldest first
  // for the running balance.
  const dividends = profits.map((p) => ({ ...p, dividend: dividendOf({ amount: p.amount, grossAmount: p.gross_amount, absencePenalty: p.absence_penalty }), charge: r2(Number(p.absence_penalty) || 0) }));
  const entries = [
    ...contributions.map((c) => ({ date: c.contribution_date, kind: c.is_opening ? ("opening" as const) : ("contribution" as const), amount: Number(c.amount), attendance: c.present === null ? null : attendanceStatus({ present: c.present, on_leave: c.on_leave, out_of_station: c.out_of_station }), order: c.is_opening ? "" : c.created_at })),
    ...dividends.map((p) => ({ date: p.distribution_date, kind: "profit" as const, amount: p.dividend, attendance: null, year: p.profit_year, order: "~" })),
    ...dividends
      .filter((p) => p.charge > 0.005)
      .map((p) => ({ date: p.distribution_date, kind: "absence" as const, amount: -p.charge, attendance: null, year: p.profit_year, order: "~~" })),
    // A settlement: the charges (absences, then the leaving charge), the loans set off and the bank charge, then the cheque.
    ...payouts.flatMap((p) => [
      ...(p.absenceCharge > 0.005 ? [{ date: p.date, kind: "leaving-charge" as const, amount: -p.absenceCharge, attendance: null, year: p.absenceYear, order: `~~~${p.createdAt}1` }] : []),
      ...(p.membershipCharge > 0.005 ? [{ date: p.date, kind: "membership-charge" as const, amount: -p.membershipCharge, attendance: null, years: p.membershipYears, order: `~~~${p.createdAt}1m` }] : []),
      ...(p.loanOffset > 0.005 ? [{ date: p.date, kind: "loan-offset" as const, amount: -p.loanOffset, attendance: null, order: `~~~${p.createdAt}2` }] : []),
      ...(p.bankCharge > 0.005 ? [{ date: p.date, kind: "bank-charge" as const, amount: -p.bankCharge, attendance: null, order: `~~~${p.createdAt}3` }] : []),
      ...(Math.abs(p.chequeAmount) > 0.005 ? [{ date: p.date, kind: "payout" as const, amount: -p.chequeAmount, attendance: null, order: `~~~${p.createdAt}4` }] : []),
    ]),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.order.localeCompare(b.order));
  let running = 0;
  const savings: SavingsEntry[] = entries.map((e) => {
    running = r2(running + e.amount);
    return { date: e.date, kind: e.kind, amount: e.amount, attendance: e.attendance, year: "year" in e ? e.year : undefined, years: "years" in e ? e.years : undefined, balance: running };
  });
  const contributionsTotal = r2(contributions.reduce((s, c) => s + Number(c.amount), 0));
  const profitTotal = r2(dividends.reduce((s, p) => s + p.dividend, 0));
  const absenceChargesTotal = r2(dividends.reduce((s, p) => s + p.charge, 0) + payouts.reduce((s, p) => s + p.absenceCharge, 0));
  const leavingChargeTotal = r2(payouts.reduce((s, p) => s + p.membershipCharge, 0));
  const loanOffsetTotal = r2(payouts.reduce((s, p) => s + p.loanOffset, 0));
  const paidOutTotal = r2(payouts.reduce((s, p) => s + p.chequeAmount, 0));
  const bankChargesTotal = r2(payouts.reduce((s, p) => s + p.bankCharge, 0));

  const today = todayKey();
  const memberLoans: MemberLoan[] = loans.map((l) => {
    const totalPayable = Number(l.total_payable) || Number(l.amount);
    const bankCharge = r2(Number(l.bank_charge) || 0);
    const penaltyTotal = r2(Number(l.penalty_total) || 0);
    const remaining = Math.max(0, r2(Number(l.remaining_amount)));
    const repayments = installments.filter((i) => i.loan_id === l.id).map((i) => ({ date: i.payment_date, amount: Number(i.amount), fromSavings: !!i.from_savings }));
    const dueDate = loanDueDate(l.loan_date, l.term_months);
    // There is no instalment plan: a loan is repaid in any amounts, and only the due date makes it overdue.
    const pastDue = dueDate < today;
    const status = String(l.status).toLowerCase();
    const state: LoanState =
      status === "defaulted" ? "Defaulted" : remaining <= 0.005 || status === "paid" ? "Paid" : pastDue ? "Overdue" : "Active";
    return {
      id: l.id,
      date: l.loan_date,
      principal: Number(l.amount),
      interestRate: Number(l.interest_rate) || 0,
      totalPayable,
      bankCharge,
      documentationFee: r2(Number(l.documentation_fee) || 0),
      repaid: r2(totalPayable + bankCharge + penaltyTotal - remaining),
      remaining,
      termMonths: l.term_months,
      dueDate,
      penaltyPerMonth: Number(l.penalty_per_month) || 0,
      penaltyTotal,
      state,
      defaultedOn: l.defaulted_on ? l.defaulted_on.slice(0, 10) : null,
      arrears: state === "Paid" || !pastDue ? 0 : remaining,
      daysOverdue: state === "Paid" || !pastDue ? 0 : differenceInCalendarDays(parseLocalDate(today), parseLocalDate(dueDate)),
      timeLeft: state === "Active" ? dueIn(dueDate, today).text : null,
      repayments,
      income: loanIncome({ loanDate: l.loan_date, amount: Number(l.amount), totalPayable, bankCharge, remaining, penaltiesCharged: penaltyTotal, payments: repayments }),
    };
  });

  const recorded = meetings.filter((m) => m.present !== null);
  const out = recorded.filter((m) => !m.present && m.out_of_station).length;
  const onLeave = recorded.filter((m) => !m.present && !m.out_of_station && m.on_leave).length;
  const last = dividends[dividends.length - 1];

  return {
    member,
    savingsBalance: r2(Number(member.total_budget) || 0),
    contributionsTotal,
    profitTotal,
    absenceChargesTotal,
    leavingChargeTotal,
    loanOffsetTotal,
    paidOutTotal,
    bankChargesTotal,
    leftOn: member.left_on ? String(member.left_on).slice(0, 10) : null,
    registrationFee: fee ? { amount: r2(Number(fee.amount) || 0), date: fee.date.slice(0, 10) } : null,
    payouts,
    savings: savings.reverse(),
    settledYear: settled?.y == null ? null : Number(settled.y),
    lastDividend: last
      ? { amount: last.dividend, date: last.distribution_date, year: last.profit_year ?? null, ratio: last.ratio === null ? null : Number(last.ratio) }
      : null,
    loans: memberLoans,
    loanOutstanding: r2(memberLoans.filter((l) => l.state !== "Paid").reduce((s, l) => s + l.remaining, 0)),
    openLoans: memberLoans.filter((l) => l.state !== "Paid").length,
    attended: recorded.filter((m) => m.present).length,
    recordedMeetings: recorded.length - onLeave - out,
    onLeaveMeetings: onLeave,
    outMeetings: out,
    missed: recorded
      .filter((m) => !m.present)
      .map((m) => ({ date: m.meeting_date.slice(0, 10), status: attendanceStatus({ present: false, on_leave: m.on_leave, out_of_station: m.out_of_station }) as Exclude<AttendanceStatus, "present"> })),
  };
}

/** "2 yrs 3 mos" / "5 mos" / "less than a month" since the given yyyy-MM-dd date. */
export function durationSince(key: string): string {
  const start = parseLocalDate(key.slice(0, 10));
  const months = differenceInMonths(new Date(), start);
  if (months < 1) return "less than a month";
  const y = Math.floor(months / 12);
  const m = months % 12;
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  return [y ? part(y, "yr") : "", m ? part(m, "mo") : ""].filter(Boolean).join(" ");
}

export const ageFrom = (dob: string | null) => (dob ? differenceInYears(new Date(), parseLocalDate(dob.slice(0, 10))) : null);

/**
 * WhatsApp summary sent to the member's own number (layout in utils/whatsappFormat.ts). It carries
 * their whole account, so a member has it without logging in to the app (user, 2026-12-14): savings
 * and savings by year, every loan with its repayments, attendance with the dates they missed, and,
 * for a member who left, the settlement. Not their particulars (father's name, date of birth, CNIC,
 * phone, address, joining date, status, registration fee): the user had that block taken out the
 * same day; they are in the statement PDF.
 */
export function formatMemberSummary(record: MemberRecord, settings: Pick<Settings, "organizationName" | "dateFormat" | "currency">): string {
  const num = (v: number) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const date = (key: string) => format(parseLocalDate(key.slice(0, 10)), settings.dateFormat || "dd/MM/yyyy");
  const dates = (keys: string[]) => keys.map(date).join(", ");
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const today = format(new Date(), settings.dateFormat || "dd/MM/yyyy");
  const { member } = record;

  const out = [
    ...letterhead(settings, "Member Account Summary"),
    `Assalam-o-Alaikum *${member.name}*,`,
    `Here is your MSO account as at *${today}*.`,
    "",
    heading("At a glance"),
  ];

  const attendancePct = record.recordedMeetings
    ? `${Math.round((record.attended / record.recordedMeetings) * 100)}% (${record.attended}/${record.recordedMeetings} meetings)`
    : "No attendance recorded";
  out.push(
    `Savings balance: *${num(record.savingsBalance)}*`,
    `Loan outstanding: *${num(record.loanOutstanding)}*${record.openLoans ? ` (${plural(record.openLoans, "open loan")})` : ""}`,
    `Attendance: *${attendancePct}*`,
  );
  if (record.lastDividend) {
    const d = record.lastDividend;
    const share = d.ratio !== null ? `, ${(d.ratio * 100).toFixed(2)}% share` : "";
    out.push(`Last dividend: *${num(d.amount)}*${d.year ? ` (${d.year})` : ""}${share}`);
  }

  out.push(
    "",
    heading("Savings"),
    figureBlock([
      { label: "Contributions", amount: record.contributionsTotal },
      ...(record.profitTotal > 0 ? [{ label: "Profit shares", amount: record.profitTotal, sign: "+" as const }] : []),
      ...(record.absenceChargesTotal > 0 ? [{ label: "Absence charges", amount: record.absenceChargesTotal, sign: "-" as const }] : []),
      ...(record.leavingChargeTotal > 0 ? [{ label: "Leaving charge", amount: record.leavingChargeTotal, sign: "-" as const }] : []),
      ...(record.loanOffsetTotal > 0 ? [{ label: "Loans set off", amount: record.loanOffsetTotal, sign: "-" as const }] : []),
      ...(Math.abs(record.paidOutTotal) > 0.005
        ? [{ label: record.paidOutTotal > 0 ? "Paid out to you" : "Received from you", amount: Math.abs(record.paidOutTotal), sign: (record.paidOutTotal > 0 ? "-" : "+") as "-" | "+" }]
        : []),
      ...(record.bankChargesTotal > 0 ? [{ label: "Bank charge on the cheque", amount: record.bankChargesTotal, sign: "-" as const }] : []),
      "rule",
      { label: "Balance", amount: record.savingsBalance, sign: "=" },
    ]),
  );
  if (record.lastDividend) {
    const d = record.lastDividend;
    out.push(`Last dividend credited on ${date(d.date)}${d.year ? ` for ${d.year}` : ""}.`);
  }

  // Savings year by year, oldest first: what came in, what went out and the balance at the year's end.
  const byYear = new Map<string, SavingsEntry[]>();
  for (const s of [...record.savings].reverse()) byYear.set(s.date.slice(0, 4), [...(byYear.get(s.date.slice(0, 4)) ?? []), s]);
  if (byYear.size > 0) {
    out.push("", heading("Savings by year"));
    const bf = record.savings.find((s) => s.kind === "opening");
    if (bf) out.push(`Brought forward (${date(bf.date)}): ${num(bf.amount)}`);
    for (const [year, rows] of byYear) {
      const into = rows.reduce((t, s) => (s.amount > 0 ? t + s.amount : t), 0);
      const outOf = rows.reduce((t, s) => (s.amount < 0 ? t - s.amount : t), 0);
      out.push(`*${year}*`);
      out.push(`In +${num(into)}  |  Out -${num(outOf)}  |  Balance ${num(rows[rows.length - 1].balance)}`);
    }
  }

  // Each loan still owed, worked out as on the Loans page: lent + interest + charges - repaid.
  // A repayment the loan reflects but no dated payment explains (brought forward from before the
  // records began) is listed first, so the repayments add up to what was repaid.
  const repaymentsLine = (l: MemberLoan) => {
    const unitemised = Math.round((l.repaid - l.repayments.reduce((t, p) => t + p.amount, 0)) * 100) / 100;
    const items = [
      ...(unitemised > 0.005 ? [`${num(unitemised)} brought forward (not itemised)`] : []),
      ...l.repayments.map((p) => `${date(p.date)} - ${num(p.amount)}${p.fromSavings ? " (from your savings)" : ""}`),
    ];
    if (!items.length) return ["Repayments: none yet."];
    return ["Repayments:", ...items.map((it) => `- ${it}`)];
  };

  const open = record.loans.filter((l) => l.state !== "Paid");
  const paid = record.loans.filter((l) => l.state === "Paid");

  out.push("", heading("Loans"));
  if (open.length === 0) {
    out.push(paid.length ? "No loan outstanding." : "No loans taken.");
  } else {
    out.push(`Outstanding loans: *${plural(open.length, "loan")}* (total ${num(record.loanOutstanding)})`);
  }

  for (const l of open) {
    const interest = Math.round((l.totalPayable - l.principal) * 100) / 100;
    out.push(
      "",
      `*Loan taken on ${date(l.date)}*  |  ${l.state.toUpperCase()}`,
      figureBlock([
        { label: "Lent", amount: l.principal },
        ...(interest > 0.005 ? [{ label: `Interest (${l.interestRate}%)`, amount: interest, sign: "+" as const }] : []),
        ...(l.bankCharge > 0.005 ? [{ label: "Bank charge", amount: l.bankCharge, sign: "+" as const }] : []),
        ...(l.penaltyTotal > 0.005 ? [{ label: "Late penalties", amount: l.penaltyTotal, sign: "+" as const }] : []),
        { label: "Repaid", amount: l.repaid, sign: "-" },
        "rule",
        { label: "Outstanding", amount: l.remaining, sign: "=" },
      ]),
      `Term: ${plural(l.termMonths, "month")} at ${l.interestRate}% flat interest`,
      `Due by: ${date(l.dueDate)}`,
      ...(l.documentationFee > 0.005 ? [`Documentation fees paid at issue: ${num(l.documentationFee)} (to the reserve fund)`] : []),
    );
    if (l.state === "Overdue") {
      const penalty = l.penaltyPerMonth > 0
        ? `Late penalty: ${num(l.penaltyPerMonth)} for each further full month unpaid.`
        : "Please repay it as soon as you can.";
      out.push(`Status: *OVERDUE* (${l.daysOverdue} days past due).`);
      out.push(penalty);
    } else if (l.state === "Defaulted") {
      out.push(`Status: *DEFAULTED*${l.defaultedOn ? ` (marked on ${date(l.defaultedOn)})` : ""}. The balance is still owed.`);
    } else {
      out.push(`Status: Active${l.timeLeft ? ` (${l.timeLeft} left)` : ""}. Repay in any amounts before the due date.`);
    }
    out.push(...repaymentsLine(l));
  }

  if (paid.length) {
    out.push("", heading("Loans repaid"));
    for (const l of paid) {
      const last = l.repayments[l.repayments.length - 1];
      out.push(`*Loan of ${date(l.date)}*`);
      out.push(`Lent ${num(l.principal)} at ${l.interestRate}% for ${plural(l.termMonths, "month")}  |  Repaid ${num(l.repaid)} in full${last ? ` by ${date(last.date)}` : ""}.`);
      out.push(...repaymentsLine(l));
    }
  }

  out.push("", heading("Attendance"));
  if (record.recordedMeetings || record.onLeaveMeetings || record.outMeetings) {
    const away = [
      record.onLeaveMeetings ? `${record.onLeaveMeetings} on leave` : "",
      record.outMeetings ? `${record.outMeetings} out of station` : "",
    ].filter(Boolean).join(", ");
    out.push(
      record.recordedMeetings
        ? `Attended: *${record.attended} of ${record.recordedMeetings}* meetings (${Math.round((record.attended / record.recordedMeetings) * 100)}%)`
        : `No meetings counted.`,
    );
    if (away) out.push(`Not counted as absent: ${away}.`);
    const on = (status: "absent" | "leave" | "out") => record.missed.filter((m) => m.status === status).map((m) => m.date);
    if (on("absent").length) out.push(`Absent on: ${dates(on("absent"))}`);
    if (on("leave").length) out.push(`On leave on: ${dates(on("leave"))}`);
    if (on("out").length) out.push(`Out of station on: ${dates(on("out"))}`);
  } else {
    out.push("No attendance recorded yet.");
  }

  // Leaving MSO, and any balance settled after: what was taken from the savings, and the cheque.
  for (const p of record.payouts) {
    const leaving = p.kind === "leaving";
    out.push(
      "",
      heading(leaving ? "Leaving MSO" : `Balance settled on ${date(p.date)}`),
    );
    if (leaving) out.push(`You left MSO on ${date(p.date)}.`);
    out.push(
      figureBlock([
        { label: "Savings", amount: p.savingsBefore },
        ...(p.absenceCharge > 0.005 ? [{ label: "Absence charges", amount: p.absenceCharge, sign: "-" as const }] : []),
        ...(p.membershipCharge > 0.005 ? [{ label: "Leaving charge", amount: p.membershipCharge, sign: "-" as const }] : []),
        ...(p.loanOffset > 0.005 ? [{ label: "Loans set off", amount: p.loanOffset, sign: "-" as const }] : []),
        ...(p.bankCharge > 0.005 ? [{ label: "Bank charge", amount: p.bankCharge, sign: "-" as const }] : []),
        "rule",
        { label: p.chequeAmount < -0.005 ? "You paid MSO" : p.chequeAmount > 0.005 ? "Cheque to you" : "Nothing paid out", amount: Math.abs(p.chequeAmount), sign: "=" },
      ]),
    );
    if (p.absenceCharge > 0.005) {
      out.push(`Absence charges: ${p.absences && p.absenceFine ? `${plural(p.absences, "absence")} x ${num(p.absenceFine)}` : num(p.absenceCharge)}${p.absenceYear ? ` for ${p.absenceYear}${leaving ? " so far" : ""}` : ""}.`);
    }
    if (p.membershipCharge > 0.005) {
      out.push(p.membershipYears <= 0 ? `Leaving charge: ${num(p.membershipCharge)}, into the reserve fund.` : `Leaving charge: ${plural(p.membershipYears, "year")} in MSO x ${num(p.membershipRate)} (any part of a year counts as a whole year), into the reserve fund.`);
    }
    if (p.chequeNo) out.push(`Cheque no.: ${p.chequeNo}`);
    if (p.loansOwed > 0.005) {
      const parts = [
        p.loanOffset > 0.005 ? `${num(p.loanOffset)} set off from your savings` : "",
        p.loanPaidCash > 0.005 ? `${num(p.loanPaidCash)} paid in cash` : "",
        p.loansLeft > 0.005 ? `${num(p.loansLeft)} ${p.shortfallChoice === "defaulted" ? "marked defaulted" : "still owed"}` : "",
      ].filter(Boolean);
      out.push(`Loans owed then: ${num(p.loansOwed)}${parts.length ? ` (${parts.join(", ")})` : ""}.`);
    }
    if (p.notes) out.push(`Note: ${p.notes}`);
  }

  if (record.leftOn) {
    if (record.savingsBalance > 0.005) out.push("", `*Still to be paid to you: ${num(record.savingsBalance)}*`);
    else if (record.savingsBalance < -0.005) out.push("", `*You owe MSO on your savings: ${num(-record.savingsBalance)}*`);
  }

  out.push(...footer(`Prepared from MSO records on ${today}. If anything differs from your own record, please contact the administration.`));
  return out.join("\n");
}
