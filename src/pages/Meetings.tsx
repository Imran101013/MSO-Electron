import { Card } from "@/components/ui/card";
import CountUp from "@/components/CountUp";
import { Button, buttonVariants } from "@/components/ui/button";
import { Plus, Clock, Loader2, Trash2, CalendarDays, MessageCircle, MapPin, Pencil, ChevronRight } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { toast } from "sonner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { differenceInCalendarDays, format, subDays } from "date-fns";
import { useSettings } from "@/contexts/SettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import ViewReportButton from "@/components/ViewReportButton";
import RowMenu from "@/components/RowMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import AmountsNote from "@/components/AmountsNote";
import { thisYearToDate } from "@/utils/accounting";
import UrduTextarea from "@/components/UrduTextarea";
import AwayTag from "@/components/AwayTag";
import { awayMarks, type AwayMark } from "@/lib/awayMarks";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DatePicker } from "@/components/ui/date-picker";
import { meetingFigures, useMeetings, DbMeeting, DbUpcomingMeeting, type MeetingFigures } from "@/hooks/useMeetings";
import { dbQuery } from "@/lib/db";
import { useMembers } from "@/hooks/useMembers";
import NamesakeNote from "@/components/NamesakeNote";
import { fullName, namesakesOf } from "@/lib/namesakes";
import { parseLocalDate } from "@/hooks/useLoans";
import { ATTENDANCE_LABEL, attendanceLockedYear, attendanceStatus, saveMeetingAttendance, useAttendance, type AttendanceStatus } from "@/hooks/useAttendance";
import { useContributions } from "@/hooks/useContributions";
import { buildMeetingShareMessage, formatMeetingMessage, getMeetingRecord, formatAmount, formatDay, formatTime, reserveLabel, type AmountRow, type MeetingRecord } from "@/utils/meetingShare";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { tinted, type Tone } from "@/lib/tones";
import { useBooksConfig } from "@/lib/books";
import { emitMeetingSaved, onMeetingSaved } from "@/lib/events";
import { TablePager, usePaged } from "@/components/TablePager";
import YearGroups from "@/components/YearGroups";
import { useEntryDates, useSettledYear, yearOfDay } from "@/lib/openYears";
import { bankProfitProblem } from "@/hooks/useBankProfits";
import { ACCOUNT_CHARGE_KINDS, ACCOUNT_CHARGE_LABEL, CHARGE_DESCRIPTION_MAX, accountChargeName, accountChargeProblem, type AccountChargeInput, type AccountChargeKind } from "@/hooks/useAccountCharges";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useOnce } from "@/hooks/useOnce";

const meetingSchema = z.object({ date: z.date(), venue: z.string().trim().min(1, "Venue is required"), agenda: z.string().min(1, "Agenda is required"), decisions: z.string().optional() });
// A scheduled meeting is an upcoming one: today or later (the Dashboard and the list here hide past dates).
const todayKey = () => format(new Date(), "yyyy-MM-dd");
const upcomingMeetingSchema = z.object({ date: z.date().refine((d) => format(d, "yyyy-MM-dd") >= todayKey(), "Choose today or a later date"), time: z.string().min(1, "Time is required"), venue: z.string().min(1, "Venue is required") });
type MeetingFormValues = z.infer<typeof meetingSchema>;
type UpcomingMeetingFormValues = z.infer<typeof upcomingMeetingSchema>;
interface MemberContribution { memberId: string; memberName: string; amount: number; status: AttendanceStatus; }
/** status null: not marked at this meeting (no attendance row). */
/** `leftOn`: the member has left MSO and was settled with their absences, so their mark stays as it is. */
interface AttendanceEditRow { memberId: string; name: string; status: AttendanceStatus | null; leftOn?: string | null; }
const NO_EDIT_ROWS: AttendanceEditRow[] = [];
const NO_RESERVE: MeetingRecord["reserve"] = [];
const NO_BANK_PROFITS: MeetingRecord["bankProfits"] = [];
/** One bank charge in Add New Meeting, as typed. */
type ChargeEntry = { amount: string; takenOn: Date | undefined; year: number | null; description?: string };
const NO_CHARGES: Record<AccountChargeKind, ChargeEntry> = {
  sms: { amount: "", takenOn: undefined, year: null },
  cheque_book: { amount: "", takenOn: undefined, year: null },
  other: { amount: "", takenOn: undefined, year: null, description: "" },
};
type ShareResult = { opened?: "app" | "web"; copied?: boolean; error?: string };
type WhatsAppBridge = { shareWhatsApp?: (text: string) => Promise<ShareResult> };
type MarkCounts = Record<AttendanceStatus, number>;

/** A field's label: 11px semibold, above its control (the error colour still applies). */
const FIELD_LABEL = "text-label-sm font-semibold leading-[15px]";
/** Days from today to a scheduled meeting, for its "In 5 days" chip. */
const daysUntil = (key: string) => differenceInCalendarDays(parseLocalDate(key.slice(0, 10)), new Date());
const inDays = (n: number) => (n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`);
/** "21 present · 2 absent · 2 leave · 1 out" for a meeting's row (marks with none are left out). */
const marksLine = (t: MarkCounts) =>
  [`${t.present} present`, t.absent && `${t.absent} absent`, t.leave && `${t.leave} leave`, t.out && `${t.out} out`]
    .filter(Boolean)
    // Each count kept whole when a narrow window wraps the line.
    .map((part, i) => (
      <Fragment key={i}>
        {i > 0 && " · "}
        <span className="whitespace-nowrap">{part}</span>
      </Fragment>
    ));

export default function Meetings() {
  const { meetings, upcomingMeetings, unrecordedMeetings, isLoading, addMeeting, deleteMeeting, addUpcomingMeeting, deleteUpcomingMeeting } = useMeetings();
  const { members, isLoading: membersLoading } = useMembers();
  const namesakes = useMemo(() => namesakesOf(members), [members]);
  const { attendance, fetchAttendance } = useAttendance();
  const { contributions, fetchContributions } = useContributions();
  // The year lines and the meeting rows total each meeting's collections and count its marks; a
  // change to a meeting's attendance can change them.
  useEffect(() => onMeetingSaved(() => { fetchContributions(); fetchAttendance(); }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const { settledYear } = useSettledYear();
  const entryDates = useEntryDates();
  const { settings } = useSettings();
  const { config: books } = useBooksConfig();
  const { isAdmin } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [isAddOpen, setIsAddOpen] = useState(false);
  // Asking before Add New Meeting is closed with something typed in it.
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // What was typed for a meeting on a date that already has one, while asking whether to save a second.
  const [secondMeeting, setSecondMeeting] = useState<MeetingFormValues | null>(null);
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [viewMeetingId, setViewMeetingId] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [meetingToDelete, setMeetingToDelete] = useState<DbMeeting | null>(null);
  // What stops that meeting being deleted (null: nothing, so the dialog asks to confirm).
  const [deleteBlock, setDeleteBlock] = useState<MeetingFigures | null>(null);
  const [upcomingToDelete, setUpcomingToDelete] = useState<DbUpcomingMeeting | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Which WhatsApp share is being prepared: Share Latest Meeting, or the one in Meeting Details.
  const [sharing, setSharing] = useState<"latest" | "details" | null>(null);
  const [memberContributions, setMemberContributions] = useState<MemberContribution[]>([]);
  const [viewRecord, setViewRecord] = useState<MeetingRecord | null>(null);
  // Attendance of the meeting being viewed, while it is being edited (null when not editing).
  const [attendanceEdit, setAttendanceEdit] = useState<AttendanceEditRow[] | null>(null);
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);
  // The bank's profit reported at this meeting (optional): the amount, the day the bank credited it
  // (the meeting date unless set) and the year it is for (that day's year unless set).
  const [bankAmount, setBankAmount] = useState("");
  const [bankCreditedOn, setBankCreditedOn] = useState<Date | undefined>(undefined);
  const [bankYear, setBankYear] = useState<number | null>(null);
  // The bank's own charges reported at this meeting (optional): the yearly SMS alert charge and a
  // cheque book's charge, and any other with a description, each with the day the bank took it (the meeting date unless set) and the
  // year whose profit it comes off (that day's year unless set).
  const [charges, setCharges] = useState<Record<AccountChargeKind, ChargeEntry>>(NO_CHARGES);
  // The bank's profit and charges are folded away in Add New Meeting: most meetings have none.
  const [bankOpen, setBankOpen] = useState(false);
  const setCharge = (kind: AccountChargeKind, patch: Partial<ChargeEntry>) =>
    setCharges((prev) => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));
  const upcomingPaged = usePaged(upcomingMeetings);
  const addPaged = usePaged(memberContributions, isAddOpen ? "open" : "closed");
  // Only one meeting's details are open at a time, so their lists are paged here.
  const editPaged = usePaged(attendanceEdit ?? NO_EDIT_ROWS, attendanceEdit ? viewMeetingId : null);
  const reservePaged = usePaged(viewRecord?.reserve ?? NO_RESERVE, viewRecord?.meeting.id ?? null);
  const bankProfitsPaged = usePaged(viewRecord?.bankProfits ?? NO_BANK_PROFITS, viewRecord?.meeting.id ?? null);
  // A member who paid savings at the open meeting can't be changed to absent: no contribution is
  // accepted from an absent member. (One already marked absent, from before this rule, is left be.)
  const paidAtViewed = new Set((viewRecord?.savings ?? []).filter((s) => Number(s.amount) > 0).map((s) => s.memberId));
  const absentAtViewed = new Set((viewRecord?.attendance ?? []).filter((a) => !a.present && !a.onLeave && !a.outOfStation).map((a) => a.memberId));
  const paidSoNotAbsent = (memberId: string) => paidAtViewed.has(memberId) && !absentAtViewed.has(memberId);

  // Each meeting's marks and savings collected, for the All Meetings rows and year lines (from the
  // attendance and contributions the hooks above load).
  const marksAt = useMemo(() => {
    const byMeeting = new Map<string, MarkCounts>();
    for (const a of attendance) {
      const t = byMeeting.get(a.meeting_id) ?? { present: 0, absent: 0, leave: 0, out: 0 };
      t[attendanceStatus(a)] += 1;
      byMeeting.set(a.meeting_id, t);
    }
    return byMeeting;
  }, [attendance]);
  const collectedAt = useMemo(() => {
    const byMeeting = new Map<string, number>();
    for (const c of contributions) if (c.meeting_id) byMeeting.set(c.meeting_id, (byMeeting.get(c.meeting_id) ?? 0) + Number(c.amount));
    return byMeeting;
  }, [contributions]);

  const form = useForm<MeetingFormValues>({ resolver: zodResolver(meetingSchema), defaultValues: { date: undefined, venue: "", agenda: "", decisions: "" } });
  const scheduleForm = useForm<UpcomingMeetingFormValues>({ resolver: zodResolver(upcomingMeetingSchema), defaultValues: { date: undefined, time: "", venue: "" } });
  // Members who left MSO aren't at later meetings.
  const approvedMembers = members.filter((m) => !m.left_on);
  const leftOn = new Map(members.filter((m) => m.left_on).map((m) => [m.id, String(m.left_on).slice(0, 10)]));

  // Meetings set up with Schedule Meeting (date and venue), loaded when Add New Meeting opens.
  const [schedules, setSchedules] = useState<{ meeting_date: string; venue: string }[]>([]);
  // Where the venue filled in came from, shown under the field until it is typed over.
  const [venueFrom, setVenueFrom] = useState<string | null>(null);
  const scheduledNote = (key: string) => `From the meeting scheduled for ${formatDay(key, settings)}`;
  // Fills in the venue unless it has been typed in by hand.
  const fillVenue = (venue: string, from: string | null) => {
    if (form.getFieldState("venue").isDirty) return;
    form.resetField("venue", { defaultValue: venue });
    setVenueFrom(venue ? from : null);
  };

  // `forDate`: the scheduled meeting being recorded (Record, beside "not recorded yet").
  const handleOpenAddDialog = (forDate?: string) => {
    setMemberContributions(approvedMembers.map(m => ({ memberId: m.id, memberName: m.name, amount: 0, status: "present" })));
    setBankAmount("");
    setBankCreditedOn(undefined);
    setBankYear(null);
    setCharges(NO_CHARGES);
    setBankOpen(false);
    setIsAddOpen(true);
    // A fresh form each time (nothing typed before a Cancel); until the schedule loads, the venue is
    // where the last meeting was.
    form.reset({ date: forDate ? parseLocalDate(forDate) : undefined, venue: "", agenda: "", decisions: "" });
    const last = meetings.find((m) => m.venue?.trim());
    fillVenue(last?.venue ?? "", last ? `Same as the last meeting (${formatDay(last.meeting_date, settings)})` : null);
    // The venue set in Schedule Meeting. Past schedules count too: a meeting is often entered a day
    // or two after it is held. The one being recorded is the latest scheduled on or before today
    // that has no meeting yet, else the next one.
    dbQuery<{ meeting_date: string; venue: string }>(
      "SELECT meeting_date::text AS meeting_date, venue FROM public.upcoming_meetings WHERE COALESCE(TRIM(venue), '') <> '' ORDER BY meeting_date, created_at",
    )
      .then((rows) => {
        setSchedules(rows);
        const recorded = new Set(meetings.map((m) => m.meeting_date.slice(0, 10)));
        const today = format(new Date(), "yyyy-MM-dd");
        const open = rows.filter((r) => !recorded.has(r.meeting_date.slice(0, 10)));
        const due = (forDate ? open.find((r) => r.meeting_date.slice(0, 10) === forDate) : undefined) ?? [...open].reverse().find((r) => r.meeting_date <= today) ?? open.find((r) => r.meeting_date > today);
        if (due) fillVenue(due.venue, scheduledNote(due.meeting_date));
      })
      .catch(() => setSchedules([]));
  };

  // Anything typed or marked in Add New Meeting (not the date and venue it filled in itself).
  const addHasEntries =
    Object.keys(form.formState.dirtyFields).length > 0 ||
    bankAmount.trim() !== "" || !!bankCreditedOn || bankYear !== null ||
    ACCOUNT_CHARGE_KINDS.some((kind) => charges[kind].amount.trim() !== "" || !!charges[kind].takenOn || charges[kind].year !== null || !!charges[kind].description?.trim()) ||
    memberContributions.some((mc) => mc.amount > 0 || mc.status !== "present");

  // The bank's figures typed so far, for the line they are folded into.
  const bankEntered = [
    ...(bankAmount.trim() ? [`bank profit ${bankAmount.trim()}`] : []),
    ...ACCOUNT_CHARGE_KINDS.filter((kind) => charges[kind].amount.trim()).map((kind) => `${kind === "sms" ? "SMS alerts" : kind === "other" ? "miscellaneous" : "cheque book"} ${charges[kind].amount.trim()}`),
  ];

  // Esc, a click outside, the X and Cancel: asks first when something would be lost, and waits for a
  // save that is running.
  const closeAddDialog = () => {
    if (isSubmitting) return;
    if (addHasEntries) setConfirmDiscard(true);
    else setIsAddOpen(false);
  };

  // The Dashboard's "Add New Meeting" comes here with { open: "add-meeting" }: open the dialog once
  // the members and meetings have loaded (it is filled from them), then drop the request so a
  // reload or Back doesn't open it again.
  const openRequest = useRef<string | null>(null);
  useEffect(() => {
    if (isLoading || membersLoading) return;
    const request = location.state as { open?: string; date?: string } | null;
    if (request?.open !== "add-meeting" || openRequest.current === location.key) return;
    openRequest.current = location.key;
    if (isAdmin) handleOpenAddDialog(request.date);
    navigate(location.pathname, { replace: true, state: null });
  }, [location, isLoading, membersLoading, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickMeetingDate = (date: Date | undefined, onChange: (d: Date | undefined) => void) => {
    onChange(date);
    const key = date ? format(date, "yyyy-MM-dd") : null;
    const scheduled = schedules.find((s) => s.meeting_date.slice(0, 10) === key);
    if (scheduled) fillVenue(scheduled.venue, scheduledNote(scheduled.meeting_date));
  };

  // No contribution is accepted from a member marked absent: one who asked the committee
  // beforehand (on leave) or is out of station may send it. Marking someone absent clears their amount.
  const updateContribution = (memberId: string, field: 'amount' | 'status', value: number | AttendanceStatus) =>
    setMemberContributions(prev => prev.map(mc => mc.memberId !== memberId ? mc : value === "absent" ? { ...mc, status: "absent", amount: 0 } : { ...mc, [field]: value }));

  // Nothing is saved unless all of it is (addMeeting's one statement), and the form stays open with
  // what was typed when it isn't.
  const onSubmit = (data: MeetingFormValues) => submitMeeting(data, false);
  const submitMeeting = useOnce(async (data: MeetingFormValues, secondOk: boolean) => {
    setIsSubmitting(true);
    try {
      const sameDay = secondOk ? [] : await dbQuery("SELECT 1 FROM public.meetings WHERE meeting_date = $1::date LIMIT 1", [format(data.date, "yyyy-MM-dd")]);
      if (sameDay.length) setSecondMeeting(data);
      else await saveMeeting(data);
    } catch (err) {
      toast.error("Meeting not saved", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setIsSubmitting(false);
    }
  });

  const saveMeeting = async (data: MeetingFormValues) => {
    const dateString = format(data.date, "yyyy-MM-dd");
    // The bank profit is checked before anything is saved, so a wrong entry doesn't leave half a meeting.
    const bankValue = bankAmount.trim() === "" ? 0 : Number(bankAmount.replace(/,/g, ""));
    const creditedOn = bankCreditedOn ? format(bankCreditedOn, "yyyy-MM-dd") : dateString;
    const bankInput = { amount: bankValue, creditedOn, profitYear: bankYear ?? Number(creditedOn.slice(0, 4)), meetingDate: dateString };
    if (bankAmount.trim() !== "") {
      const problem = await bankProfitProblem(bankInput, settings.dateFormat);
      if (problem) { toast.error("Bank profit not recorded", { description: problem }); return; }
    }
    // So are the bank charges.
    if (charges.other.description?.trim() && charges.other.amount.trim() === "") {
      toast.error("Miscellaneous charges not recorded", { description: "Enter the amount the bank took, or clear the description." });
      return;
    }
    const chargeInputs: AccountChargeInput[] = ACCOUNT_CHARGE_KINDS.filter((kind) => charges[kind].amount.trim() !== "").map((kind) => {
      const c = charges[kind];
      const chargedOn = c.takenOn ? format(c.takenOn, "yyyy-MM-dd") : dateString;
      return { kind, description: c.description?.trim() || null, amount: Number(c.amount.replace(/,/g, "")), chargedOn, profitYear: c.year ?? Number(chargedOn.slice(0, 4)), meetingDate: dateString };
    });
    for (const input of chargeInputs) {
      const problem = await accountChargeProblem(input, settings.dateFormat);
      if (problem) { toast.error(`${ACCOUNT_CHARGE_LABEL[input.kind]} not recorded`, { description: problem }); return; }
    }
    const accepted = memberContributions.map(mc => ({ memberId: mc.memberId, status: mc.status, amount: mc.status === "absent" ? 0 : mc.amount }));
    const saved = await addMeeting({
      meeting_date: dateString, venue: data.venue, agenda: data.agenda, decisions: data.decisions,
      members: accepted, bankProfit: bankValue > 0 ? bankInput : null, bankCharges: chargeInputs,
    });
    if (!saved) return;
    toast.success(`Meeting added! Total: ${settings.currency} ${accepted.reduce((s, c) => s + c.amount, 0).toLocaleString()}`);
    emitMeetingSaved();
    setIsAddOpen(false); form.reset(); setMemberContributions([]);
  };

  const onScheduleSubmit = useOnce(async (data: UpcomingMeetingFormValues) => {
    setIsSubmitting(true);
    await addUpcomingMeeting({ meeting_date: format(data.date, "yyyy-MM-dd"), meeting_time: data.time, venue: data.venue });
    setIsSubmitting(false); setIsScheduleOpen(false); scheduleForm.reset();
  });

  const handleDeleteClick = async (meeting: DbMeeting) => {
    try {
      setDeleteBlock(await meetingFigures(meeting.id));
      setMeetingToDelete(meeting);
      setDeleteDialogOpen(true);
    } catch (err) {
      toast.error("Unable to check the meeting", { description: err instanceof Error ? err.message : String(err) });
    }
  };

  // Same record the WhatsApp message is built from, so the dialog and the message always agree.
  const handleViewMeeting = async (meeting: DbMeeting) => {
    setViewMeetingId(meeting.id);
    setViewRecord(null);
    setAttendanceEdit(null);
    try {
      setViewRecord(await getMeetingRecord(meeting));
    } catch (err) {
      toast.error("Unable to load meeting details", { description: err instanceof Error ? err.message : String(err) });
    }
  };

  // Everyone who had joined by the meeting, with their mark (or none, if they weren't marked).
  const startAttendanceEdit = async (record: MeetingRecord) => {
    const lockedYear = await attendanceLockedYear(record.meeting.id).catch(() => null);
    if (lockedYear !== null) {
      toast.error("Attendance can't be changed", { description: `The ${lockedYear} profit has already been distributed with this meeting's absence charges.` });
      return;
    }
    const marked = new Map(record.attendance.map((a) => [a.memberId, attendanceStatus({ present: a.present, on_leave: a.onLeave, out_of_station: a.outOfStation })]));
    const roster = [
      ...record.savings.map((s) => ({ memberId: s.memberId, name: s.name })),
      ...record.attendance.filter((a) => !record.savings.some((s) => s.memberId === a.memberId)),
    ];
    setAttendanceEdit(roster.map((r) => ({ memberId: r.memberId, name: r.name, status: marked.get(r.memberId) ?? null, leftOn: leftOn.get(r.memberId) ?? null })));
  };

  const saveAttendanceEdit = async (meeting: DbMeeting) => {
    if (!attendanceEdit) return;
    const paidButAbsent = attendanceEdit.filter((r) => r.status === "absent" && paidSoNotAbsent(r.memberId)).map((r) => r.name);
    if (paidButAbsent.length) {
      toast.error("Attendance not saved", { description: `${paidButAbsent.join(", ")} paid savings at this meeting, so can't be marked absent. Mark them On leave if they asked the committee beforehand, or Out of station if they were out of station.` });
      return;
    }
    setIsSavingAttendance(true);
    try {
      const rows = attendanceEdit.flatMap((r) => (r.status && !r.leftOn ? [{ memberId: r.memberId, status: r.status }] : []));
      const res = await saveMeetingAttendance(meeting.id, rows);
      if (!res.saved) {
        toast.error("Attendance not saved", { description: `The ${meeting.meeting_date.slice(0, 4)} profit has already been distributed with this meeting's absence charges.` });
        return;
      }
      toast.success("Attendance updated", { description: res.changed ? `${res.changed} member${res.changed === 1 ? "" : "s"} changed.` : "Nothing was changed." });
      setAttendanceEdit(null);
      setViewRecord(await getMeetingRecord(meeting));
      if (res.changed) emitMeetingSaved();
    } catch (err) {
      toast.error("Unable to save attendance", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setIsSavingAttendance(false);
    }
  };

  // Opens WhatsApp with a meeting's record typed in; the admin chooses who to send it to. From
  // Meeting Details the record already on screen is sent, so the message matches the dialog.
  const shareMeeting = async (from: "latest" | "details", meeting: DbMeeting, record?: MeetingRecord) => {
    const api = (window as unknown as { electronAPI?: WhatsAppBridge }).electronAPI;
    if (!api?.shareWhatsApp) {
      toast.error("Unable to open WhatsApp", { description: "Sharing is available in the desktop app." });
      return;
    }
    setSharing(from);
    try {
      const res = await api.shareWhatsApp(record ? formatMeetingMessage(record, settings) : await buildMeetingShareMessage(meeting, settings));
      if (res.error) toast.error("Unable to open WhatsApp", { description: res.error });
      else if (res.copied) toast.success("Meeting record copied", { description: "Press Ctrl+V in WhatsApp to paste it.", duration: 15000 });
    } catch (err) {
      toast.error("Unable to prepare the meeting record", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSharing(null);
    }
  };

  const shareLatestMeeting = () => {
    if (meetings.length === 0) {
      toast.error("No meetings", { description: "There is no meeting to share yet." });
      return;
    }
    shareMeeting("latest", meetings.reduce((a, b) => (b.meeting_date > a.meeting_date ? b : a), meetings[0]));
  };

  const viewedMeeting = meetings.find(m => m.id === viewMeetingId);

  if (isLoading || membersLoading) return <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin text-tone" /></div>;

  // The savings the Add New Meeting table will record (an absent member's amount is never taken).
  const addTotal = memberContributions.reduce((s, mc) => s + (mc.status === "absent" ? 0 : mc.amount), 0);
  const absenceCharge = Math.max(0, Number(settings.absencePenaltyPerMeeting) || 0);

  // The body of a meeting's Meeting Details dialog: the record its WhatsApp message is built from.
  const renderDetails = (meeting: DbMeeting) => {
    const record = viewRecord;
    if (!viewedMeeting) return null;
    if (!record || record.meeting.id !== meeting.id) {
      return (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-tone" />
        </div>
      );
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5">
        {/* Agenda and decisions */}
        <div className={cn("grid gap-4 rounded-lg border border-border bg-muted/60 p-3", viewedMeeting.decisions && "sm:grid-cols-2")}>
          <div>
            <p className="text-label-sm text-muted-foreground">Agenda</p>
            <p className="mt-0.5 whitespace-pre-line text-body-md text-foreground">{viewedMeeting.agenda}</p>
          </div>
          {viewedMeeting.decisions && (
            <div className="border-t border-border pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <p className="text-label-sm text-muted-foreground">Decisions</p>
              <p className="mt-0.5 whitespace-pre-line text-body-md text-foreground">{viewedMeeting.decisions}</p>
            </div>
          )}
        </div>

        {/* Attendance */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <SectionTitle className="mb-0">
              Attendance
              {record.attendance.length ? <span className="figure">: {record.presentCount} of {record.attendance.length} present</span> : ""}
            </SectionTitle>
            {isAdmin && !attendanceEdit && (
              <Button variant="outline" size="sm" onClick={() => startAttendanceEdit(record)}>
                <Pencil className="h-3.5 w-3.5" /> {record.attendance.length ? "Edit" : "Record"}
              </Button>
            )}
          </div>
          {attendanceEdit ? (
            <>
              <AttendanceTally
                statuses={attendanceEdit.map((r) => r.status)}
                onMarkAll={(s) =>
                  setAttendanceEdit(
                    (prev) =>
                      prev &&
                      prev.map((r) => ({
                        ...r,
                        status: r.leftOn || (s === "absent" && paidSoNotAbsent(r.memberId)) ? r.status : s,
                      })),
                  )
                }
              />
              <div className="overflow-hidden rounded-lg border border-border">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-4">Member</TableHead>
                      <TableHead className="w-[22rem] px-4">Attendance Mark</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {editPaged.rows.map((r) => (
                      <TableRow key={r.memberId} className={cn(r.status === "absent" && !r.leftOn && "bg-destructive-soft/20")}>
                        <TableCell className="truncate px-4 py-1.5 text-label-lg text-foreground" title={fullName(r.name, namesakes.get(r.memberId))}>
                          {r.name}
                          <NamesakeNote note={namesakes.get(r.memberId)} />
                        </TableCell>
                        <TableCell className="px-4 py-1.5">
                          {r.leftOn ? (
                            <span className="text-xs text-muted-foreground" title="Settled with this mark when they left MSO">
                              {r.status ? ATTENDANCE_LABEL[r.status] : "Not marked"} · left MSO <span className="figure">{formatDay(r.leftOn, settings)}</span>
                            </span>
                          ) : (
                            <AttendanceToggle
                              value={r.status}
                              memberName={fullName(r.name, namesakes.get(r.memberId))}
                              paid={paidSoNotAbsent(r.memberId)}
                              onChange={(s) => setAttendanceEdit((prev) => prev && prev.map((x) => (x.memberId === r.memberId ? { ...x, status: s } : x)))}
                            />
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <TablePager paged={editPaged} noun="members" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-2xl text-xs text-muted-foreground">
                  The <span className="figure">{record.meeting.meeting_date.slice(0, 4)}</span> absence charges follow these marks; On leave and Out of
                  station are never absences.
                  {attendanceEdit.some((r) => paidSoNotAbsent(r.memberId)) && " Members who paid savings at this meeting can't be marked Absent."}
                  {attendanceEdit.some((r) => !r.status) && " Members left unmarked stay unrecorded for this meeting."}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" disabled={isSavingAttendance} onClick={() => setAttendanceEdit(null)}>
                    Cancel
                  </Button>
                  <Button disabled={isSavingAttendance} onClick={() => saveAttendanceEdit(meeting)}>
                    {isSavingAttendance ? (
                      <>
                        <Loader2 className="animate-spin" /> Saving…
                      </>
                    ) : (
                      "Save attendance"
                    )}
                  </Button>
                </div>
              </div>
            </>
          ) : record.attendance.length === 0 ? (
            <p className="text-body-md text-muted-foreground">Attendance was not recorded for this meeting.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MarkSlip label="Present" value={record.presentCount} tone="emerald" />
                <MarkSlip label="Absent" value={record.absent.length} tone="rose" />
                <MarkSlip label="On leave" value={record.onLeave.length} tone="gold" />
                <MarkSlip label="Out of station" value={record.outOfStation.length} tone="sky" />
              </div>
              <div>
                <p className="mb-1.5 text-label-sm text-muted-foreground">
                  Absent members (<span className="figure">{record.absent.length}</span>)
                </p>
                {record.absent.length === 0 ? (
                  <p className="text-body-md text-muted-foreground">
                    {record.onLeave.length || record.outOfStation.length ? "None." : "None - all members were present."}
                  </p>
                ) : (
                  <NameList names={record.absent} resetKey={record.meeting.id} noun="absent members" />
                )}
              </div>
              {/* Members on leave or out of station have no list of their
                  own: they are tagged in the Savings table below. */}
            </>
          )}
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-2">
          {/* Savings */}
          <section>
            <SectionTitle>Savings</SectionTitle>
            {/* Absent members who paid nothing are left out (they are
                listed above). Members on leave or out of station stay in,
                tagged, whether or not they sent their savings; an absent
                member with an amount would be tagged Absent. */}
            <AmountTable
              namesakes={namesakes}
              rows={record.savings.filter((r) => {
                const mark = record.attendance.find((a) => a.memberId === r.memberId);
                return !(Number(r.amount) === 0 && mark?.present === false && !mark.onLeave && !mark.outOfStation);
              })}
              marks={awayMarks(record.attendance)}
              totalLabel="Total savings"
              empty="No savings were collected."
            />
          </section>

          {/* Loans collected */}
          <section>
            <SectionTitle>Loans collected</SectionTitle>
            <AmountTable namesakes={namesakes} rows={record.collected} totalLabel="Total collected" empty="No loan repayments were received." />
          </section>
        </div>

        <div className={cn("flex items-center justify-between gap-4 rounded-lg border px-4 py-3", tinted("emerald"))}>
          <span className="text-label-lg text-foreground">Total collected (savings + loans)</span>
          <span className="figure font-headline text-headline-md text-success"><CountUp value={formatAmount(record.totals.totalCollected)} /></span>
        </div>

        {(record.newLoans.length > 0 || record.reserve.length > 0 || record.bankProfits.length > 0 || record.accountCharges.length > 0) && (
          <div className="grid items-start gap-6 lg:grid-cols-2">
            {record.newLoans.length > 0 && (
              <section>
                <SectionTitle>New loans issued</SectionTitle>
                <AmountTable namesakes={namesakes} rows={record.newLoans} totalLabel="Total loans issued" empty="" />
              </section>
            )}

            {record.reserve.length > 0 && (
              <section>
                <SectionTitle>Reserve fund</SectionTitle>
                <div className="overflow-hidden rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-4">Entry</TableHead>
                        <TableHead className="num w-36 px-4">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {reservePaged.rows.map((t, i) => (
                        <TableRow key={reservePaged.offset + i}>
                          <TableCell className="px-4 text-body-md">{reserveLabel(t)}</TableCell>
                          <TableCell className={cn("num figure px-4 font-semibold", t.transaction_type === "expense" || Number(t.amount) < 0 ? "text-destructive" : "text-success")}>
                            {t.transaction_type === "expense" || Number(t.amount) < 0 ? "-" : "+"} {formatAmount(Math.abs(Number(t.amount)))}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePager paged={reservePaged} noun="reserve entries" />
                </div>
              </section>
            )}

            {record.bankProfits.length > 0 && (
              <section>
                <SectionTitle>Bank profit</SectionTitle>
                <div className="overflow-hidden rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-4">Entry</TableHead>
                        <TableHead className="num w-36 px-4">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {bankProfitsPaged.rows.map((b, i) => (
                        <TableRow key={bankProfitsPaged.offset + i}>
                          <TableCell className="px-4 text-body-md">
                            Bank profit for <span className="figure">{b.profit_year}</span>, credited{" "}
                            <span className="figure">{formatDay(b.credited_on, settings)}</span>
                          </TableCell>
                          <TableCell className="num figure px-4 font-semibold text-success">+ {formatAmount(b.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePager paged={bankProfitsPaged} noun="bank profits" />
                </div>
              </section>
            )}

            {record.accountCharges.length > 0 && (
              <section>
                <SectionTitle>Bank charges</SectionTitle>
                <div className="overflow-hidden rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-4">Entry</TableHead>
                        <TableHead className="num w-36 px-4">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {record.accountCharges.map((c, i) => (
                        <TableRow key={i}>
                          <TableCell className="px-4 text-body-md">
                            {accountChargeName(c)}, taken{" "}
                            <span className="figure">{formatDay(c.charged_on, settings)}</span>, off the{" "}
                            <span className="figure">{c.profit_year}</span> profit
                          </TableCell>
                          <TableCell className="num figure px-4 font-semibold text-destructive">- {formatAmount(c.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </section>
            )}
          </div>
        )}

        {record.next && (
          <section>
            <SectionTitle>Next meeting</SectionTitle>
            <div className="flex items-center gap-3 rounded-lg border border-border bg-field px-4 py-3">
              <CalendarDays className="h-4 w-4 shrink-0 text-tone" />
              <span className="figure text-body-md text-foreground">
                {[formatDay(record.next.meeting_date, settings), formatTime(record.next.meeting_time, settings), record.next.venue].filter(Boolean).join(" · ")}
              </span>
            </div>
          </section>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Page head */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="font-headline text-headline-lg text-foreground">Meeting Records</h1>
          <p className="text-body-md text-muted-foreground">
            Schedule and document meetings: attendance and savings contributions · <AmountsNote />
          </p>
        </div>
        {isAdmin && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <ViewReportButton
              request={{ kind: "meetings-register", period: thisYearToDate() }}
              label="Register (PDF)"
              title="Meetings & Attendance Register (PDF)"
              size="default"
            />
            <Button variant="outline" className="text-success" onClick={shareLatestMeeting} disabled={sharing !== null}>
              {sharing === "latest" ? <Loader2 className="animate-spin" /> : <MessageCircle />}
              Share Latest Meeting
            </Button>

            {/* Schedule Upcoming Meeting */}
            <Dialog open={isScheduleOpen} onOpenChange={setIsScheduleOpen}>
              <DialogTrigger asChild>
                <Button variant="outline">
                  <Clock /> Schedule Meeting
                </Button>
              </DialogTrigger>
              <DialogContent className="flex max-h-[92vh] max-w-xl flex-col gap-0 overflow-hidden p-0">
                <div className="shrink-0 border-b border-border px-5 py-3.5 pr-14">
                  <DialogTitle>Schedule Upcoming Meeting</DialogTitle>
                  <DialogDescription>Set the date, time and venue of the next meeting.</DialogDescription>
                </div>
                <Form {...scheduleForm}>
                  <form onSubmit={scheduleForm.handleSubmit(onScheduleSubmit)} className="flex min-h-0 flex-1 flex-col">
                    <div className="grid min-h-0 flex-1 grid-cols-12 content-start gap-3 overflow-y-auto p-5">
                      <FormField
                        control={scheduleForm.control}
                        name="date"
                        render={({ field }) => (
                          <FormItem className="col-span-7 space-y-1">
                            <FormLabel className={FIELD_LABEL}>Meeting Date</FormLabel>
                            <FormControl>
                              <DatePicker
                                date={field.value}
                                onDateChange={field.onChange}
                                placeholder="Select date"
                                disabledThrough={format(subDays(new Date(), 1), "yyyy-MM-dd")}
                              />
                            </FormControl>
                            <FormMessage className="text-xs" />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={scheduleForm.control}
                        name="time"
                        render={({ field }) => (
                          <FormItem className="col-span-5 space-y-1">
                            <FormLabel className={FIELD_LABEL}>Meeting Time</FormLabel>
                            <FormControl>
                              <Input type="time" {...field} className="figure" />
                            </FormControl>
                            <FormMessage className="text-xs" />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={scheduleForm.control}
                        name="venue"
                        render={({ field }) => (
                          <FormItem className="col-span-12 space-y-1">
                            <FormLabel className={FIELD_LABEL}>Venue</FormLabel>
                            <FormControl>
                              <UrduTextarea bilingual {...field} placeholder="Meeting venue…" className="resize-none" rows={3} />
                            </FormControl>
                            <FormMessage className="text-xs" />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
                      <span className="text-xs text-muted-foreground">Today or a later date</span>
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" onClick={() => setIsScheduleOpen(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                          {isSubmitting ? (
                            <>
                              <Loader2 className="animate-spin" /> Scheduling…
                            </>
                          ) : (
                            "Schedule Meeting"
                          )}
                        </Button>
                      </div>
                    </div>
                  </form>
                </Form>
              </DialogContent>
            </Dialog>

            {/* Add New Meeting */}
            <Dialog
              open={isAddOpen}
              onOpenChange={(o) => {
                if (o) handleOpenAddDialog();
                else closeAddDialog();
              }}
            >
              <DialogTrigger asChild>
                <Button>
                  <Plus /> Add New Meeting
                </Button>
              </DialogTrigger>
              <DialogContent className="flex max-h-[92vh] w-[calc(100vw-3rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0">
                <div className="shrink-0 border-b border-border px-5 py-3.5 pr-14">
                  <DialogTitle>Add New Meeting</DialogTitle>
                  <DialogDescription>Record the meeting, each member's attendance mark and savings contribution, and any bank profit.</DialogDescription>
                </div>
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
                    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
                      {/* Meeting information */}
                      <div className="grid grid-cols-12 items-start gap-3">
                        <FormField
                          control={form.control}
                          name="date"
                          render={({ field }) => (
                            <FormItem className="col-span-12 space-y-1 sm:col-span-3">
                              <FormLabel className={FIELD_LABEL}>Meeting Date</FormLabel>
                              <FormControl>
                                <DatePicker
                                  date={field.value}
                                  onDateChange={(d) => pickMeetingDate(d, field.onChange)}
                                  placeholder="Select date"
                                  {...entryDates}
                                />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="venue"
                          render={({ field }) => (
                            <FormItem className="col-span-12 space-y-1 sm:col-span-4">
                              <FormLabel className={FIELD_LABEL}>Venue</FormLabel>
                              <FormControl>
                                <Input {...field} placeholder="Where the meeting was held" />
                              </FormControl>
                              {venueFrom && field.value && !form.formState.dirtyFields.venue && (
                                <p className="text-body-sm text-muted-foreground">{venueFrom}</p>
                              )}
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="agenda"
                          render={({ field }) => (
                            <FormItem className="col-span-12 space-y-1 sm:col-span-5">
                              <FormLabel className={FIELD_LABEL}>Agenda</FormLabel>
                              <FormControl>
                                <Textarea
                                  {...field}
                                  placeholder="Meeting agenda…"
                                  className="max-h-40 min-h-8 resize-y [field-sizing:content]"
                                  rows={1}
                                />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="decisions"
                          render={({ field }) => (
                            <FormItem className="col-span-12 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Decisions Made</FormLabel>
                              <FormControl>
                                <Textarea
                                  {...field}
                                  placeholder="Decisions made during the meeting…"
                                  className="max-h-40 min-h-8 resize-y [field-sizing:content]"
                                  rows={1}
                                />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )}
                        />
                      </div>

                      {/* What the bank credited or took, folded away until it is wanted */}
                      <div className="flex flex-col gap-3">
                        <button
                          type="button"
                          aria-expanded={bankOpen}
                          onClick={() => setBankOpen((o) => !o)}
                          className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-border bg-muted/60 px-3 py-2 text-left transition-colors duration-100 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ChevronRight aria-hidden className={cn("h-4 w-4 shrink-0 text-tone transition-transform duration-200", bankOpen && "rotate-90")} />
                          <span className="text-label-lg text-foreground">Bank profit and charges (optional)</span>
                          <span className="figure text-body-sm text-muted-foreground">
                            {bankEntered.length > 0
                              ? `Entered: ${bankEntered.join(" · ")}`
                              : "Only if the bank has credited profit or taken a charge since the last meeting"}
                          </span>
                        </button>
                        {bankOpen && (
                          <>
                      {/* Bank profit reported at this meeting (optional) */}
                      <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/60 p-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                          <p className="text-label-lg text-foreground">Bank Profit</p>
                          <p className="text-body-sm text-muted-foreground">
                            Only if the bank has credited its profit on the account since the last meeting. Leave blank otherwise.
                          </p>
                        </div>
                        <div className="grid grid-cols-12 gap-3">
                          <div className="col-span-12 flex flex-col gap-1 sm:col-span-4">
                            <Label htmlFor="bankProfitAmount" className={cn(FIELD_LABEL, "text-muted-foreground")}>
                              Amount
                            </Label>
                            <Input
                              inputMode="decimal"
                              placeholder="0"
                              value={bankAmount}
                              onChange={(e) => setBankAmount(e.target.value)}
                              className="figure bg-card text-right"
                              id="bankProfitAmount"
                            />
                          </div>
                          <div className="col-span-12 flex flex-col gap-1 sm:col-span-4">
                            <p className={cn(FIELD_LABEL, "text-muted-foreground")}>Credited by the bank on</p>
                            <DatePicker
                              date={bankCreditedOn ?? form.watch("date")}
                              onDateChange={(d) => {
                                setBankCreditedOn(d);
                                setBankYear(null);
                              }}
                              placeholder="The meeting date"
                              disabledThrough={books.cutoverDate}
                              disabledAfter={entryDates.disabledAfter}
                              className="bg-card hover:bg-card"
                            />
                          </div>
                          <div className="col-span-12 flex flex-col gap-1 sm:col-span-4">
                            <p className={cn(FIELD_LABEL, "text-muted-foreground")}>Profit for the year</p>
                            {(() => {
                              const credited = bankCreditedOn ?? form.watch("date");
                              const y = credited ? credited.getFullYear() : new Date().getFullYear();
                              // Open: not yet shared out at an AGM (a closed year's profit is refused).
                              const yearLabel = (n: number) => `${n} (${settledYear !== null && n <= settledYear ? "closed" : "open"})`;
                              return (
                                <Select value={String(bankYear ?? y)} onValueChange={(v) => setBankYear(Number(v))}>
                                  <SelectTrigger className="figure bg-card">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value={String(y)} className="figure">
                                      {yearLabel(y)}
                                    </SelectItem>
                                    <SelectItem value={String(y - 1)} className="figure">
                                      {yearLabel(y - 1)}
                                    </SelectItem>
                                  </SelectContent>
                                </Select>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      {/* The bank's own charges reported at this meeting (optional) */}
                      <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/60 p-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                          <p className="text-label-lg text-foreground">Bank Charges</p>
                          <p className="text-body-sm text-muted-foreground">
                            Only if the bank has taken its yearly SMS alert charge, a charge for a cheque book, or any other charge, since the last meeting. They come off the year's profit before it is shared.
                          </p>
                        </div>
                        <div className="grid grid-cols-12 gap-x-3 gap-y-2">
                          {ACCOUNT_CHARGE_KINDS.map((kind) => {
                            const c = charges[kind];
                            const taken = c.takenOn ?? form.watch("date");
                            const y = taken ? taken.getFullYear() : new Date().getFullYear();
                            // Open: not yet shared out at an AGM (a charge on a closed year is refused).
                            const yearLabel = (n: number) => `${n} (${settledYear !== null && n <= settledYear ? "closed" : "open"})`;
                            const id = `charge-${kind}`;
                            return (
                              <Fragment key={kind}>
                                <div className="col-span-12 flex flex-col gap-1 sm:col-span-4">
                                  <Label htmlFor={id} className={cn(FIELD_LABEL, "text-muted-foreground")}>
                                    {kind === "sms" ? "SMS alerts Charges" : kind === "other" ? "Miscellaneous charges" : "Cheque book charges"}
                                  </Label>
                                  <Input
                                    inputMode="decimal"
                                    placeholder="0"
                                    value={c.amount}
                                    onChange={(e) => setCharge(kind, { amount: e.target.value })}
                                    className="figure bg-card text-right"
                                    id={id}
                                  />
                                </div>
                                <div className="col-span-6 flex flex-col gap-1 sm:col-span-4">
                                  <p className={cn(FIELD_LABEL, "text-muted-foreground")}>Taken by the bank on</p>
                                  <DatePicker
                                    date={taken}
                                    onDateChange={(d) => setCharge(kind, { takenOn: d, year: null })}
                                    placeholder="The meeting date"
                                    disabledThrough={books.cutoverDate}
                                    disabledAfter={entryDates.disabledAfter}
                                    className="bg-card hover:bg-card"
                                  />
                                </div>
                                <div className="col-span-6 flex flex-col gap-1 sm:col-span-4">
                                  <p className={cn(FIELD_LABEL, "text-muted-foreground")}>Comes off the profit of</p>
                                  <Select value={String(c.year ?? y)} onValueChange={(v) => setCharge(kind, { year: Number(v) })}>
                                    <SelectTrigger className="figure bg-card" aria-label={`Year whose profit the ${ACCOUNT_CHARGE_LABEL[kind].toLowerCase()} comes off`}>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value={String(y)} className="figure">
                                        {yearLabel(y)}
                                      </SelectItem>
                                      <SelectItem value={String(y - 1)} className="figure">
                                        {yearLabel(y - 1)}
                                      </SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                {kind === "other" && (
                                  <div className="col-span-12 flex flex-col gap-1">
                                    <Label htmlFor="charge-other-description" className={cn(FIELD_LABEL, "text-muted-foreground")}>
                                      Description of the miscellaneous charges
                                    </Label>
                                    <Input
                                      id="charge-other-description"
                                      placeholder="What the bank took them for, e.g. account statement fee"
                                      maxLength={CHARGE_DESCRIPTION_MAX}
                                      value={c.description ?? ""}
                                      onChange={(e) => setCharge(kind, { description: e.target.value })}
                                      className="bg-card"
                                    />
                                  </div>
                                )}
                              </Fragment>
                            );
                          })}
                        </div>
                      </div>

                          </>
                        )}
                      </div>

                      {/* Attendance and contributions */}
                      <section className="flex flex-col gap-2">
                        {/* The counts and Mark all buttons are left out here (hidden on 2026-12-07); they stay in
                            Meeting Details when attendance is edited. */}
                        <h3 className="font-headline text-title-md text-foreground">
                          Attendance &amp; Contributions (<span className="figure">{memberContributions.length}</span> members)
                        </h3>
                        <div className="overflow-hidden rounded-lg border border-border">
                          <Table className="table-fixed">
                            <TableHeader>
                              <TableRow>
                                <TableHead className="px-4">Member</TableHead>
                                <TableHead className="w-[22rem] px-4">Attendance Mark</TableHead>
                                <TableHead className="num w-44 px-4">Contribution</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {addPaged.rows.map((mc) => {
                                const absent = mc.status === "absent";
                                return (
                                  <TableRow key={mc.memberId} className={cn(absent && "bg-destructive-soft/20")}>
                                    <TableCell className="px-4 py-1.5">
                                      <span className="text-label-lg text-foreground">{mc.memberName}<NamesakeNote note={namesakes.get(mc.memberId)} /></span>
                                      {absent && absenceCharge > 0 && (
                                        <span className="figure ml-2 whitespace-nowrap text-body-sm text-destructive">
                                          {settings.currency} {absenceCharge.toLocaleString()} absence charge
                                        </span>
                                      )}
                                    </TableCell>
                                    <TableCell className="px-4 py-1.5">
                                      <AttendanceToggle value={mc.status} memberName={fullName(mc.memberName, namesakes.get(mc.memberId))} onChange={(s) => updateContribution(mc.memberId, "status", s)} />
                                    </TableCell>
                                    <TableCell className="num px-4 py-1.5">
                                      <Input
                                        type="number"
                                        placeholder={absent ? "Not accepted" : "0"}
                                        disabled={absent}
                                        title={absent ? "Absent without asking the committee: no contribution is accepted." : undefined}
                                        aria-label={`Contribution of ${fullName(mc.memberName, namesakes.get(mc.memberId))}`}
                                        value={mc.amount || ""}
                                        className={cn("figure ml-auto h-7 w-32 text-right", mc.amount > 0 && "font-semibold")}
                                        onChange={(e) => updateContribution(mc.memberId, "amount", Number(e.target.value) || 0)}
                                      />
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                            <TableFooter>
                              <TableRow>
                                <TableCell colSpan={2} className="px-4 text-label-lg">
                                  Total Savings Collected This Meeting
                                </TableCell>
                                <TableCell className="num figure px-4 text-label-lg text-success">{formatAmount(addTotal)}</TableCell>
                              </TableRow>
                            </TableFooter>
                          </Table>
                          <TablePager paged={addPaged} noun="members" />
                        </div>
                      </section>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
                      <span className="text-xs text-muted-foreground">Amounts in {settings.currency} · Absent members cannot contribute on meeting day</span>
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" onClick={closeAddDialog} disabled={isSubmitting}>
                          Cancel
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                          {isSubmitting ? (
                            <>
                              <Loader2 className="animate-spin" /> Saving…
                            </>
                          ) : (
                            "Save Meeting Record"
                          )}
                        </Button>
                      </div>
                    </div>
                  </form>
                </Form>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>

      {/* Upcoming Meetings */}
      <Card tone="violet" className="ledger-sheet overflow-hidden">
        <div className="flex items-baseline justify-between gap-3 px-4 pt-3">
          <h2 className="font-headline text-headline-md text-foreground">Upcoming Meetings</h2>
          {upcomingMeetings.length > 0 && <span className="figure text-xs text-muted-foreground"><CountUp value={upcomingMeetings.length} /> scheduled</span>}
        </div>
        {/* Scheduled meetings whose day has passed with nothing recorded. */}
        {unrecordedMeetings.length > 0 && (
          <ul className="flex flex-col gap-2 px-4 pt-3">
            {unrecordedMeetings.map((meeting) => {
              const when = [formatDay(meeting.meeting_date, settings), formatTime(meeting.meeting_time, settings)].filter(Boolean).join(" · ");
              return (
                <li key={meeting.id} className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-warning/40 bg-warning-soft px-3 py-2 text-warning-soft-foreground">
                  <p className="min-w-0 text-body-md">
                    <span className="figure font-semibold">{when}</span>
                    {meeting.venue && <> · {meeting.venue}</>}: not recorded yet
                  </p>
                  {isAdmin && (
                    <div className="flex shrink-0 gap-2">
                      <Button variant="outline" size="sm" className="text-label-sm" aria-label={`Record the meeting of ${when}`} onClick={() => handleOpenAddDialog(meeting.meeting_date.slice(0, 10))}>
                        Record
                      </Button>
                      <Button variant="danger" size="sm" className="text-label-sm" aria-label={`The meeting of ${when} was not held`} onClick={() => setUpcomingToDelete(meeting)}>
                        Not held
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {upcomingMeetings.length === 0 ? (
          <p className="px-4 pb-4 pt-1.5 text-body-md text-muted-foreground">
            No meeting is scheduled.
            {isAdmin && (
              <>
                {" "}
                <Button variant="link" className="text-body-md font-semibold" onClick={() => setIsScheduleOpen(true)}>
                  Schedule Meeting
                </Button>
              </>
            )}
          </p>
        ) : (
          <>
            <div className="stagger grid gap-3 p-4 pt-3 md:grid-cols-2">
              {upcomingPaged.rows.map((meeting, i) => {
                const when = [formatDay(meeting.meeting_date, settings), formatTime(meeting.meeting_time, settings)].filter(Boolean).join(" · ");
                return (
                  <div key={meeting.id} className="flex items-center justify-between gap-3 rounded-sm border border-border bg-field p-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="figure text-label-lg text-foreground">{when}</span>
                        {/* The next one (the list is soonest first). */}
                        {upcomingPaged.offset + i === 0 && (
                          <Badge variant="warning" className="figure">
                            {inDays(daysUntil(meeting.meeting_date))}
                          </Badge>
                        )}
                      </div>
                      {meeting.venue && (
                        <p className="mt-0.5 truncate text-body-sm text-muted-foreground" title={meeting.venue}>
                          {meeting.venue}
                        </p>
                      )}
                    </div>
                    {isAdmin && (
                      <Button
                        variant="danger"
                        size="sm"
                        className="shrink-0 text-label-sm"
                        aria-label={`Cancel the meeting scheduled for ${when}`}
                        onClick={() => setUpcomingToDelete(meeting)}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
            <TablePager paged={upcomingPaged} noun="scheduled meetings" />
          </>
        )}
      </Card>

      {/* All Meetings, by year */}
      <Card tone="indigo" className="ledger-sheet overflow-hidden">
        <div className="flex items-baseline justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="font-headline text-headline-md text-foreground">All Meetings</h2>
          {meetings.length > 0 && (
            <span className="figure text-xs text-muted-foreground">
              <CountUp value={meetings.length} /> record{meetings.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
        {meetings.length === 0 ? (
          <p className="px-4 py-10 text-center text-body-md text-muted-foreground">
            No meetings recorded yet.
            {isAdmin && (
              <>
                {" "}
                <Button variant="link" className="text-body-md font-semibold" onClick={() => handleOpenAddDialog()}>
                  Add New Meeting
                </Button>
              </>
            )}
          </p>
        ) : (
          <YearGroups
            rows={meetings}
            yearOf={(m) => yearOfDay(m.meeting_date)}
            settledYear={settledYear}
            noun="meetings"
            summary={(rows) => {
              const collected = rows.reduce((s, m) => s + (collectedAt.get(m.id) ?? 0), 0);
              return `${rows.length} meeting${rows.length === 1 ? "" : "s"} · ${collected.toLocaleString()} collected`;
            }}
            renderRows={(rows) => (
              <Table className="table-fixed">
                <TableHeader className="border-t border-border bg-field">
                  <TableRow>
                    <TableHead className="w-28 px-4">Date</TableHead>
                    <TableHead>Agenda</TableHead>
                    <TableHead className="w-[25%]">Attendance</TableHead>
                    <TableHead className="num w-28" title="Savings collected at the meeting">
                      Collected
                    </TableHead>
                    <TableHead className="w-[7.5rem] px-4 text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((meeting) => {
                    const marks = marksAt.get(meeting.id);
                    const collected = collectedAt.get(meeting.id) ?? 0;
                    return (
                      <TableRow key={meeting.id}>
                        <TableCell className="figure px-4 text-label-lg text-foreground">{formatDay(meeting.meeting_date, settings)}</TableCell>
                        <TableCell className="truncate text-body-md text-foreground" title={meeting.agenda}>
                          {meeting.agenda}
                        </TableCell>
                        <TableCell className="figure text-body-sm text-muted-foreground">{marks ? marksLine(marks) : "Not recorded"}</TableCell>
                        <TableCell className={cn("num figure font-semibold", collected > 0 ? "text-success" : "text-muted-foreground")}>
                          {formatAmount(collected)}
                        </TableCell>
                        <TableCell className="px-4">
                          <div className="flex items-center justify-end gap-1">
                            <Dialog
                              open={viewMeetingId === meeting.id}
                              onOpenChange={(o) => {
                                if (o) handleViewMeeting(meeting);
                                else {
                                  setViewMeetingId(null);
                                  setAttendanceEdit(null);
                                }
                              }}
                            >
                              <DialogTrigger asChild>
                                <Button variant="outline" size="sm" className="text-label-sm">
                                  View
                                </Button>
                              </DialogTrigger>
                              <DialogContent className="flex max-h-[92vh] w-[calc(100vw-3rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0">
                                <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-border px-5 py-3.5 pr-14">
                                  <div className="min-w-0">
                                    <DialogTitle>Meeting Details</DialogTitle>
                                    <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                      <span className="figure">{formatDay(meeting.meeting_date, settings)}</span>
                                      {viewRecord?.meeting.id === meeting.id && viewRecord.venue && (
                                        <span className="inline-flex items-center gap-1">
                                          <MapPin className="h-3 w-3" />
                                          {viewRecord.venue}
                                        </span>
                                      )}
                                      <span aria-hidden>·</span>
                                      <AmountsNote />
                                    </DialogDescription>
                                  </div>
                                  {isAdmin && (
                                    // Sends the record on screen; not while attendance is being
                                    // edited, as the unsaved marks wouldn't be in it.
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-8 shrink-0 text-success hover:text-success disabled:pointer-events-auto disabled:cursor-not-allowed"
                                      disabled={viewRecord?.meeting.id !== meeting.id || !!attendanceEdit || sharing !== null}
                                      title={attendanceEdit ? "Save or cancel the attendance first" : undefined}
                                      onClick={() => viewRecord && shareMeeting("details", meeting, viewRecord)}
                                    >
                                      {sharing === "details" ? <Loader2 className="animate-spin" /> : <MessageCircle />} Share on WhatsApp
                                    </Button>
                                  )}
                                </div>
                                {renderDetails(meeting)}
                              </DialogContent>
                            </Dialog>
                            {isAdmin && (
                              <RowMenu label={`More for the meeting of ${formatDay(meeting.meeting_date, settings)}`}>
                                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => handleDeleteClick(meeting)}>
                                  <Trash2 aria-hidden /> Delete meeting
                                </DropdownMenuItem>
                              </RowMenu>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          />
        )}
      </Card>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        {deleteBlock && meetingToDelete ? (
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>This meeting can't be deleted</AlertDialogTitle>
            <AlertDialogDescription>
              Deleting the meeting of <span className="figure font-semibold text-foreground">{formatDay(meetingToDelete.meeting_date, settings)}</span> would change the figures or leave its money without a meeting. It has:
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 text-body-md text-foreground">
            <ul className="list-disc space-y-1 pl-5">
              {deleteBlock.payers > 0 && <li>savings of <span className="figure">{settings.currency} {formatAmount(deleteBlock.savings)}</span> from {deleteBlock.payers} member{deleteBlock.payers === 1 ? "" : "s"}</li>}
              {deleteBlock.bankProfit > 0 && <li>bank profit of <span className="figure">{settings.currency} {formatAmount(deleteBlock.bankProfit)}</span></li>}
              {deleteBlock.bankCharges > 0 && <li>bank charges of <span className="figure">{settings.currency} {formatAmount(deleteBlock.bankCharges)}</span></li>}
              {deleteBlock.absent > 0 && <li>{deleteBlock.absent} member{deleteBlock.absent === 1 ? "" : "s"} marked absent, each with an absence charge</li>}
            </ul>
            <p className="text-body-sm text-muted-foreground">
              {deleteBlock.distributed
                ? `The ${meetingToDelete.meeting_date.slice(0, 4)} profit has been distributed from these records, so they are closed.`
                : deleteBlock.absentLeavers > 0
                  ? "A member marked absent here has left MSO and was charged for it when they were settled, so the meeting has to stay."
                  : `If the meeting was entered by mistake, ${[
                      (deleteBlock.payers > 0 || deleteBlock.bankProfit > 0 || deleteBlock.bankCharges > 0) && "undo its money in the Audit Log",
                      deleteBlock.absent > 0 && "change the absent marks in the meeting's details (Edit)",
                    ].filter(Boolean).join(", and ")}. It can be deleted after that.`}
            </p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            {!deleteBlock.distributed && deleteBlock.absentLeavers === 0 && (deleteBlock.payers > 0 || deleteBlock.bankProfit > 0 || deleteBlock.bankCharges > 0) && (
              <AlertDialogAction onClick={() => navigate("/audit-log")}>Open Audit Log</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
        ) : (
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Meeting</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              {meetingToDelete ? (
                <>
                  the meeting of <span className="figure font-semibold text-foreground">{formatDay(meetingToDelete.meeting_date, settings)}</span>
                </>
              ) : (
                "this meeting"
              )}
              ? It has no money or absences recorded, so no figures change. Its agenda, decisions and attendance are removed, and this can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (meetingToDelete) {
                  await deleteMeeting(meetingToDelete.id);
                  setMeetingToDelete(null);
                }
                setDeleteDialogOpen(false);
              }}
              className={buttonVariants({ variant: "destructive" })}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
        )}
      </AlertDialog>

      {/* Add New Meeting closed with something typed in it */}
      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Close without saving this meeting?</AlertDialogTitle>
            <AlertDialogDescription>
              What you have entered for it, including attendance and contributions, will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => setIsAddOpen(false)} className={buttonVariants({ variant: "destructive" })}>
              Close without saving
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!secondMeeting} onOpenChange={(o) => { if (!o) setSecondMeeting(null); }}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>There is already a meeting on this date</AlertDialogTitle>
            <AlertDialogDescription>
              A meeting on {secondMeeting && formatDay(format(secondMeeting.date, "yyyy-MM-dd"), settings)} is already recorded. Saving this one too would count its savings and absences a second time, unless two meetings were really held that day.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (secondMeeting) submitMeeting(secondMeeting, true); }}>Save a second meeting</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!upcomingToDelete}
        onOpenChange={(o) => {
          if (!o) setUpcomingToDelete(null);
        }}
      >
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel Scheduled Meeting</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove{" "}
              {upcomingToDelete ? (
                <>
                  the meeting scheduled for{" "}
                  <span className="figure font-semibold text-foreground">
                    {[formatDay(upcomingToDelete.meeting_date, settings), formatTime(upcomingToDelete.meeting_time, settings)].filter(Boolean).join(" · ")}
                  </span>
                </>
              ) : (
                "this scheduled meeting"
              )}
              ? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (upcomingToDelete) {
                  await deleteUpcomingMeeting(upcomingToDelete.id);
                  setUpcomingToDelete(null);
                }
              }}
              className={buttonVariants({ variant: "destructive" })}
            >
              Cancel meeting
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * How many are marked each way (in their colours), with buttons to mark everyone present or absent
 * at once; `title` sits above the counts.
 */
function AttendanceTally({ title, statuses, onMarkAll }: { title?: ReactNode; statuses: (AttendanceStatus | null)[]; onMarkAll: (s: AttendanceStatus) => void }) {
  const count = (s: AttendanceStatus | null) => statuses.filter((x) => x === s).length;
  const unmarked = count(null);
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        {title}
        <p className="figure text-body-sm text-muted-foreground">
          <span className="font-semibold text-success">{count("present")} present</span> ·{" "}
          <span className="font-semibold text-destructive">{count("absent")} absent</span> ·{" "}
          <span className="font-semibold text-warning">{count("leave")} on leave</span> ·{" "}
          <span className="font-semibold text-foreground">{count("out")} out of station</span>
          {unmarked ? ` · ${unmarked} not marked` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="text-label-sm text-success" onClick={() => onMarkAll("present")}>
          Mark all Present
        </Button>
        <Button type="button" variant="outline" size="sm" className="text-label-sm text-destructive" onClick={() => onMarkAll("absent")}>
          Mark all Absent
        </Button>
      </div>
    </div>
  );
}

const MARKS: Array<{ value: AttendanceStatus; label: string; on: string; hint?: string }> = [
  { value: "present", label: "Present", on: "data-[state=on]:bg-success data-[state=on]:text-success-foreground data-[state=on]:hover:bg-success" },
  { value: "absent", label: "Absent", on: "data-[state=on]:bg-destructive data-[state=on]:text-destructive-foreground data-[state=on]:hover:bg-destructive" },
  { value: "leave", label: "On leave", on: "data-[state=on]:bg-warning data-[state=on]:text-warning-foreground data-[state=on]:hover:bg-warning", hint: "Asked the committee beforehand: excused, never an absence" },
  { value: "out", label: "Out of station", on: "data-[state=on]:bg-[hsl(var(--tone-sky-fill))] data-[state=on]:text-white data-[state=on]:hover:bg-[hsl(var(--tone-sky-fill))]", hint: "Out of station: never counted as absent" },
];

/**
 * Present / Absent / On leave / Out of station for one member, as a segmented control; null shows
 * none selected (not marked). `paid`: they paid savings at this meeting, so Absent is unavailable
 * (no contribution is accepted from an absent member).
 */
function AttendanceToggle({ value, onChange, memberName, paid = false }: { value: AttendanceStatus | null; onChange: (v: AttendanceStatus) => void; memberName: string; paid?: boolean }) {
  return (
    <ToggleGroup
      type="single"
      value={value ?? ""}
      onValueChange={(next) => next && onChange(next as AttendanceStatus)}
      aria-label={`Attendance of ${memberName}`}
      className="inline-flex w-fit justify-start gap-0 overflow-hidden rounded-sm border border-border bg-card"
    >
      {MARKS.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          disabled={paid && o.value === "absent"}
          title={paid && o.value === "absent" ? "Paid savings at this meeting, so can't be marked absent" : o.hint}
          className={cn(
            "h-7 rounded-none border-l border-border px-2.5 text-body-sm font-normal text-muted-foreground first:border-l-0 hover:bg-muted hover:text-foreground focus-visible:ring-inset focus-visible:ring-offset-0 disabled:pointer-events-auto disabled:cursor-not-allowed data-[state=on]:font-semibold",
            o.on,
          )}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** One mark's count at a meeting (Meeting Details), tinted in the mark's colour. */
function MarkSlip({ label, value, tone }: { label: string; value: number; tone: Tone }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2", tinted(tone))}>
      <p className="text-label-sm text-tone-ink">{label}</p>
      <p className={cn("figure font-headline text-headline-md", value > 0 ? "text-tone" : "text-muted-foreground")}>
        <CountUp value={value} />
      </p>
    </div>
  );
}

/** Numbered list of members (e.g. the absent) at a meeting, paged like the other tables. */
function NameList({ names, resetKey, noun }: { names: string[]; resetKey: string; noun: string }) {
  const paged = usePaged(names, resetKey);
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <ol className="divide-y divide-ledger-rule">
        {paged.rows.map((name, i) => (
          <li key={`${name}-${paged.offset + i}`} className="flex items-center gap-3 px-4 py-1.5 text-body-md even:bg-ledger-zebra">
            <span className="figure w-6 text-muted-foreground">{paged.offset + i + 1}.</span>
            {name}
          </li>
        ))}
      </ol>
      <TablePager paged={paged} noun={noun} />
    </div>
  );
}

function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h3 className={cn("mb-2 font-headline text-title-md text-foreground", className)}>{children}</h3>;
}

/** Member / amount list with a total row, matching the lists in the WhatsApp message. */
function AmountTable({ rows, totalLabel, empty, marks, namesakes }: {
  rows: AmountRow[];
  /** "s/o …" for members who share a name. */
  namesakes: Map<string, string>;
  totalLabel: string;
  empty: string;
  /** Members not present at the meeting: their name is tagged On leave, Out of station or Absent. */
  marks?: Map<string, AwayMark>;
}) {
  const paged = usePaged(rows);
  if (rows.length === 0) return <p className="text-body-md text-muted-foreground">{empty}</p>;
  // The total is for every row, not just the page shown.
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-4">Member</TableHead>
            <TableHead className="num w-36 px-4">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {paged.rows.map((r, i) => (
            <TableRow key={`${r.memberId}-${i}`}>
              <TableCell className="px-4 text-label-lg text-foreground">
                {r.name}
                <NamesakeNote note={namesakes.get(r.memberId)} />
                {marks?.has(r.memberId) && <AwayTag mark={marks.get(r.memberId)!} />}
              </TableCell>
              <TableCell className={cn("num figure px-4", Number(r.amount) > 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
                {formatAmount(r.amount)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell className="px-4 text-label-lg">{totalLabel}</TableCell>
            <TableCell className="num figure px-4 font-bold text-foreground">{formatAmount(total)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
      <TablePager paged={paged} noun="members" />
    </div>
  );
}
