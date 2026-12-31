import { useState, useEffect, useMemo } from "react";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/contexts/SettingsContext";
import { entryDateProblem, useBooksConfig } from "@/lib/books";
import type { AttendanceStatus } from "@/hooks/useAttendance";
import type { BankProfitInput } from "@/hooks/useBankProfits";
import type { AccountChargeInput } from "@/hooks/useAccountCharges";

export interface DbMeeting {
  id: string;
  meeting_date: string;
  agenda: string;
  decisions: string | null;
  /** Where it was held (null for meetings recorded before the venue was kept). */
  venue: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbUpcomingMeeting {
  id: string;
  meeting_date: string;
  meeting_time: string | null;
  venue: string | null;
  created_at: string;
}

export interface MeetingFormData {
  meeting_date: string;
  agenda: string;
  decisions?: string;
  venue?: string;
}

export interface UpcomingMeetingFormData {
  meeting_date: string;
  meeting_time?: string;
  venue?: string;
}

// A meeting recorded within this many days of the scheduled date is that meeting, held on another day.
const HELD_WITHIN_DAYS = 7;

/** Whole days between two dates (YYYY-MM-DD). */
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000;

/** Everything entered in Add New Meeting. */
export interface MeetingEntry extends MeetingFormData {
  /** Each member's mark, and the savings they paid (0 for none; an absent member's is not accepted). */
  members: { memberId: string; status: AttendanceStatus; amount: number }[];
  bankProfit?: BankProfitInput | null;
  bankCharges?: AccountChargeInput[];
}

// The meeting with its attendance, savings (which also go on each member's balance), bank profit and
// bank charges, in one statement: all of it is saved or none of it, whatever happens meanwhile. No
// row comes back when a profit year was distributed, or its SMS charge recorded, since the form was checked.
const SAVE_MEETING_SQL = `
  WITH bp AS (
    SELECT $9::numeric AS amount, $10::date AS credited_on, $11::int AS profit_year WHERE $9::numeric > 0
  ),
  bc AS (
    SELECT * FROM unnest($12::text[], $13::numeric[], $14::date[], $15::int[], $16::text[]) AS t(kind, amount, charged_on, profit_year, description)
  ),
  mt AS (
    INSERT INTO public.meetings (meeting_date, agenda, decisions, venue)
    SELECT $1::date, $2::text, $3::text, $4::text
    WHERE NOT EXISTS (SELECT 1 FROM public.profit_distributions d WHERE d.profit_year IN (SELECT profit_year FROM bp UNION ALL SELECT profit_year FROM bc))
      AND NOT EXISTS (SELECT 1 FROM public.account_charges a JOIN bc ON bc.kind = a.kind AND bc.profit_year = a.profit_year WHERE a.kind = 'sms')
    RETURNING *
  ),
  marks AS (
    SELECT * FROM unnest($5::uuid[], $6::text[], $7::numeric[]) AS t(member_id, status, amount)
  ),
  att AS (
    INSERT INTO public.attendance (meeting_id, member_id, present, on_leave, out_of_station)
    SELECT mt.id, k.member_id, k.status = 'present', k.status = 'leave', k.status = 'out' FROM mt, marks k
    RETURNING id
  ),
  paid AS (
    INSERT INTO public.monthly_contributions (member_id, meeting_id, amount, contribution_date)
    SELECT k.member_id, mt.id, k.amount, $8::date FROM mt, marks k WHERE k.amount > 0 AND k.status <> 'absent'
    RETURNING member_id, amount
  ),
  savings AS (
    UPDATE public.members m SET total_budget = COALESCE(m.total_budget, 0) + paid.amount FROM paid WHERE m.id = paid.member_id
    RETURNING m.id
  ),
  profit AS (
    INSERT INTO public.bank_profits (meeting_id, amount, credited_on, profit_year)
    SELECT mt.id, bp.amount, bp.credited_on, bp.profit_year FROM mt, bp RETURNING id
  ),
  charges AS (
    INSERT INTO public.account_charges (meeting_id, kind, amount, charged_on, profit_year, description)
    SELECT mt.id, bc.kind, bc.amount, bc.charged_on, bc.profit_year, bc.description FROM mt, bc RETURNING id
  )
  SELECT * FROM mt`;

/** What a meeting holds that the figures are worked out from. */
export interface MeetingFigures {
  /** Savings paid at the meeting: how many members, and the total. */
  payers: number;
  savings: number;
  bankProfit: number;
  bankCharges: number;
  /** Members marked absent: each is an absence charge, part of the year's profit. */
  absent: number;
  /** Of those, members who have left MSO: their marks can't be changed. */
  absentLeavers: number;
  /** The meeting's year has been distributed. */
  distributed: boolean;
}

/**
 * What stops a meeting being deleted, or null when it can be (user, 2026-12-25: a delete never
 * changes the figures). Deleting one takes its attendance with it, and so its absence charges, and
 * would leave its money in the books with no meeting.
 */
export async function meetingFigures(id: string): Promise<MeetingFigures | null> {
  const [r] = await dbQuery<Record<keyof MeetingFigures, unknown>>(
    `SELECT (SELECT COUNT(*) FROM public.monthly_contributions c WHERE c.meeting_id = m.id AND c.amount <> 0)::int AS payers,
       (SELECT COALESCE(SUM(c.amount), 0) FROM public.monthly_contributions c WHERE c.meeting_id = m.id) AS savings,
       (SELECT COALESCE(SUM(b.amount), 0) FROM public.bank_profits b WHERE b.meeting_id = m.id) AS "bankProfit",
       (SELECT COALESCE(SUM(a.amount), 0) FROM public.account_charges a WHERE a.meeting_id = m.id) AS "bankCharges",
       (SELECT COUNT(*) FROM public.attendance a WHERE a.meeting_id = m.id AND NOT a.present AND NOT a.on_leave AND NOT a.out_of_station)::int AS absent,
       (SELECT COUNT(*) FROM public.attendance a JOIN public.members x ON x.id = a.member_id
         WHERE a.meeting_id = m.id AND NOT a.present AND NOT a.on_leave AND NOT a.out_of_station AND x.left_on IS NOT NULL)::int AS "absentLeavers",
       EXISTS (SELECT 1 FROM public.profit_distributions d WHERE d.profit_year = EXTRACT(YEAR FROM m.meeting_date)::int) AS distributed
     FROM public.meetings m WHERE m.id = $1`,
    [id],
  );
  if (!r) return null;
  const f: MeetingFigures = {
    payers: Number(r.payers), savings: Number(r.savings), bankProfit: Number(r.bankProfit), bankCharges: Number(r.bankCharges),
    absent: Number(r.absent), absentLeavers: Number(r.absentLeavers), distributed: !!r.distributed,
  };
  return f.payers || f.bankProfit || f.bankCharges || f.absent ? f : null;
}

export function useMeetings() {
  const [meetings, setMeetings] = useState<DbMeeting[]>([]);
  const [upcomingMeetings, setUpcomingMeetings] = useState<DbUpcomingMeeting[]>([]);
  const [pastSchedules, setPastSchedules] = useState<DbUpcomingMeeting[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { config: books, loading: booksLoading } = useBooksConfig();
  const { toast } = useToast();
  const { settings } = useSettings();

  const fetchMeetings = async () => {
    setIsLoading(true);
    try {
      const data = await dbQuery<DbMeeting>('SELECT * FROM public.meetings ORDER BY meeting_date DESC');
      setMeetings(data);
    } catch {
      toast({ title: "Error", description: "Failed to load meetings", variant: "destructive" });
    }
    setIsLoading(false);
  };

  const fetchUpcomingMeetings = async () => {
    try {
      const data = await dbQuery<DbUpcomingMeeting>(
        "SELECT * FROM public.upcoming_meetings WHERE meeting_date >= CURRENT_DATE ORDER BY meeting_date ASC"
      );
      setUpcomingMeetings(data);
      setPastSchedules(await dbQuery<DbUpcomingMeeting>(
        "SELECT * FROM public.upcoming_meetings WHERE meeting_date < CURRENT_DATE ORDER BY meeting_date ASC"
      ));
    } catch (err) {
      console.error("Error fetching upcoming meetings:", err);
    }
  };

  // Scheduled meetings whose day has passed with nothing recorded, oldest first. Not those on or
  // before the cut-over, which are in the paper registers and can't be entered here.
  const unrecordedMeetings = useMemo(
    () =>
      isLoading || booksLoading
        ? []
        : pastSchedules.filter(
            (s) =>
              (!books.cutoverDate || s.meeting_date.slice(0, 10) > books.cutoverDate) &&
              !meetings.some((m) => daysApart(m.meeting_date, s.meeting_date) <= HELD_WITHIN_DAYS),
          ),
    [pastSchedules, meetings, books.cutoverDate, isLoading, booksLoading],
  );

  /** Records a meeting with everything entered for it; null if nothing was saved (the message says why). */
  const addMeeting = async (entry: MeetingEntry): Promise<DbMeeting | null> => {
    try {
      const block = await entryDateProblem(entry.meeting_date, settings.dateFormat);
      if (block) { toast({ title: "Check the date", description: block, variant: "destructive" }); return null; }
      const { members, bankProfit, bankCharges = [] } = entry;
      const rows = await dbQuery<DbMeeting>(SAVE_MEETING_SQL, [
        entry.meeting_date, entry.agenda, entry.decisions || null, entry.venue?.trim() || null,
        members.map((m) => m.memberId), members.map((m) => m.status), members.map((m) => m.amount || 0), entry.meeting_date,
        bankProfit?.amount ?? 0, bankProfit?.creditedOn ?? null, bankProfit?.profitYear ?? null,
        bankCharges.map((c) => c.kind), bankCharges.map((c) => c.amount), bankCharges.map((c) => c.chargedOn), bankCharges.map((c) => c.profitYear),
        bankCharges.map((c) => c.description?.trim() || null),
      ]);
      if (!rows.length) {
        toast({ title: "Meeting not saved", description: "The year of its bank profit or bank charges has been distributed, or that year's SMS alert charges were recorded, since you opened this form. Nothing was saved.", variant: "destructive" });
        return null;
      }
      await fetchMeetings();
      return rows[0];
    } catch (err: any) {
      toast({ title: "Meeting not saved", description: err.message || "Failed to add meeting", variant: "destructive" });
      return null;
    }
  };

  const updateMeeting = async (id: string, formData: Partial<MeetingFormData>) => {
    try {
      if (formData.meeting_date) {
        const block = await entryDateProblem(formData.meeting_date, settings.dateFormat);
        if (block) { toast({ title: "Check the date", description: block, variant: "destructive" }); return false; }
      }
      await dbQuery(
        'UPDATE public.meetings SET meeting_date=$1, agenda=$2, decisions=$3 WHERE id=$4',
        [formData.meeting_date, formData.agenda, formData.decisions, id]
      );
      toast({ title: "Meeting Updated", description: "Meeting has been successfully updated." });
      await fetchMeetings();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to update meeting", variant: "destructive" });
      return false;
    }
  };

  const deleteMeeting = async (id: string) => {
    try {
      // The same checks as meetingFigures, in the statement itself.
      const rows = await dbQuery<{ id: string }>(
        `DELETE FROM public.meetings m WHERE m.id = $1
           AND NOT EXISTS (SELECT 1 FROM public.monthly_contributions c WHERE c.meeting_id = m.id AND c.amount <> 0)
           AND NOT EXISTS (SELECT 1 FROM public.bank_profits b WHERE b.meeting_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM public.account_charges a WHERE a.meeting_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM public.attendance a WHERE a.meeting_id = m.id AND NOT a.present AND NOT a.on_leave AND NOT a.out_of_station)
         RETURNING m.id`,
        [id],
      );
      if (!rows.length) {
        toast({ title: "Not deleted", description: "This meeting has money or absences recorded, so deleting it would change the figures.", variant: "destructive" });
        return false;
      }
      toast({ title: "Meeting Deleted", description: "Meeting has been removed." });
      await fetchMeetings();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to delete meeting", variant: "destructive" });
      return false;
    }
  };

  const addUpcomingMeeting = async (formData: UpcomingMeetingFormData) => {
    try {
      const rows = await dbQuery<DbUpcomingMeeting>(
        'INSERT INTO public.upcoming_meetings (meeting_date, meeting_time, venue) VALUES ($1,$2,$3) RETURNING *',
        [formData.meeting_date, formData.meeting_time || null, formData.venue || null]
      );
      toast({ title: "Meeting Scheduled", description: "Upcoming meeting has been scheduled." });
      await fetchUpcomingMeetings();
      return rows[0];
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to schedule meeting", variant: "destructive" });
      return null;
    }
  };

  const deleteUpcomingMeeting = async (id: string) => {
    try {
      await dbQuery('DELETE FROM public.upcoming_meetings WHERE id=$1', [id]);
      toast({ title: "Meeting Cancelled", description: "Upcoming meeting has been cancelled." });
      await fetchUpcomingMeetings();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to delete upcoming meeting", variant: "destructive" });
      return false;
    }
  };

  useEffect(() => { fetchMeetings(); fetchUpcomingMeetings(); }, []);

  return { meetings, upcomingMeetings, unrecordedMeetings, isLoading, fetchMeetings, fetchUpcomingMeetings, addMeeting, updateMeeting, deleteMeeting, addUpcomingMeeting, deleteUpcomingMeeting };
}
