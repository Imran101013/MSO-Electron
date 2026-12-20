import { savingsEffect, type Books } from "@/utils/accounting";

/**
 * Annual profit distribution (user-confirmed rules, 2026-09-30):
 *
 * - The year is January to December; its profit is shared out at the Annual General Meeting held
 *   in July of the following year.
 * - The year's profit = the bank's profit for the year (entered from the bank statement)
 *   + the interest and late penalties collected that year (loans repaid in full during the year)
 *   + the absence charges: a fixed amount for each meeting of the year a member was marked absent at
 *   − the bank's own charges on the account for the year: the SMS alert charge (once a year) and the
 *   charge for each cheque book ordered (user, 17/12/2026; hooks/useAccountCharges.ts). They come off
 *   before the split, so the reserve fund and the members bear them in the same shares as the profit.
 *   Should a year's charges be more than everything else, the reserve fund pays the difference and
 *   the members' dividends are nil.
 * - A fixed share of that total (Settings, 30%) goes to the reserve fund; the rest is shared among
 *   members in proportion to their savings balance on 31 December (past dividends included), and
 *   each member's dividend is credited to their savings in full.
 * - Each member's absence charges are taken from their savings at the AGM, in full (user, 07/12/2026;
 *   before then they came off the dividend, never more than it, and any excess was waived). Because
 *   the charges are part of the total, they are in effect shared out again: 30% to the reserve and
 *   70% among all members. A member with no savings on 31 December gets no dividend and pays no charge.
 * - A member who left MSO during the year was charged for their absences so far when they left
 *   (utils/settlement.ts); those charges are part of the year's total too. A leaver gets a share of
 *   the year only if they completed it: they left on 31 December or later (user, 14/12/2026). One who
 *   left on 31 December shares on their savings that day before they were paid out, and pays no
 *   absence charge at the AGM (theirs were taken when they left). One who left earlier gets no share
 *   of that year, but one who leaves before the AGM is still in the previous year's distribution.
 *
 * Shares are worked out to the paisa with the largest-remainder method, so they add up to the
 * members' part exactly.
 */

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const EPS = 0.005;

export interface CollectedLoan {
  loanNo: string;
  memberName: string;
  repaidOn: string;
  interest: number;
  penalties: number;
}

export interface YearEndRow {
  memberId: string;
  name: string;
  /** Savings balance on 31 December of the year. */
  savings: number;
  ratio: number;
  /** The day the member left MSO, when they have (31 December of the year at the earliest). */
  leftOn: string | null;
  /** The member's share of the members' part, credited to their savings in full. */
  dividend: number;
  absences: number;
  /** Absences × the charge per meeting, taken from the member's savings at the AGM. */
  charge: number;
  /** Charges not taken: only on distributions saved before 07/12/2026, when a charge was never more
   * than the member's share. Always 0 now. */
  waived: number;
  /** What the member's savings change by at the AGM: the dividend less the absence charges. */
  net: number;
}

export interface YearEndPlan {
  year: number;
  yearStart: string;
  yearEnd: string;
  bankProfit: number;
  /** The bank's SMS alert and cheque-book charges for the year, taken off the total. */
  bankCharges: number;
  loanInterest: number;
  loanPenalties: number;
  collectedLoans: CollectedLoan[];
  /** The year is in the paper registers: interest, penalties and absences were entered from them
   * with the opening balances (lib/books.ts OpeningProfit) instead of coming from the app's records. */
  fromRegisters: boolean;
  /** Absence charges taken from the absent members' savings (part of the total). */
  absencePenalties: number;
  /** Absence charges taken during the year from members who left MSO (part of the total). */
  leaverCharges: number;
  leavers: { memberId: string; name: string; leftOn: string; absences: number; charge: number }[];
  absences: number;
  absenceFine: number;
  /** Bank profit + loan interest + late penalties + absence charges (members' and leavers') − bank
   *  charges. Below 0 only when the bank charges are more than all the rest. */
  totalProfit: number;
  reservePercent: number;
  /** The reserve fund's share of the total; when the total is below 0, all of it (the reserve fund
   *  pays the shortfall). */
  reserve: number;
  /** The members' share of the total: their dividends. */
  pool: number;
  rows: YearEndRow[];
  totalSavings: number;
  waived: number;
  /** Dividends credited to members' savings (the pool, shared out to the paisa). */
  dividends: number;
  /** What members' savings change by in all: the dividends less the absence charges. */
  net: number;
  /** Reasons the plan can't be saved (empty when it can). */
  problems: string[];
}

/** Shares `totalPaisa` in proportion to `weights`, to the paisa, adding up exactly. */
function shareOut(totalPaisa: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!(sum > 0) || totalPaisa <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (totalPaisa * w) / sum);
  const out = raw.map((x) => Math.floor(x + 1e-9));
  let left = totalPaisa - out.reduce((s, p) => s + p, 0);
  const order = raw.map((x, i) => ({ i, frac: x - Math.floor(x + 1e-9) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k].i] += 1;
  return out;
}

export function planYearEnd(
  books: Books,
  opts: {
    year: number;
    bankProfit: number;
    /** The year's SMS alert and cheque-book charges (hooks/useAccountCharges.ts). */
    bankCharges?: number;
    reservePercent: number;
    /** The charge per absence: Settings' absence penalty, or for the year in the paper registers the
     * old rule (Settings "Absence penalty in the paper registers", Rs 50; user, 20/12/2026). */
    absenceFine: number;
    /** For the year in the paper registers: its interest and penalties collected and each member's absences. */
    registers?: { interest: number; penalties: number; absences: Record<string, number> } | null;
  },
): YearEndPlan {
  const { year } = opts;
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const inYear = (d: string | null) => !!d && d >= yearStart && d <= yearEnd;
  const problems: string[] = [];

  const bankProfit = r2(Math.max(0, Number(opts.bankProfit) || 0));
  const bankCharges = r2(Math.max(0, Number(opts.bankCharges) || 0));
  const absenceFine = r2(Math.max(0, Number(opts.absenceFine) || 0));
  const reservePercent = Math.min(100, Math.max(0, Number(opts.reservePercent) || 0));

  const registers = opts.registers ?? null;

  // Interest and penalties collected: loans repaid in full during the year (for a year in the paper
  // registers, the totals entered from them).
  const collectedLoans: CollectedLoan[] = registers
    ? []
    : books.loans
        .filter((l) => inYear(l.paidInFullOn) && (l.interest > EPS || l.penaltyTotal > EPS))
        .map((l) => ({ loanNo: l.loanNo, memberName: l.memberName, repaidOn: l.paidInFullOn as string, interest: l.interest, penalties: l.penaltyTotal }))
        .sort((a, b) => a.repaidOn.localeCompare(b.repaidOn) || a.loanNo.localeCompare(b.loanNo));
  const loanInterest = registers ? r2(Math.max(0, Number(registers.interest) || 0)) : r2(collectedLoans.reduce((s, l) => s + l.interest, 0));
  const loanPenalties = registers ? r2(Math.max(0, Number(registers.penalties) || 0)) : r2(collectedLoans.reduce((s, l) => s + l.penalties, 0));
  const base = r2(bankProfit + loanInterest + loanPenalties);

  // Absences at the year's meetings, from the attendance marked at each meeting (for a year in the
  // paper registers, the counts entered from them). A member on leave or out of station is not absent.
  const meetingDate = new Map(books.meetings.map((m) => [m.dbId, m.date]));
  const absencesOf = (memberId: string) => {
    if (registers) return Math.max(0, Math.floor(Number(registers.absences[memberId]) || 0));
    const mr = books.memberById.get(memberId);
    return (mr?.source.attendance ?? []).filter((a) => a.meetingId && a.present === false && !a.onLeave && !a.outOfStation && inYear(meetingDate.get(a.meetingId) ?? null)).length;
  };

  // Absence charges already taken from members who left during the year.
  const leavers = books.entries
    .filter((e) => e.kind === "leaving_charge" && inYear(e.date) && e.memberId)
    .map((e) => {
      const m = books.memberById.get(e.memberId as string);
      const p = m?.source.payouts.find((x) => x.id === e.payoutId);
      return { memberId: e.memberId as string, name: e.memberName ?? m?.name ?? "", leftOn: e.date, absences: p?.absences ?? 0, charge: e.amount };
    })
    .sort((a, b) => a.leftOn.localeCompare(b.leftOn) || books.memberOrder(a.memberId, b.memberId));
  const leaverCharges = r2(leavers.reduce((s, l) => s + l.charge, 0));

  // Savings on 31 December; members with nothing saved get no share (and so pay no charges), nor do
  // those who left MSO before it. One who left on 31 December completed the year: their savings that
  // day before the leaving payout, and no absence charge (it was taken when they left).
  const savingsOnYearEnd = (memberId: string, leftOn: string | null) => {
    const after = books.memberSavingsAt(memberId, yearEnd);
    const leaving = leftOn === yearEnd ? books.memberById.get(memberId)?.source.payouts.find((p) => p.kind === "leaving") : undefined;
    if (!leaving) return after;
    return after - books.entries.filter((e) => e.memberId === memberId && e.payoutId === leaving.id).reduce((s, e) => s + savingsEffect(e), 0);
  };
  const members = books.members
    .filter((m) => !m.leftOn || m.leftOn >= yearEnd)
    .map((m) => ({
      memberId: m.dbId,
      name: m.name,
      leftOn: m.leftOn,
      savings: r2(savingsOnYearEnd(m.dbId, m.leftOn)),
      absences: m.leftOn === yearEnd ? 0 : absencesOf(m.dbId),
    }))
    .filter((m) => m.savings > EPS);
  const totalSavings = r2(members.reduce((s, m) => s + m.savings, 0));
  if (members.length === 0) problems.push(`No member has savings on 31/12/${year}, so there is no one to share the profit with.`);

  // Each charge is taken in full from the member's savings, so the charges are known before the split.
  const charges = r2(members.reduce((s, m) => s + m.absences * absenceFine, 0));
  const totalProfit = r2(base + charges + leaverCharges - bankCharges);
  // A shortfall (the bank charges were more than all the rest) is the reserve fund's alone.
  const reserve = totalProfit < 0 ? totalProfit : r2((totalProfit * reservePercent) / 100);
  const pool = r2(totalProfit - reserve);
  const shares = shareOut(Math.round(pool * 100), members.map((m) => m.savings)).map((p) => p / 100);

  const rows: YearEndRow[] = members
    .map((m, i) => {
      const dividend = shares[i];
      const charge = r2(m.absences * absenceFine);
      return {
        memberId: m.memberId,
        name: m.name,
        savings: m.savings,
        ratio: totalSavings > 0 ? m.savings / totalSavings : 0,
        leftOn: m.leftOn,
        dividend,
        absences: m.absences,
        charge,
        waived: 0,
        net: r2(dividend - charge),
      };
    })
    .sort((a, b) => books.memberOrder(a.memberId, b.memberId));

  // A year with only bank charges is still closed at the AGM, the reserve fund paying them.
  if (totalProfit <= EPS && bankCharges <= EPS) problems.push(`There is no profit to distribute for ${year}: no bank profit is recorded for it and no loan was repaid in full that year.`);

  return {
    year,
    yearStart,
    yearEnd,
    bankProfit,
    bankCharges,
    loanInterest,
    loanPenalties,
    collectedLoans,
    fromRegisters: !!registers,
    absencePenalties: charges,
    leaverCharges,
    leavers,
    absences: rows.reduce((s, r) => s + r.absences, 0),
    absenceFine,
    totalProfit,
    reservePercent,
    reserve,
    pool,
    rows,
    totalSavings,
    waived: 0,
    dividends: r2(rows.reduce((s, r) => s + r.dividend, 0)),
    net: r2(rows.reduce((s, r) => s + r.net, 0)),
    problems,
  };
}
