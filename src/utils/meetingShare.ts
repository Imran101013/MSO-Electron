import { format } from "date-fns";
import { dbQuery } from "@/lib/db";
import { formatTime as formatClockTime } from "@/lib/utils";
import { parseLocalDate } from "@/hooks/useLoans";
import type { DbMeeting } from "@/hooks/useMeetings";
import type { Settings } from "@/contexts/SettingsContext";
import { figureBlock, footer, heading, letterhead } from "@/utils/whatsappFormat";
import { accountChargeName, type AccountChargeKind } from "@/hooks/useAccountCharges";

export type AmountRow = { memberId: string; name: string; amount: number };
export type ReserveEntry = { transaction_type: string; amount: number; donor_name: string | null; notes: string | null };
type FormatSettings = Pick<Settings, "dateFormat" | "currency" | "timeFormat">;
type ShareSettings = FormatSettings & Pick<Settings, "organizationName">;

/** Everything recorded for one meeting — shown in the Meeting Details dialog and shared on WhatsApp. */
export interface MeetingRecord {
  meeting: DbMeeting;
  venue: string | null;
  attendance: { memberId: string; name: string; present: boolean; onLeave: boolean; outOfStation: boolean }[];
  presentCount: number;
  absent: string[];
  /** Not at the meeting but excused (asked the committee beforehand); not counted as absent. */
  onLeave: string[];
  /** Out of station (away from the city); never counted as absent. */
  outOfStation: string[];
  /** Every member who had joined by the meeting, with 0 for those who paid nothing. */
  savings: AmountRow[];
  /** Loan repayments since the previous meeting (or the cut-over), up to and including this one. */
  collected: AmountRow[];
  /** Loans issued since the previous meeting (or the cut-over), up to and including this one. */
  newLoans: AmountRow[];
  reserve: ReserveEntry[];
  /** The bank's profit recorded with this meeting (hooks/useBankProfits.ts). */
  bankProfits: { amount: number; credited_on: string; profit_year: number }[];
  /** The bank's SMS alert and cheque-book charges recorded with this meeting (hooks/useAccountCharges.ts). */
  accountCharges: { kind: AccountChargeKind; description: string | null; amount: number; charged_on: string; profit_year: number }[];
  next: { meeting_date: string; meeting_time: string | null; venue: string | null } | null;
  totals: { savings: number; collected: number; newLoans: number; totalCollected: number };
}

const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + Number(r.amount), 0);

export const formatAmount = (v: number) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });

export const formatDay = (key: string, settings: Pick<Settings, "dateFormat">) =>
  format(parseLocalDate(key.slice(0, 10)), settings.dateFormat || "dd/MM/yyyy");

export const formatTime = (t: string | null, settings: Pick<Settings, "timeFormat">) => formatClockTime(t, settings.timeFormat);

export const reserveLabel = (t: ReserveEntry) => {
  const detail = [t.donor_name, t.notes].filter(Boolean).join(" - ");
  if (t.transaction_type === "registration_fee") return `Registration fee${t.donor_name ? ` (${t.donor_name})` : ""}`;
  if (t.transaction_type === "membership_charge") return `Leaving charge${t.donor_name ? ` (${t.donor_name}${t.notes ? `, ${t.notes}` : ""})` : ""}`;
  if (t.transaction_type === "documentation_fee") return `Documentation fee${t.donor_name ? ` (${t.donor_name})` : ""}`;
  const label = t.transaction_type === "expense" ? "Expense" : t.transaction_type === "profit_allocation" ? (Number(t.amount) < 0 ? "The year's bank charges beyond its profit" : "Share of the year's profit") : t.transaction_type === "opening" ? "Balance brought forward from the paper registers" : "Donation";
  return `${label}${detail && t.transaction_type !== "profit_allocation" && t.transaction_type !== "opening" ? ` (${detail})` : ""}`;
};

export async function getMeetingRecord(meeting: DbMeeting): Promise<MeetingRecord> {
  const day = meeting.meeting_date.slice(0, 10);
  const byMember = "ORDER BY m.join_date, m.name";

  // Loans and reserve entries aren't linked to a meeting, so a meeting covers everything
  // dated after the previous meeting, up to and including its own date. The first meeting
  // starts the day after the cut-over: what came from the paper registers (opening loans,
  // still dated when they were issued, and the reserve brought forward) isn't its business.
  const prevRows = await dbQuery<{ prev: string | null }>(
    `SELECT GREATEST(
       (SELECT MAX(meeting_date) FROM public.meetings WHERE meeting_date < $1::date),
       (SELECT LEFT(value, 10)::date FROM public.app_config WHERE key = 'cutover_date')
     )::text AS prev`,
    [day],
  );
  const prev = prevRows[0]?.prev ?? null;
  const since = (col: string) => `${col} <= $1::date AND ($2::date IS NULL OR ${col} > $2::date)`;

  const [attendance, savings, collected, newLoans, reserve, venueRows, nextRows, bankProfits, accountCharges] = await Promise.all([
    dbQuery<{ memberId: string; name: string; present: boolean; onLeave: boolean; outOfStation: boolean }>(
      `SELECT m.id AS "memberId", m.name, a.present, a.on_leave AS "onLeave", a.out_of_station AS "outOfStation" FROM public.attendance a JOIN public.members m ON m.id = a.member_id WHERE a.meeting_id = $1 ${byMember}`,
      [meeting.id],
    ),
    dbQuery<AmountRow>(
      `SELECT m.id AS "memberId", m.name, COALESCE(SUM(c.amount), 0) AS amount FROM public.members m
       LEFT JOIN public.monthly_contributions c ON c.member_id = m.id AND c.meeting_id = $1 AND c.amount > 0
       WHERE m.join_date <= $2::date OR c.id IS NOT NULL
       GROUP BY m.id, m.name, m.join_date ${byMember}`,
      [meeting.id, day],
    ),
    dbQuery<AmountRow>(
      `SELECT m.id AS "memberId", m.name, SUM(i.amount) AS amount FROM public.loan_installments i
       JOIN public.loans l ON l.id = i.loan_id JOIN public.members m ON m.id = l.member_id
       WHERE ${since("i.payment_date")} GROUP BY m.id, m.name, m.join_date ${byMember}`,
      [day, prev],
    ),
    dbQuery<AmountRow>(
      `SELECT m.id AS "memberId", m.name, l.amount FROM public.loans l JOIN public.members m ON m.id = l.member_id
       WHERE ${since("l.loan_date")} ${byMember}, l.loan_date`,
      [day, prev],
    ),
    dbQuery<ReserveEntry>(
      // A registration fee, leaving charge or documentation fee is named by its member as they are now.
      `SELECT r.transaction_type, r.amount, COALESCE(mb.name, r.donor_name) AS donor_name, r.notes FROM public.reserve_transactions r
       LEFT JOIN public.members mb ON mb.id = r.member_id
       WHERE ${since("r.transaction_date")} ORDER BY r.transaction_date, r.created_at`,
      [day, prev],
    ),
    // A meeting recorded before its venue was kept: the venue it was scheduled with, if any.
    dbQuery<{ venue: string }>(
      `SELECT venue FROM public.upcoming_meetings WHERE meeting_date = $1::date AND COALESCE(venue, '') <> '' ORDER BY created_at DESC LIMIT 1`,
      [day],
    ),
    // The next scheduled meeting, only for the latest meeting recorded: an earlier one's next
    // meeting has already been held.
    dbQuery<{ meeting_date: string; meeting_time: string | null; venue: string | null }>(
      `SELECT meeting_date, meeting_time, venue FROM public.upcoming_meetings
       WHERE meeting_date > $1::date AND meeting_date >= CURRENT_DATE
         AND NOT EXISTS (SELECT 1 FROM public.meetings WHERE meeting_date > $1::date)
       ORDER BY meeting_date, meeting_time LIMIT 1`,
      [day],
    ),
    dbQuery<{ amount: number; credited_on: string; profit_year: number }>(
      "SELECT amount, credited_on::text AS credited_on, profit_year FROM public.bank_profits WHERE meeting_id = $1 ORDER BY credited_on, created_at",
      [meeting.id],
    ),
    dbQuery<{ kind: AccountChargeKind; description: string | null; amount: number; charged_on: string; profit_year: number }>(
      "SELECT kind, description, amount, charged_on::text AS charged_on, profit_year FROM public.account_charges WHERE meeting_id = $1 ORDER BY charged_on, created_at",
      [meeting.id],
    ),
  ]);

  return {
    meeting,
    venue: meeting.venue?.trim() || venueRows[0]?.venue || null,
    attendance,
    presentCount: attendance.filter((a) => a.present).length,
    absent: attendance.filter((a) => !a.present && !a.onLeave && !a.outOfStation).map((a) => a.name),
    onLeave: attendance.filter((a) => !a.present && !a.outOfStation && a.onLeave).map((a) => a.name),
    outOfStation: attendance.filter((a) => !a.present && a.outOfStation).map((a) => a.name),
    savings,
    collected,
    newLoans,
    reserve,
    bankProfits,
    accountCharges,
    next: nextRows[0] ?? null,
    totals: {
      savings: sum(savings),
      collected: sum(collected),
      newLoans: sum(newLoans),
      totalCollected: sum(savings) + sum(collected),
    },
  };
}

/**
 * Formats a meeting record as a WhatsApp message for the group (layout in utils/whatsappFormat.ts):
 * the totals at a glance first, then the agenda, attendance and each member's figures.
 */
export function formatMeetingMessage(record: MeetingRecord, settings: ShareSettings): string {
  const { meeting, savings, collected, newLoans, reserve, attendance, presentCount, absent, onLeave, outOfStation, next, totals } = record;
  const date = (key: string) => formatDay(key, settings);
  const longDate = (key: string) => `${format(parseLocalDate(key.slice(0, 10)), "EEEE")}, ${date(key)}`;
  // Members' figures with a total; a member who paid nothing shows why, if their attendance says.
  const table = (rows: AmountRow[], nothing?: (memberId: string) => number | string, tag?: (r: AmountRow) => string | undefined) =>
    figureBlock([
      ...rows.map((r) => ({
        label: r.name,
        amount: Number(r.amount) > 0 || !nothing ? Number(r.amount) : nothing(r.memberId),
        tag: tag?.(r),
      })),
      "rule",
      { label: "Total", amount: sum(rows) },
    ]);
  const markOf = (memberId: string) => attendance.find((x) => x.memberId === memberId);
  const isAbsent = (memberId: string) => {
    const a = markOf(memberId);
    return !!a && !a.present && !a.onLeave && !a.outOfStation;
  };
  const isOnLeave = (memberId: string) => {
    const a = markOf(memberId);
    return !!a && !a.present && !a.outOfStation && a.onLeave;
  };
  const isOut = (memberId: string) => {
    const a = markOf(memberId);
    return !!a && !a.present && a.outOfStation;
  };
  // As in the Meeting Details dialog: absent members who paid nothing are left out of Savings
  // (they are listed under Attendance); members on leave or out of station stay in, tagged (L) or
  // (O), with 0 if they sent nothing; an absent member with an amount is tagged (A). Short tags,
  // so a name, its tag and the amount fit on one line.
  const savingsRows = savings.filter((r) => !(Number(r.amount) === 0 && isAbsent(r.memberId)));
  const paidNothing = (memberId: string) => (isOnLeave(memberId) || isOut(memberId) ? 0 : "–");
  const awayTag = (r: AmountRow) => (isOnLeave(r.memberId) ? "(L)" : isOut(r.memberId) ? "(O)" : isAbsent(r.memberId) ? "(A)" : undefined);
  const tagKey = [
    savingsRows.some((r) => isOnLeave(r.memberId)) && "(L) on leave",
    savingsRows.some((r) => isOut(r.memberId)) && "(O) out of station",
    savingsRows.some((r) => isAbsent(r.memberId)) && "(A) absent",
  ].filter(Boolean).join(" · ");

  // Words, not emoji: WhatsApp draws every calendar emoji with a fixed date on it ("FEB 24").
  const out: string[] = [...letterhead(settings, "Monthly Meeting Record"), `Date: ${longDate(meeting.meeting_date)}`];
  if (record.venue) out.push(`Venue: ${record.venue}`);

  out.push("", heading("Agenda"), meeting.agenda?.trim() || "-");
  if (meeting.decisions?.trim()) out.push("", heading("Decisions"), meeting.decisions.trim());

  if (attendance.length) {
    out.push("", heading("Attendance"), `Present ${presentCount} · Absent ${absent.length} · On leave ${onLeave.length} · Out of station ${outOfStation.length}`);
    if (absent.length) out.push("", "Absent members:", ...absent.map((name, i) => `${i + 1}. ${name}`));
  }

  out.push("", heading("Savings"), savingsRows.length ? table(savingsRows, paidNothing, awayTag) : "No members recorded.");
  if (tagKey) out.push(`_${tagKey}_`);
  out.push("", heading("Loans collected"), collected.length ? table(collected) : "No loan repayments were received.");
  if (newLoans.length) out.push("", heading("New loans issued"), table(newLoans));

  if (reserve.length) {
    out.push("", heading("Reserve fund"));
    for (const t of reserve) out.push(`• ${reserveLabel(t)}: ${t.transaction_type === "expense" || Number(t.amount) < 0 ? "-" : "+"}${formatAmount(Math.abs(Number(t.amount)))}`);
  }
  if (record.bankProfits.length) {
    out.push("", heading("Bank profit"));
    for (const b of record.bankProfits) out.push(`• Profit for ${b.profit_year}, credited ${date(b.credited_on)}: +${formatAmount(b.amount)}`);
  }
  if (record.accountCharges.length) {
    out.push("", heading("Bank charges"));
    for (const c of record.accountCharges) out.push(`• ${accountChargeName(c)}, taken ${date(c.charged_on)} (off the ${c.profit_year} profit): -${formatAmount(c.amount)}`);
  }

  out.push(
    "",
    heading("Summary"),
    figureBlock([
      ...(attendance.length ? [{ label: "Members present", amount: `${presentCount} of ${attendance.length}` }] : []),
      { label: "Savings", amount: totals.savings },
      { label: "Loans collected", amount: totals.collected },
      "rule",
      { label: "Total collected", amount: totals.totalCollected },
      ...(newLoans.length ? [{ label: "New loans issued", amount: totals.newLoans }] : []),
    ]),
  );

  if (next) {
    const time = formatTime(next.meeting_time, settings);
    out.push("", heading("Next meeting"), `Date: ${longDate(next.meeting_date)}${time ? ` · ${time}` : ""}`);
    if (next.venue) out.push(`Venue: ${next.venue}`);
  }

  out.push(...footer("Prepared from the MSO meeting record."));
  return out.join("\n");
}

export async function buildMeetingShareMessage(meeting: DbMeeting, settings: ShareSettings): Promise<string> {
  return formatMeetingMessage(await getMeetingRecord(meeting), settings);
}
