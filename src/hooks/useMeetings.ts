import { useState, useEffect } from "react";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/contexts/SettingsContext";
import { cutoverBlock } from "@/lib/books";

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
  const [isLoading, setIsLoading] = useState(true);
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
    } catch (err) {
      console.error("Error fetching upcoming meetings:", err);
    }
  };

  const addMeeting = async (formData: MeetingFormData) => {
    try {
      const block = await cutoverBlock(formData.meeting_date, settings.dateFormat);
      if (block) { toast({ title: "Date is before the cut-over", description: block, variant: "destructive" }); return null; }
      const rows = await dbQuery<DbMeeting>(
        'INSERT INTO public.meetings (meeting_date, agenda, decisions, venue) VALUES ($1,$2,$3,$4) RETURNING *',
        [formData.meeting_date, formData.agenda, formData.decisions || null, formData.venue?.trim() || null]
      );
      toast({ title: "Meeting Added", description: "Meeting has been successfully recorded." });
      await fetchMeetings();
      return rows[0];
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to add meeting", variant: "destructive" });
      return null;
    }
  };

  const updateMeeting = async (id: string, formData: Partial<MeetingFormData>) => {
    try {
      if (formData.meeting_date) {
        const block = await cutoverBlock(formData.meeting_date, settings.dateFormat);
        if (block) { toast({ title: "Date is before the cut-over", description: block, variant: "destructive" }); return false; }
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

  return { meetings, upcomingMeetings, isLoading, fetchMeetings, fetchUpcomingMeetings, addMeeting, updateMeeting, deleteMeeting, addUpcomingMeeting, deleteUpcomingMeeting };
}
