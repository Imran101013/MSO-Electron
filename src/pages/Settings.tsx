import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { format } from "date-fns";
import { toast } from "sonner";
import { CheckCircle2, CircleDot, DatabaseBackup, Loader2, MessageCircle, RotateCcw, Save, Undo2, Upload } from "lucide-react";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import AmountsNote from "@/components/AmountsNote";
import { DEFAULT_SETTINGS, useSettings, type Settings as AppSettings } from "@/contexts/SettingsContext";
import { backupAge, backupDatabase, restoreDatabase, useAutoBackup, useBackupStatus } from "@/lib/backup";
import { cn, timePattern } from "@/lib/utils";
import type { Tone } from "@/lib/tones";
import { ClearRecordsStrip, PaperRegistersCard } from "@/components/PaperRegisters";
import UrduTextarea from "@/components/UrduTextarea";
import CircularShareDialog from "@/components/CircularShareDialog";
import { CIRCULAR_FIELDS, circularValues, type CircularMeeting } from "@/lib/circular";
import { dbQuery } from "@/lib/db";
import { useBooksConfig } from "@/lib/books";

const DATE_FORMATS = ["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"] as const;
const DATE_FORMAT_NAMES: Record<(typeof DATE_FORMATS)[number], string> = {
  "dd/MM/yyyy": "Day / Month / Year",
  "MM/dd/yyyy": "Month / Day / Year",
  "yyyy-MM-dd": "Year - Month - Day",
};
// Read with the visible "Remind me" label: after what the Dashboard shows a backup reminder. Not a
// backup schedule. A number is the last backup's age in days ("0" never); the others are events.
const REMINDER_OPTIONS = [
  { value: "change", label: "After every change" },
  { value: "meeting", label: "After saving the latest meeting" },
  { value: "3", label: "After 3 days" },
  { value: "7", label: "After a week" },
  { value: "14", label: "After 2 weeks" },
  { value: "30", label: "After a month" },
  { value: "0", label: "Never" },
];
const reminderValue = (s: { backupReminderTrigger?: AppSettings["backupReminderTrigger"]; backupReminderDays?: number }) =>
  s.backupReminderTrigger === "meeting" || s.backupReminderTrigger === "change" ? s.backupReminderTrigger : String(s.backupReminderDays ?? 0);

const percent = z
  .number({ invalid_type_error: "Enter a percentage" })
  .min(0, "Can't be below 0%")
  .max(100, "Can't be above 100%");
const rowsPerPage = z
  .number({ invalid_type_error: "Enter a number" })
  .int("Whole numbers only")
  .min(1, "At least 1")
  .max(100, "At most 100");

const settingsSchema = z.object({
  latePenaltyPerMonth: z.number({ invalid_type_error: "Enter an amount" }).min(0, "Can't be negative"),
  absencePenaltyPerMeeting: z.number({ invalid_type_error: "Enter an amount" }).min(0, "Can't be negative"),
  reservePercent: percent,
  bankChargeThreshold: z.number({ invalid_type_error: "Enter an amount" }).min(0, "Can't be negative"),
  registrationFee: z.number({ invalid_type_error: "Enter an amount" }).min(0, "Can't be negative"),
  leavingChargePerYear: z.number({ invalid_type_error: "Enter an amount" }).min(0, "Can't be negative"),
  theme: z.enum(["system", "light", "dark"]),
  dateFormat: z.enum(DATE_FORMATS),
  timeFormat: z.enum(["12", "24"]),
  currency: z.string().trim().min(1, "Enter a currency, e.g. PKR").max(6, "Keep it short, e.g. PKR"),
  enableAnimations: z.boolean(),
  membersPerPage: rowsPerPage,
  itemsPerPage: rowsPerPage,
  backupReminderDays: z.number().int().min(0),
  backupReminderTrigger: z.enum(["age", "meeting", "change"]),
  circularTemplate: z.string().trim().min(1, "Write the circular, or use Reset to defaults for the original.").max(4000, "Keep the circular under 4,000 characters."),
});

type FormValues = z.infer<typeof settingsSchema>;

const SECTIONS: Record<string, Array<keyof FormValues>> = {
  "Money rules": ["latePenaltyPerMonth", "absencePenaltyPerMeeting", "reservePercent", "bankChargeThreshold", "registrationFee", "leavingChargePerYear"],
  "Display & lists": ["theme", "dateFormat", "timeFormat", "currency", "enableAnimations", "membersPerPage", "itemsPerPage"],
  "Meeting circular": ["circularTemplate"],
  "Data safety": ["backupReminderDays", "backupReminderTrigger"],
};

const toForm = (s: AppSettings): FormValues => ({
  latePenaltyPerMonth: s.latePenaltyPerMonth,
  absencePenaltyPerMeeting: s.absencePenaltyPerMeeting,
  reservePercent: s.reservePercent,
  bankChargeThreshold: s.bankChargeThreshold,
  registrationFee: s.registrationFee,
  leavingChargePerYear: s.leavingChargePerYear,
  theme: s.theme,
  dateFormat: (DATE_FORMATS as readonly string[]).includes(s.dateFormat) ? (s.dateFormat as FormValues["dateFormat"]) : "dd/MM/yyyy",
  timeFormat: s.timeFormat === "24" ? "24" : "12",
  currency: s.currency,
  enableAnimations: s.enableAnimations,
  membersPerPage: s.membersPerPage,
  itemsPerPage: s.itemsPerPage,
  backupReminderDays: s.backupReminderDays,
  backupReminderTrigger: s.backupReminderTrigger === "meeting" || s.backupReminderTrigger === "change" ? s.backupReminderTrigger : "age",
  circularTemplate: s.circularTemplate,
});

// Empty or non-numeric input becomes NaN so the schema reports it instead of silently saving 0.
const asNumber = (v: unknown) => (v === "" || v === null || v === undefined ? NaN : Number(v));
const finite = (n: number) => (Number.isFinite(n) ? n : 0);
const money = (n: number) => finite(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export default function SettingsPage() {
  const { settings, updateSettings } = useSettings();
  const { lastBackupAt, due: backupDue } = useBackupStatus();
  const { status: auto, pickFolder, openFolder } = useAutoBackup();
  const [pickingFolder, setPickingFolder] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [circularOpen, setCircularOpen] = useState(false);
  // The next scheduled meeting, whose details fill the circular's fields (null: none scheduled).
  const [nextMeeting, setNextMeeting] = useState<CircularMeeting | null>(null);
  const circularRef = useRef<HTMLTextAreaElement | null>(null);
  // The year kept in the paper registers whose profit is shared in the app: the cut-over's year, when
  // the cut-over is 31 December (only then can its profit be brought in). Its absences are charged at
  // the rate entered in the opening-balances file, not the absence penalty here.
  const { config: books } = useBooksConfig();
  const registersYear = books.cutoverDate?.endsWith("-12-31") ? Number(books.cutoverDate.slice(0, 4)) : null;
  useEffect(() => {
    dbQuery<CircularMeeting>(
      "SELECT meeting_date::text AS meeting_date, meeting_time::text AS meeting_time, venue FROM public.upcoming_meetings WHERE meeting_date >= CURRENT_DATE ORDER BY meeting_date, meeting_time LIMIT 1",
    )
      .then((rows) => setNextMeeting(rows[0] ?? null))
      .catch(() => setNextMeeting(null));
  }, []);

  const form = useForm<FormValues>({ resolver: zodResolver(settingsSchema), defaultValues: toForm(settings) });
  const { register, control, handleSubmit, reset, watch, formState } = form;
  const { errors, dirtyFields, isDirty, isSubmitting } = formState;
  const v = watch();

  // The header's theme switch (and any other writer) changes settings while this page is open:
  // take the new saved values without discarding edits in progress.
  useEffect(() => {
    reset(toForm(settings), { keepDirtyValues: true });
  }, [settings, reset]);

  const dirtySections = Object.entries(SECTIONS)
    .filter(([, keys]) => keys.some((k) => dirtyFields[k]))
    .map(([name]) => name);
  const moneyChanged = dirtySections.includes("Money rules");

  const onSave = (values: FormValues) => {
    updateSettings(values);
    reset(values);
    toast.success("Settings saved", {
      description: moneyChanged ? "New money rules apply to loans issued, members added or leaving, and profit distributed from now on." : undefined,
    });
  };

  const insertCircularField = (token: string) => {
    const el = circularRef.current;
    const current = form.getValues("circularTemplate") ?? "";
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    form.setValue("circularTemplate", current.slice(0, start) + token + current.slice(end), { shouldDirty: true, shouldValidate: true });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };
  const { ref: circularFieldRef, ...circularField } = register("circularTemplate");
  const circularNow = nextMeeting ? circularValues(nextMeeting, settings.dateFormat, settings.timeFormat) : null;

  const onInvalid = () => toast.error("Some settings need attention", { description: "Fix the highlighted fields, then save again." });

  // Fills the form with the defaults; nothing changes until Save, so it can be reviewed or discarded.
  const fillDefaults = () => {
    reset(toForm(DEFAULT_SETTINGS), { keepDefaultValues: true });
    toast("Defaults filled in", { description: "Review them, then save, or discard to keep your current settings." });
  };

  const runBackup = async () => {
    setBackingUp(true);
    try {
      const res = await backupDatabase();
      if (res.canceled) return;
      if (res.error) toast.error("Backup failed", { description: res.error });
      else toast.success("Backup saved", { description: res.path });
    } catch {
      toast.error("Backup failed", { description: "The database could not be written to a file." });
    } finally {
      setBackingUp(false);
    }
  };

  const changeAutoFolder = async () => {
    setPickingFolder(true);
    try {
      const res = await pickFolder();
      if (!res) return;
      if (res.problem) toast.error("Automatic backup", { description: res.problem });
      else toast.success("Automatic backups folder changed", { description: res.folder });
    } catch (err) {
      toast.error("Folder not changed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setPickingFolder(false);
    }
  };
  const showAutoFolder = async () => {
    const res = await openFolder();
    if (res.error) toast.error("Unable to open the folder", { description: res.error });
  };

  const runRestore = async () => {
    setRestoring(true);
    try {
      const res = await restoreDatabase();
      if (res.canceled) return;
      if (res.error) toast.error("Restore failed", { description: res.error });
      else {
        toast.success("Database restored", { description: "Reloading with the restored records…" });
        setTimeout(() => window.location.reload(), 1200);
      }
    } catch {
      toast.error("Restore failed", { description: "The backup file could not be read." });
    } finally {
      setRestoring(false);
    }
  };

  const cur = v.currency?.trim() || settings.currency;
  const shareNow = finite(v.reservePercent);
  const dateFmt = v.dateFormat || settings.dateFormat;
  const now = new Date();
  // A number of days not in the list (set before, or by an older version) is shown as its own option.
  const reminderOptions = [reminderValue(settings), reminderValue(v)].reduce(
    (opts, value) => (opts.some((o) => o.value === value) ? opts : [...opts, { value, label: `After ${value} days` }]),
    REMINDER_OPTIONS,
  );
  const reminderLabel = (value: string) => reminderOptions.find((o) => o.value === value)?.label.toLowerCase() ?? `after ${value} days`;
  const setReminder = (value: string) => {
    const trigger = value === "meeting" || value === "change" ? value : "age";
    form.setValue("backupReminderTrigger", trigger, { shouldDirty: true });
    if (trigger === "age") form.setValue("backupReminderDays", Number(value), { shouldDirty: true });
  };
  const reminderInForce =
    settings.backupReminderTrigger === "meeting"
      ? "The Dashboard reminds you once a meeting is saved after the last backup."
      : settings.backupReminderTrigger === "change"
        ? "The Dashboard reminds you as soon as any record changes after the last backup."
        : settings.backupReminderDays > 0
          ? `The Dashboard reminds you when the last backup is ${settings.backupReminderDays} day${settings.backupReminderDays === 1 ? "" : "s"} old.`
          : "Reminders are off.";

  // "In force now" hint under a money field that has been edited.
  const was = (key: keyof FormValues, text: string, figure = true) =>
    dirtyFields[key] ? <span className="text-xs text-muted-foreground">In force now: <span className={cn(figure && "figure")}>{text}</span></span> : null;

  return (
    <form onSubmit={handleSubmit(onSave, onInvalid)} className="flex flex-1 flex-col" noValidate>
      <div className="stagger flex w-full min-w-0 flex-col gap-5 pb-6">
        {/* Page head */}
        <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
          <div>
            <h1 className="font-headline text-headline-lg text-foreground">Settings</h1>
            <p className="text-body-md text-muted-foreground">Money rules, display preferences, the meeting circular and backups</p>
          </div>
          <Button type="button" variant="outline" onClick={fillDefaults}>
            <RotateCcw /> Reset to defaults
          </Button>
        </div>

        {/* Money rules */}
        <Panel
          tone="emerald"
          title="Money Rules"
          description={
            <>
              Apply to loans issued, members added or leaving, and profit distributed after you save. Existing loans, fees and
              charges already paid, and past distributions keep the terms they were made with. · <AmountsNote currency={cur} />
            </>
          }
        >
          <SettingRow
            holdHint
            label="Late penalty on loans"
            help="Added for each full month after a loan's due date. The penalty is part of the year's profit."
            htmlFor="latePenaltyPerMonth"
            error={errors.latePenaltyPerMonth?.message}
            hint={was("latePenaltyPerMonth", `${money(settings.latePenaltyPerMonth)} a month`)}
          >
            <UnitInput
              id="latePenaltyPerMonth"
              suffix="/ month"
              inputMode="decimal"
              invalid={!!errors.latePenaltyPerMonth}
              {...register("latePenaltyPerMonth", { setValueAs: asNumber })}
            />
          </SettingRow>
          <SettingRow
            holdHint
            label="Absence penalty"
            help={`Taken from a member's savings at the July AGM for each meeting of the year they were marked absent at. The charges are part of the year's profit.`}
            htmlFor="absencePenaltyPerMeeting"
            error={errors.absencePenaltyPerMeeting?.message}
            hint={was("absencePenaltyPerMeeting", `${money(settings.absencePenaltyPerMeeting)} a meeting`)}
          >
            <UnitInput
              id="absencePenaltyPerMeeting"
              suffix="/ meeting"
              inputMode="decimal"
              invalid={!!errors.absencePenaltyPerMeeting}
              {...register("absencePenaltyPerMeeting", { setValueAs: asNumber })}
            />
          </SettingRow>
          <SettingRow
            holdHint
            label="Reserve fund share of profit"
            help={`Of each year's profit (bank profit, loan interest and penalties collected, and absence charges), shared at the July AGM. Members share the other ${money(100 - shareNow)}% by their savings on 31 December.`}
            htmlFor="reservePercent"
            error={errors.reservePercent?.message}
            hint={was("reservePercent", `${settings.reservePercent}%`)}
          >
            <UnitInput
              id="reservePercent"
              suffix="%"
              inputMode="decimal"
              invalid={!!errors.reservePercent}
              {...register("reservePercent", { setValueAs: asNumber })}
            />
          </SettingRow>
          <SettingRow
            holdHint
            label="Bank charge on withdrawals above"
            help="The bank takes a charge when a cheque withdrawal is above this amount. Loans and reserve expenses above it ask for the charge, typed in from the bank statement: on a loan the member repays it with the loan (no interest on it); on a reserve expense the reserve fund pays it."
            htmlFor="bankChargeThreshold"
            error={errors.bankChargeThreshold?.message}
            hint={was("bankChargeThreshold", `${money(settings.bankChargeThreshold)}`)}
          >
            <Controller
              control={control}
              name="bankChargeThreshold"
              render={({ field }) => <AmountInput id="bankChargeThreshold" invalid={!!errors.bankChargeThreshold} {...field} />}
            />
          </SettingRow>
          <SettingRow
            holdHint
            label="Registration fee"
            help="Paid in full by each new member when they are added, on their joining date, and credited to the reserve fund. It is not part of their savings and is not paid back when they leave. A former member who joins again pays it again."
            htmlFor="registrationFee"
            error={errors.registrationFee?.message}
            hint={was("registrationFee", settings.registrationFee > 0 ? `${money(settings.registrationFee)} a member` : "No fee")}
          >
            <UnitInput
              id="registrationFee"
              suffix="/ member"
              inputMode="decimal"
              invalid={!!errors.registrationFee}
              {...register("registrationFee", { setValueAs: asNumber })}
            />
          </SettingRow>
          <SettingRow
            holdHint
            label="Leaving charge per year in MSO"
            help="Taken from the savings of a member who leaves MSO, for each year they were a member: from their joining date to the day they leave, and any part of a year counts as a whole year (10 years and 2 months is 11 years). It goes to the reserve fund."
            htmlFor="leavingChargePerYear"
            error={errors.leavingChargePerYear?.message}
            hint={was("leavingChargePerYear", settings.leavingChargePerYear > 0 ? `${money(settings.leavingChargePerYear)} a year` : "No charge")}
          >
            <UnitInput
              id="leavingChargePerYear"
              suffix="/ year"
              inputMode="decimal"
              invalid={!!errors.leavingChargePerYear}
              {...register("leavingChargePerYear", { setValueAs: asNumber })}
            />
          </SettingRow>
        </Panel>

        {/* Display & lists */}
        <Panel tone="indigo" title="Display & Lists" description="How dates, times, amounts and lists appear in the app and in reports. No records change.">
          <SettingRow label="Theme" help="Follow Windows, or always use light or dark.">
            <Controller
              control={control}
              name="theme"
              render={({ field }) => (
                <Segmented
                  label="Theme"
                  value={field.value}
                  onChange={field.onChange}
                  options={[
                    { value: "system", label: "System" },
                    { value: "light", label: "Light" },
                    { value: "dark", label: "Dark" },
                  ]}
                />
              )}
            />
          </SettingRow>
          <SettingRow label="Animations" help="Pages settling in as they open, figures counting up, charts drawing in, and dialogs and menus opening and closing.">

            <Controller
              control={control}
              name="enableAnimations"
              render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Animations" />}
            />
          </SettingRow>
          <SettingRow label="Date format" help={<>Today reads <span className="figure font-semibold text-foreground">{format(now, dateFmt)}</span></>}>
            <Controller
              control={control}
              name="dateFormat"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full sm:w-64" aria-label="Date format">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DATE_FORMATS.map((f) => (
                      <SelectItem key={f} value={f}>
                        {DATE_FORMAT_NAMES[f]} <span className="figure ml-1 text-muted-foreground">{format(now, f)}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </SettingRow>
          <SettingRow
            label="Time format"
            help={<>Meeting times read <span className="figure font-semibold text-foreground">{format(new Date(2026, 0, 1, 20, 0), timePattern(v.timeFormat))}</span></>}
          >
            <Controller
              control={control}
              name="timeFormat"
              render={({ field }) => (
                <Segmented
                  label="Time format"
                  value={field.value}
                  onChange={field.onChange}
                  options={[
                    { value: "12", label: "12-hour" },
                    { value: "24", label: "24-hour" },
                  ]}
                />
              )}
            />
          </SettingRow>
          <SettingRow
            label="Currency"
            help={`Named once in the header of each section with amounts ("Amounts in ${cur}"), not before every amount.`}
            htmlFor="currency"
            error={errors.currency?.message}
          >
            <Input
              id="currency"
              className={cn("figure w-full uppercase sm:w-28", errors.currency && "border-destructive")}
              aria-invalid={!!errors.currency}
              {...register("currency")}
            />
          </SettingRow>
          <SettingRow label="Members per page" help="Rows on the Members list." htmlFor="membersPerPage" error={errors.membersPerPage?.message}>
            <UnitInput
              id="membersPerPage"
              suffix="rows"
              inputMode="numeric"
              invalid={!!errors.membersPerPage}
              className="sm:w-32"
              {...register("membersPerPage", { setValueAs: asNumber })}
            />
          </SettingRow>
          <SettingRow
            label="Rows per page elsewhere"
            help="Every other table or list longer than this is split into pages: loans, meetings (with the attendance and contributions lists when adding or editing one), the reserve fund, profit distribution, contributions, a member's savings history and loans, the opening-balance import checks and the Audit Log."
            htmlFor="itemsPerPage"
            error={errors.itemsPerPage?.message}
          >
            <UnitInput
              id="itemsPerPage"
              suffix="rows"
              inputMode="numeric"
              invalid={!!errors.itemsPerPage}
              className="sm:w-32"
              {...register("itemsPerPage", { setValueAs: asNumber })}
            />
          </SettingRow>
        </Panel>

        {/* Meeting circular */}
        <Panel
          tone="violet"
          title="Meeting Circular"
          description="The notice sent to the WhatsApp group before each meeting. Fields in braces are filled in from the next scheduled meeting when you share it, and the circular can still be changed before it is sent."
          action={
            <Button type="button" variant="secondary" onClick={() => setCircularOpen(true)} disabled={!!errors.circularTemplate} className="shrink-0">
              <MessageCircle /> Share circular
            </Button>
          }
        >
          <div className="flex flex-col gap-2 px-4 pb-2 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Label htmlFor="circularTemplate" className="block text-label-lg font-semibold text-foreground">
                Format
              </Label>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-body-sm text-muted-foreground">Click a field to put it where the cursor is in the format:</span>
                {CIRCULAR_FIELDS.map((f) => (
                  <button
                    key={f.token}
                    type="button"
                    onClick={() => insertCircularField(f.token)}
                    title={`Insert ${f.label.toLowerCase()}`}
                    className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-border bg-field px-2 transition-colors duration-100 hover:border-tone hover:bg-tone-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="urdu text-sm leading-none text-foreground">{f.token}</span>
                    <span className="text-label-sm text-muted-foreground">{f.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <UrduTextarea
              id="circularTemplate"
              rows={8}
              className={cn(
                "min-h-40 max-h-[32rem] resize-y px-3 py-2 text-base leading-loose [field-sizing:content]",
                errors.circularTemplate && "border-destructive",
              )}
              {...circularField}
              ref={(el) => {
                circularFieldRef(el);
                circularRef.current = el;
              }}
            />
            <HintSlot>
              {errors.circularTemplate ? (
                <span className="text-destructive">{errors.circularTemplate.message}</span>
              ) : dirtyFields.circularTemplate ? (
                <span className="text-xs text-muted-foreground">Not saved yet: Save changes keeps this format for every circular.</span>
              ) : null}
            </HintSlot>
          </div>
          {/* What each field is filled with now, from the next scheduled meeting. */}
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-t border-border bg-muted/50 px-4 py-2.5">
            <p className="text-body-sm text-muted-foreground">
              <span className="text-label-sm text-foreground">Filled in automatically</span>
              {nextMeeting ? " from the next scheduled meeting:" : ". No meeting is scheduled; schedule one on the Meetings page to fill these in."}
            </p>
            {nextMeeting && (
              <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
                {CIRCULAR_FIELDS.map((f) => (
                  <div key={f.token} className="flex items-baseline gap-1.5">
                    <dt className="text-body-sm text-muted-foreground">{f.label}</dt>
                    <dd className={cn("figure", circularNow?.[f.token] ? "font-semibold text-foreground" : "text-muted-foreground")} dir="auto">
                      {circularNow?.[f.token] || "not set"}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </Panel>
        <CircularShareDialog open={circularOpen} onOpenChange={setCircularOpen} template={v.circularTemplate ?? settings.circularTemplate} />

        {/* Moving from paper registers: cut-over date and opening balances */}
        <PaperRegistersCard />

        {/* Data safety */}
        <Panel
          tone="cyan"
          title="Data Safety"
          description="Every record lives in the database on this computer. A backup copies it all, with these settings, into one file you can keep on a USB drive or another disk."
          className="[container-type:inline-size]"
        >
          <div className="grid gap-4 px-4 py-3 [@container(min-width:54rem)]:grid-cols-[minmax(0,1fr)_auto] [@container(min-width:54rem)]:items-center">
            <div className="flex items-start gap-3">
              {lastBackupAt && !backupDue ? (
                <Badge variant="success" className="mt-px shrink-0">Backed up</Badge>
              ) : (
                <Badge variant="warning" className="mt-px shrink-0">{lastBackupAt ? "Backup due" : "None yet"}</Badge>
              )}
              <div>
                <p className="text-label-lg text-foreground">
                  {lastBackupAt ? (
                    <>
                      Last backup <span className="figure">{format(lastBackupAt, `${settings.dateFormat} ${timePattern(settings.timeFormat)}`)}</span>,{" "}
                      <span className="font-normal text-muted-foreground">{backupAge(lastBackupAt)}</span>
                    </>
                  ) : (
                    "No backup made with Back up now yet"
                  )}
                </p>
                <p className="mt-0.5 text-body-sm text-muted-foreground">{reminderInForce}</p>
              </div>
            </div>
            <div className="flex flex-col gap-1 [@container(min-width:54rem)]:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="backupReminderDays" className="text-body-md font-normal text-muted-foreground">
                  Remind me
                </Label>
                <Select value={reminderValue(v)} onValueChange={setReminder}>
                  <SelectTrigger id="backupReminderDays" className="w-[15.5rem]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {reminderOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="button" variant={backupDue ? "default" : "outline"} onClick={runBackup} disabled={backingUp}>
                  {backingUp ? <Loader2 className="animate-spin" /> : <DatabaseBackup />}
                  {backingUp ? "Backing up…" : "Back up now"}
                </Button>
              </div>
              <HintSlot>
                {was("backupReminderTrigger", reminderLabel(reminderValue(settings)), false) ??
                  was("backupReminderDays", reminderLabel(reminderValue(settings)), false)}
              </HintSlot>
            </div>
          </div>
          {auto?.enabled && (
            <div className="grid gap-4 border-t border-border px-4 py-3 [@container(min-width:54rem)]:grid-cols-[minmax(0,1fr)_auto] [@container(min-width:54rem)]:items-center">
              <div className="flex min-w-0 items-start gap-3">
                <Badge variant={auto.problem ? "warning" : "success"} className="mt-px shrink-0">{auto.problem ? "Check" : "Automatic"}</Badge>
                <div className="min-w-0">
                  <p className="text-label-lg text-foreground">
                    {auto.lastAt ? (
                      <>Last automatic backup <span className="figure">{format(new Date(auto.lastAt), `${settings.dateFormat} ${timePattern(settings.timeFormat)}`)}</span></>
                    ) : (
                      "Automatic backups start once there are records"
                    )}
                  </p>
                  {auto.problem && <p className="mt-0.5 text-body-sm text-warning">{auto.problem}</p>}
                  <p className="mt-0.5 max-w-[80ch] text-body-sm text-muted-foreground">
                    One file for each day something changes, saved by itself while MSO is open and as it closes. Kept in{" "}
                    <span className="break-all text-foreground">{auto.folder}</span>. Choose a USB drive or another disk to be safe if this computer's disk fails.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={showAutoFolder}>Open folder</Button>
                <Button type="button" variant="outline" onClick={changeAutoFolder} disabled={pickingFolder}>
                  {pickingFolder && <Loader2 className="animate-spin" />} Change folder
                </Button>
              </div>
            </div>
          )}
          {/* The destructive actions, on a rose strip. */}
          <div className="flex flex-col gap-3 border-t border-destructive/20 bg-destructive-soft/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-label-lg text-foreground">Restore from a backup</p>
              <p className="mt-0.5 max-w-[80ch] text-body-sm text-muted-foreground">
                Replaces every record in the app, and these settings, with those in a backup file. Back up first.
              </p>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="danger" disabled={restoring} className="shrink-0">
                  {restoring ? <Loader2 className="animate-spin" /> : <Upload />}
                  {restoring ? "Restoring…" : "Restore from backup"}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Replace all records with a backup?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Every member, loan, contribution, meeting and other record will be overwritten by the backup file you choose. This cannot be
                    undone, so back up today's data first if you may need it.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={runRestore} className={buttonVariants({ variant: "destructive" })}>
                    Choose file and restore
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          <ClearRecordsStrip />
        </Panel>
      </div>

      {/* Save bar: gold top rule while there are unsaved changes. */}
      <div
        className={cn(
          "sticky bottom-0 z-10 -mx-6 -mb-6 mt-auto flex flex-wrap items-center justify-between gap-3 border-t-2 px-6 py-3 transition-colors duration-200",
          isDirty ? "border-seal-gold bg-warning-soft" : "border-border bg-card",
        )}
      >
        <p className="flex items-center gap-2 text-body-md" aria-live="polite">
          {isDirty ? (
            <>
              <CircleDot className="h-4 w-4 shrink-0 text-warning" />
              <span className="text-label-lg text-warning-soft-foreground">Unsaved changes</span>
              <span className="text-warning-soft-foreground">in {dirtySections.join(" and ")}</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
              <span className="text-muted-foreground">All settings saved</span>
            </>
          )}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => reset()} disabled={!isDirty}>
            <Undo2 /> Discard
          </Button>
          <Button type="submit" disabled={!isDirty || isSubmitting}>
            <Save /> Save changes
          </Button>
        </div>
      </div>
    </form>
  );
}

/* ── Building blocks ── */

/**
 * A settings section in its colour: the title and description on a tinted head with the colour's
 * 3px binding, the settings themselves on white.
 */
function Panel({
  title,
  description,
  action,
  tone,
  className,
  children,
}: {
  title: string;
  description: ReactNode;
  action?: ReactNode;
  tone: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card tone={tone} className={cn("ledger-sheet overflow-hidden", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <CardTitle className="text-foreground">{title}</CardTitle>
          <CardDescription className="mt-0.5 max-w-[90ch] text-body-sm">{description}</CardDescription>
        </div>
        {action}
      </div>
      <div className="bg-card">{children}</div>
    </Card>
  );
}

function SettingRow({
  label,
  help,
  htmlFor,
  error,
  hint,
  holdHint,
  children,
}: {
  label: string;
  help?: ReactNode;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  /** Money rules: the hint line ("In force now", or an error) is always reserved, so editing a
   *  value never shifts the rows below. */
  holdHint?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-8 gap-y-2 border-b border-ledger-rule px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className="block text-label-lg font-semibold text-foreground">
          {label}
        </Label>
        {help && <p className="mt-0.5 max-w-[72ch] text-body-sm text-muted-foreground">{help}</p>}
      </div>
      <div className="flex flex-col gap-1 sm:items-end">
        {children}
        {holdHint ? (
          <HintSlot>{error ? <span className="text-destructive">{error}</span> : hint}</HintSlot>
        ) : error ? (
          <span className="text-xs text-destructive">{error}</span>
        ) : (
          hint
        )}
      </div>
    </div>
  );
}

/** A fixed one-line box for "In force now" hints and errors, so showing one never moves the rows below. */
function HintSlot({ children }: { children?: ReactNode }) {
  return <span className="block h-4 whitespace-nowrap text-xs leading-4">{children}</span>;
}

interface UnitInputProps extends InputHTMLAttributes<HTMLInputElement> {
  prefix?: string;
  suffix?: string;
  invalid?: boolean;
}

/** A number field with its unit inside the box ("/ month", "%", "rows"), the figure right-aligned. */
const UnitInput = forwardRef<HTMLInputElement, UnitInputProps>(({ prefix, suffix, invalid, className, disabled, ...props }, ref) => (
  <div
    className={cn(
      "flex h-8 w-full items-center rounded-sm border border-input bg-field transition-colors duration-100 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary sm:w-40",
      invalid && "border-destructive focus-within:border-destructive focus-within:ring-destructive",
      disabled && "opacity-50",
      className,
    )}
  >
    {prefix && <span className="figure pl-2.5 text-body-sm text-muted-foreground">{prefix}</span>}
    <input
      ref={ref}
      type="text"
      autoComplete="off"
      disabled={disabled}
      aria-invalid={invalid}
      className="figure h-full w-full min-w-0 bg-transparent px-2.5 text-right text-body-md outline-none disabled:cursor-not-allowed"
      {...props}
    />
    {suffix && <span className="whitespace-nowrap pr-2.5 text-body-sm text-muted-foreground">{suffix}</span>}
  </div>
));
UnitInput.displayName = "UnitInput";

/** An amount shown with its thousands separated (50,000), and as plain digits while it is typed. */
const AmountInput = forwardRef<HTMLInputElement, Omit<UnitInputProps, "value" | "onChange"> & { value: number; onChange: (value: number) => void }>(
  ({ value, onChange, onBlur, ...props }, ref) => {
    // What is being typed; null when the field is not in use.
    const [text, setText] = useState<string | null>(null);
    const shown = Number.isFinite(value) ? value : null;
    return (
      <UnitInput
        ref={ref}
        inputMode="decimal"
        value={text ?? (shown === null ? "" : money(shown))}
        onFocus={() => setText(shown === null ? "" : String(shown))}
        onChange={(e) => {
          setText(e.target.value);
          onChange(asNumber(e.target.value.replace(/,/g, "").trim()));
        }}
        onBlur={(e) => {
          // Not a number: left as typed, with the message under it.
          if (text !== null && (text.trim() === "" || Number.isFinite(value))) setText(null);
          onBlur?.(e);
        }}
        {...props}
      />
    );
  },
);
AmountInput.displayName = "AmountInput";

/** Joined segments with a hairline between them; the chosen one is filled in seal navy. */
function Segmented({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(next) => next && onChange(next)}
      aria-label={label}
      className="inline-flex w-fit gap-0 overflow-hidden rounded-sm border border-border bg-card"
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          className="h-7 rounded-none border-l border-border px-3 text-body-sm font-medium first:border-l-0"
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
