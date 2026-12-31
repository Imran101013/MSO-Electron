import { useEffect, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, Clock, Loader2, LogOut, MessageCircle, Upload, Wallet } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/contexts/SettingsContext";
import { dbQuery } from "@/lib/db";
import { cn } from "@/lib/utils";
import { memberTone, tinted, toneClass, type Tone } from "@/lib/tones";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { parseLocalDate } from "@/hooks/useLoans";
import { ATTENDANCE_LABEL, type AttendanceStatus } from "@/hooks/useAttendance";
import ViewReportButton from "@/components/ViewReportButton";
import AmountsNote from "@/components/AmountsNote";
import { TablePager, usePaged } from "@/components/TablePager";
import YearGroups from "@/components/YearGroups";
import { yearOfDay } from "@/lib/openYears";
import { PHOTO_ACCEPT, photoFromFile } from "@/lib/memberPhoto";
import { ageFrom, durationSince, formatMemberSummary, getMemberRecord, type LoanState, type MemberLoan, type MemberRecord, type SavingsEntry } from "@/utils/memberRecord";
import SettleMemberDialog from "@/components/SettleMemberDialog";
import CountUp from "@/components/CountUp";

type ShareResult = { opened?: "app" | "web"; copied?: boolean; error?: string };
type Bridge = { shareWhatsApp?: (text: string, phone?: string) => Promise<ShareResult> };

interface MemberDetailsDialogProps {
  memberId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the member record changes (e.g. a new photo) so the caller can refresh its list. */
  onChanged?: () => void;
}

/** Member Details: profile, account summary, savings account (with meeting attendance) and loans. */
const NO_LOANS: MemberRecord["loans"] = [];

export default function MemberDetailsDialog({ memberId, open, onOpenChange, onChanged }: MemberDetailsDialogProps) {
  const { isAdmin } = useAuth();
  const { settings } = useSettings();
  const [record, setRecord] = useState<MemberRecord | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Leaves MSO, or settling a balance after they left.
  const [settle, setSettle] = useState<"leaving" | "balance" | null>(null);
  const loansPaged = usePaged(record?.loans ?? NO_LOANS, memberId ?? null);

  const load = async (id: string) => {
    setLoadError(null);
    try {
      setRecord(await getMemberRecord(id));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (open && memberId) {
      setRecord(null);
      load(memberId);
    }
  }, [open, memberId]);

  const amount = (v: number) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
  // An entry in the savings account with its sign: "+5,000" in, "−250" out.
  const signed = (v: number) => (v > 0 ? `+${amount(v)}` : v < 0 ? `−${amount(-v)}` : amount(0));
  const day = (key: string | null) => (key ? format(parseLocalDate(key.slice(0, 10)), settings.dateFormat || "dd/MM/yyyy") : "—");
  const ready = record && record.member.id === memberId;

  const updatePhoto = () => {
    if (!record) return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = PHOTO_ACCEPT;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setUploading(true);
      try {
        // Kept in the member's record on this computer (lib/memberPhoto.ts); nothing goes online.
        const photo = await photoFromFile(file);
        // Only the photo changes; the other member fields are left as they are.
        await dbQuery("UPDATE public.members SET profile_picture = $1 WHERE id = $2", [photo, record.member.id]);
        toast.success("Photo updated");
        await load(record.member.id);
        onChanged?.();
      } catch (err) {
        toast.error("Unable to update photo", { description: err instanceof Error ? err.message : String(err) });
      } finally {
        setUploading(false);
      }
    };
    input.click();
  };

  const sendSummary = async () => {
    if (!record) return;
    if (!record.member.phone) return toast.error("No phone number", { description: "Add a phone number to this member to send a WhatsApp summary." });
    const api = (window as unknown as { electronAPI?: Bridge }).electronAPI;
    if (!api?.shareWhatsApp) return toast.error("Unable to open WhatsApp", { description: "Sharing is available in the desktop app." });
    setSharing(true);
    try {
      const res = await api.shareWhatsApp(formatMemberSummary(record, settings), record.member.phone);
      if (res.error) toast.error("Unable to open WhatsApp", { description: res.error });
      else if (res.copied) toast.success("Summary copied: paste it in WhatsApp", { description: `It's too long to be typed in for you. In ${record.member.name}'s chat, press Ctrl+V.`, duration: 15000 });
      else toast.success(res.opened === "app" ? "WhatsApp opened" : "WhatsApp Web opened", { description: `Summary ready to send to ${record.member.name}.` });
    } finally {
      setSharing(false);
    }
  };

  const overdueLoans = record ? record.loans.filter((l) => l.state === "Overdue").length : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-3rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        {!ready ? (
          <>
            <DialogTitle className="sr-only">Member Details</DialogTitle>
            <DialogDescription className="sr-only">Loading member details</DialogDescription>
            <div className="flex items-center justify-center py-20 text-body-md text-muted-foreground">
              {loadError ? <span className="text-destructive">{loadError}</span> : <Loader2 className="w-6 h-6 animate-spin text-tone" />}
            </div>
          </>
        ) : (
          <>
            {/* Header: photo, name and state, the one-line particulars, and the actions (the close
                button sits at the right end of the actions' row). */}
            <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-border px-5 py-3.5 pr-14">
              <div className="flex min-w-[18rem] flex-1 items-center gap-3.5">
                <Avatar className="h-12 w-12 shrink-0 rounded-sm border border-border">
                  <AvatarImage src={record.member.profile_picture || undefined} className="object-cover" />
                  <AvatarFallback className={cn("rounded-sm font-headline text-title-md", record.leftOn ? "bg-muted text-muted-foreground" : cn(toneClass(memberTone(record.member.id)), "bg-tone-fill text-white"))}>
                    {record.member.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <DialogTitle className="truncate">{record.member.name}</DialogTitle>
                    {record.leftOn ? <Badge variant="muted">Left MSO</Badge> : <Badge variant="success">Active member</Badge>}
                  </div>
                  {/* Father's name, joining date and address are in Personal details below (and the leaving date in the Left MSO notice). */}
                  <DialogDescription className="text-body-sm">
                    <AmountsNote />
                  </DialogDescription>
                </div>
              </div>
              {isAdmin && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <ViewReportButton request={{ kind: "member-statement", memberId: record.member.id }} label="Statement (PDF)" className="h-8 gap-1.5" />
                  <Button variant="outline" size="sm" className="h-8 text-success hover:text-success" onClick={sendSummary} disabled={sharing}>
                    {sharing ? <Loader2 className="animate-spin" /> : <MessageCircle />} WhatsApp summary
                  </Button>
                  <Button variant="outline" size="sm" className="h-8" onClick={updatePhoto} disabled={uploading}>
                    {uploading ? <Loader2 className="animate-spin" /> : <Upload />} Update photo
                  </Button>
                  {!record.leftOn && (
                    <Button variant="danger" size="sm" className="h-8" onClick={() => setSettle("leaving")}>
                      <LogOut /> Leaves MSO
                    </Button>
                  )}
                </div>
              )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 [&>*]:shrink-0">
              {record.leftOn && <LeftNotice record={record} day={day} amount={amount} canSettle={isAdmin} onSettle={() => setSettle("balance")} />}

              {/* Account summary */}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <SummaryTile
                  color="emerald"
                  label="Savings balance"
                  value={amount(record.savingsBalance)}
                  tone={record.savingsBalance < -0.005 ? "bad" : "good"}
                  sub={
                    record.profitTotal > 0 || record.payouts.length > 0
                      ? [
                          `Contributions ${amount(record.contributionsTotal)}`,
                          record.profitTotal > 0 ? `+ profit ${amount(record.profitTotal)}` : "",
                          record.absenceChargesTotal > 0 ? `− absence charges ${amount(record.absenceChargesTotal)}` : "",
                          record.leavingChargeTotal > 0 ? `− leaving charge ${amount(record.leavingChargeTotal)}` : "",
                          record.loanOffsetTotal > 0 ? `− loans set off ${amount(record.loanOffsetTotal)}` : "",
                          Math.abs(record.paidOutTotal) > 0.005 ? `${record.paidOutTotal > 0 ? "− paid out" : "+ received"} ${amount(Math.abs(record.paidOutTotal))}` : "",
                          record.bankChargesTotal > 0 ? `− bank charge ${amount(record.bankChargesTotal)}` : "",
                        ].filter(Boolean).join(" ")
                      : "Total contributions"
                  }
                />
                <SummaryTile
                  color="teal"
                  label="Loan outstanding"
                  value={amount(record.loanOutstanding)}
                  sub={loanStateNote(record)}
                  tone={record.loanOutstanding > 0.005 ? "bad" : undefined}
                />
                <SummaryTile
                  color="violet"
                  label="Attendance"
                  value={record.recordedMeetings ? `${Math.round((record.attended / record.recordedMeetings) * 100)}%` : "—"}
                  sub={[
                    record.recordedMeetings ? `${record.attended} of ${record.recordedMeetings} meetings` : "",
                    record.onLeaveMeetings ? `${record.onLeaveMeetings} on leave` : "",
                    record.outMeetings ? `${record.outMeetings} out` : "",
                  ].filter(Boolean).join(" · ") || "No attendance recorded"}
                />
                <SummaryTile
                  color="plum"
                  label={record.lastDividend?.year ? `Last dividend (${record.lastDividend.year})` : "Last dividend"}
                  value={record.lastDividend ? amount(record.lastDividend.amount) : "—"}
                  sub={
                    !record.lastDividend
                      ? "No profit shared yet"
                      : [
                          // The year is in the label when it is known; the day it was credited here.
                          `On ${day(record.lastDividend.date)}`,
                          record.lastDividend.ratio !== null ? `${(record.lastDividend.ratio * 100).toFixed(2)}% share` : null,
                        ].filter(Boolean).join(" · ")
                  }
                />
              </div>

              {/* Personal details */}
              <section className="overflow-hidden rounded-lg border border-border">
                <div className="border-b border-border bg-ledger-wash px-4 py-2">
                  <h3 className="text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-muted-foreground">Personal details</h3>
                </div>
                <dl
                  aria-label="Personal details"
                  className="grid grid-cols-2 gap-x-6 gap-y-4 p-4 sm:grid-cols-3 lg:grid-cols-4"
                >
                  <Detail label="Father's name" value={record.member.father_name || "—"} />
                  <Detail label="Date of birth" value={record.member.dob ? `${day(record.member.dob)} (${ageFrom(record.member.dob)}\u00a0yrs)` : "—"} figure />
                  <Detail label="Member since" value={`${day(record.member.join_date)} · ${durationSince(record.member.join_date).replace(/ /g, "\u00a0")}`} figure />
                  <Detail label="Phone" value={record.member.phone || "—"} mono />
                  <Detail label="CNIC number" value={record.member.cnic || "—"} mono />
                  {/* Paid on joining into the reserve fund, so not in their savings; none for members from the paper registers. */}
                  <Detail label="Registration fee" value={record.registrationFee ? `${amount(record.registrationFee.amount)} · ${day(record.registrationFee.date)}` : "—"} figure />
                  <Detail label="Address" value={record.member.address || "—"} className="col-span-2 sm:col-span-2 lg:col-span-2" />
                </dl>
              </section>

              {/* Records */}
              <Tabs defaultValue="savings">
                <TabsList className="flex w-full">
                  <TabsTrigger value="savings" className="figure">Savings account ({record.savings.length})</TabsTrigger>
                  <TabsTrigger value="loans" className="figure">
                    Loans ({record.loans.length})
                    {overdueLoans > 0 && <span className={cn(badgeVariants({ variant: "destructive" }), "figure")}>{overdueLoans} overdue</span>}
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="savings" className="mt-3">
                  {record.savings.length === 0 ? (
                    <Empty>No contributions recorded yet.</Empty>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="pl-4">Date</TableHead>
                            <TableHead>Particulars</TableHead>
                            <TableHead>Attendance</TableHead>
                            <TableHead className="num">Amount</TableHead>
                            <TableHead className="num pr-4">Balance</TableHead>
                          </TableRow>
                        </TableHeader>
                        {/* Savings history, newest first, by year: each distributed year folds to its one line. */}
                        <YearGroups
                          rows={record.savings}
                          yearOf={(s) => yearOfDay(s.date)}
                          settledYear={record.settledYear}
                          noun="entries"
                          colSpan={5}
                          resetKey={memberId}
                          summary={(rows) => {
                            const first = rows[rows.length - 1];
                            const into = rows.reduce((t, s) => (s.amount > 0 ? t + s.amount : t), 0);
                            const out = rows.reduce((t, s) => (s.amount < 0 ? t - s.amount : t), 0);
                            return `Opening ${amount(first.balance - first.amount)} · in ${into ? `+${amount(into)}` : "0"} · out ${out ? `−${amount(out)}` : "0"} · closing ${amount(rows[0].balance)}`;
                          }}
                          renderRows={(rows, offset) => rows.map((s, i) => (
                            <TableRow key={`${s.date}-${offset + i}`}>
                              <TableCell className="figure py-1.5 pl-4">{day(s.date)}</TableCell>
                              <TableCell className={cn("py-1.5 text-foreground", s.kind !== "contribution" && "font-medium")}>{savingsLabel(s)}</TableCell>
                              <TableCell className="py-1.5">
                                {s.attendance === null ? <span className="text-xs text-muted-foreground">—</span> : <PresenceBadge status={s.attendance} />}
                              </TableCell>
                              <TableCell className={cn("num figure py-1.5 font-semibold", s.amount > 0 ? "text-success" : s.amount < 0 ? "text-destructive" : "text-muted-foreground")}>{signed(s.amount)}</TableCell>
                              <TableCell className={cn("num figure py-1.5 pr-4 font-semibold", s.balance < -0.005 ? "text-destructive" : "text-foreground")}>{amount(s.balance)}</TableCell>
                            </TableRow>
                          ))}
                        />
                      </Table>
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="loans" className="mt-3 space-y-3">
                  {record.loans.length === 0 ? (
                    <Empty>No loans taken.</Empty>
                  ) : (
                    loansPaged.rows.map((l) => <LoanBlock key={l.id} loan={l} day={day} amount={amount} />)
                  )}
                  <TablePager paged={loansPaged} noun="loans" className="rounded-lg border border-border" />
                </TabsContent>
              </Tabs>
            </div>
          </>
        )}
      </DialogContent>
      {ready && settle && (
        <SettleMemberDialog
          memberId={record.member.id}
          memberName={record.member.name}
          kind={settle}
          open={!!settle}
          onOpenChange={(o) => !o && setSettle(null)}
          onSettled={() => { load(record.member.id); onChanged?.(); }}
        />
      )}
    </Dialog>
  );
}

function savingsLabel(s: SavingsEntry): string {
  switch (s.kind) {
    case "profit": return "Profit share";
    case "absence": return `Absence charges${s.year ? ` for ${s.year}` : ""}`;
    case "opening": return "Brought forward";
    case "leaving-charge": return s.year ? `Absence charges for ${s.year} so far, on leaving` : "Absence charges, on leaving";
    case "membership-charge": return s.years ? `Leaving charge for ${s.years} year${s.years === 1 ? "" : "s"} in MSO, to the reserve fund` : "Leaving charge, to the reserve fund";
    case "loan-offset": return "Loans set off against savings";
    case "bank-charge": return "Bank charge on the cheque";
    case "payout": return s.amount > 0 ? "Received from the member" : "Paid out by cheque";
    default: return "Contribution";
  }
}

/** ", after 1,500 of absence charges, the 5,500 leaving charge, 34,500 of loans set off and the 300 bank charge" (only the parts there were). */
function afterCharges(p: MemberRecord["payouts"][number], amount: (v: number) => string) {
  const parts = [
    p.absenceCharge > 0 ? `${amount(p.absenceCharge)} of absence charges` : "",
    p.membershipCharge > 0 ? `the ${amount(p.membershipCharge)} leaving charge (${p.membershipYears} year${p.membershipYears === 1 ? "" : "s"})` : "",
    p.loanOffset > 0 ? `${amount(p.loanOffset)} of loans set off` : "",
    p.bankCharge > 0 ? `the ${amount(p.bankCharge)} bank charge` : "",
  ].filter(Boolean);
  if (!parts.length) return "";
  return `, after ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]}`;
}

/** A member who left: when, what they were paid, and anything still to settle (a dividend from the AGM after they left, or a loan). */
function LeftNotice({ record, day, amount, canSettle, onSettle }: { record: MemberRecord; day: (k: string | null) => string; amount: (v: number) => string; canSettle: boolean; onSettle: () => void }) {
  const leaving = record.payouts.find((p) => p.kind === "leaving");
  const paid = record.payouts.reduce((s, p) => s + p.chequeAmount, 0);
  const balance = record.savingsBalance;
  const owing = record.loanOutstanding;
  const toSettle = Math.abs(balance) > 0.005 || (owing > 0.005 && balance > 0.005);
  return (
    // Gold edge when something is still to settle (it needs the committee's attention).
    <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3", toSettle ? "border-seal-gold bg-seal-gold/10" : "border-border bg-muted/50")}>
      <div className="min-w-0 space-y-0.5">
        <p className="text-title-md text-foreground">Left MSO on <span className="figure">{day(record.leftOn)}</span></p>
        <p className="figure text-body-sm text-muted-foreground">
          {paid > 0.005 ? `Paid out ${amount(paid)} by cheque` : paid < -0.005 ? `Paid MSO ${amount(-paid)}` : "Nothing paid out"}
          {leaving?.chequeNo ? <> (cheque no. <span className="font-mono">{leaving.chequeNo}</span>)</> : ""}
          {leaving ? afterCharges(leaving, amount) : ""}.
          {owing > 0.005 ? <span className="font-medium text-destructive">{` Still owes ${amount(owing)} on loans.`}</span> : ""}
        </p>
        {toSettle && (
          <p className="figure text-label-lg text-foreground">
            {balance > 0.005 ? `Balance to pay out: ${amount(balance)}` : balance < -0.005 ? `Owes MSO ${amount(-balance)} on savings` : ""}
          </p>
        )}
      </div>
      {toSettle && canSettle && (
        <Button size="sm" variant="outline" onClick={onSettle}>
          <Wallet /> Settle balance
        </Button>
      )}
    </div>
  );
}

/** One loan: its state, what was lent and repaid, and how the balance is made up. */
function LoanBlock({ loan: l, day, amount }: { loan: MemberLoan; day: (k: string | null) => string; amount: (v: number) => string }) {
  const owedInAll = l.totalPayable + l.bankCharge + l.penaltyTotal;
  const progress = owedInAll > 0 ? Math.min(100, (l.repaid / owedInAll) * 100) : 0;
  return (
    <article className={cn("flex flex-col gap-4 rounded-lg border p-4", l.state === "Overdue" ? "border-destructive/50" : "border-border")}>
      {/* Head: the loan and its state; on the right, how much of it is repaid. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-title-md text-foreground">Loan of <span className="figure">{amount(l.principal)}</span></h3>
            <StateBadge state={l.state} />
          </div>
          <p className="figure text-body-sm text-muted-foreground">
            Issued {day(l.date)} · due by {day(l.dueDate)} · {l.interestRate}% interest
          </p>
        </div>
        <div className="w-48 shrink-0">
          <div className="h-1.5 w-full overflow-hidden rounded-sm bg-muted">
            <div className="h-full bg-success" style={{ width: `${progress}%` }} />
          </div>
          <p className="figure mt-1 text-right text-body-sm text-muted-foreground">{progress.toFixed(0)}% repaid</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border">
            <Figure label={l.penaltyTotal > 0 || l.bankCharge > 0 ? "Owed in all" : "Total payable"} value={amount(owedInAll)} />
            <Figure label="Repaid" value={amount(l.repaid)} tone="good" />
            <Figure label="Remaining" value={amount(l.remaining)} tone={l.remaining > 0 ? "bad" : undefined} />
          </div>
          {l.state === "Overdue" && (
            <p className="figure flex items-start gap-1.5 rounded-sm bg-destructive-soft/40 px-2.5 py-1.5 text-body-sm font-semibold text-destructive">
              <AlertTriangle className="mt-px h-4 w-4 shrink-0" />
              <span>
                Overdue: {amount(l.arrears)} · {l.daysOverdue} day{l.daysOverdue === 1 ? "" : "s"} past the due date
                {l.penaltyTotal > 0 && <> · incl. {amount(l.penaltyTotal)} late penalty</>}
              </span>
            </p>
          )}
          {l.timeLeft && (
            <p className="figure flex items-start gap-1.5 text-body-sm text-foreground">
              <Clock className="mt-px h-4 w-4 shrink-0 text-muted-foreground" />
              <span>Due by {day(l.dueDate)} · {l.timeLeft} · {amount(l.remaining)} to repay, in any amounts</span>
            </p>
          )}
          {l.documentationFee > 0 && (
            <p className="figure text-body-sm text-muted-foreground">Documentation fees of {amount(l.documentationFee)} paid at issue, into the reserve fund</p>
          )}
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-muted-foreground">Repayments</p>
            {l.repayments.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">No repayments yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {l.repayments.map((p, i) => (
                  <span key={i} className="figure rounded-sm border border-border bg-muted/50 px-2 py-0.5 text-body-sm text-foreground" title={p.fromSavings ? "Set off against savings on leaving MSO" : undefined}>
                    {day(p.date)} · <span className="font-semibold text-success">{amount(p.amount)}</span>{p.fromSavings ? " · from savings" : ""}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* How the balance is made up. Interest and penalties are part of it, not an extra amount,
            and are collected together when the loan is repaid in full. */}
        <div className="self-start overflow-hidden rounded-lg border border-border">
          <p className="border-b border-border bg-ledger-wash px-3 py-1.5 text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-muted-foreground">How the balance is made up</p>
          <Table className="text-body-sm">
            <TableBody>
              <BalanceLine label="Amount lent" value={amount(l.principal)} />
              <BalanceLine sign="+" label={`Interest (${l.interestRate}% flat)`} value={amount(l.income.interest)} />
              {l.bankCharge > 0 && <BalanceLine sign="+" label="Bank charge on the withdrawal" value={amount(l.bankCharge)} />}
              {l.income.penaltiesCharged > 0 && <BalanceLine sign="+" label="Late penalties" value={amount(l.income.penaltiesCharged)} />}
              <BalanceLine sign="−" label="Repaid" value={amount(l.repaid)} valueClass="text-success" />
              <BalanceLine sign="=" label="Outstanding" value={amount(l.remaining)} valueClass={l.remaining > 0 ? "text-destructive" : undefined} total />
            </TableBody>
          </Table>
          {(l.income.interest > 0 || l.income.penaltiesCharged > 0) && (
            <p className="figure px-3 py-2 text-[11px] leading-snug text-muted-foreground">
              {l.income.receivedOn
                ? `Interest and penalties collected on ${day(l.income.receivedOn)}, when the loan was repaid in full.`
                : "Interest and penalties are calculated when the loan is repaid in full."}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

function BalanceLine({ label, value, sign, valueClass, total }: { label: string; value: string; sign?: string; valueClass?: string; total?: boolean }) {
  return (
    <TableRow className={cn(total && "ledger-total")}>
      <TableCell className="py-1 pl-3 pr-2 text-foreground">
        <span className="mr-1.5 inline-block w-2.5 text-muted-foreground">{sign ?? ""}</span>
        {label}
      </TableCell>
      <TableCell className={cn("num figure py-1 pr-3", total && "font-semibold", valueClass)}>{value}</TableCell>
    </TableRow>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-border py-6 text-center text-body-md text-muted-foreground">{children}</p>;
}

/** One figure of the account summary, tinted in its colour (rose when it is bad news). */
function SummaryTile({ label, value, sub, tone, color }: { label: string; value: string; sub: string; tone?: "good" | "bad"; color: Tone }) {
  const bad = tone === "bad";
  return (
    <div className={cn("min-w-0 rounded-lg border p-3", tinted(bad ? "rose" : color))}>
      <p className="text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-tone-ink">{label}</p>
      <p className={cn("figure mt-0.5 break-all font-headline text-headline-md", tone === "good" ? "text-success" : bad ? "text-destructive" : "text-foreground")}>
        <CountUp value={value} />
      </p>
      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{sub}</p>
    </div>
  );
}

function Detail({ label, value, mono, figure, className }: { label: string; value: string; mono?: boolean; figure?: boolean; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 break-words text-foreground", mono ? "font-mono text-mono-sm" : "text-label-lg", (mono || figure) && "figure")}>{value}</dd>
    </div>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="min-w-0 px-3 py-2">
      <p className="text-body-sm text-muted-foreground">{label}</p>
      <p className={cn("figure font-headline text-title-md", tone === "good" ? "text-success" : tone === "bad" ? "text-destructive" : "text-foreground")}>{value}</p>
    </div>
  );
}

function PresenceBadge({ status }: { status: AttendanceStatus }) {
  const variant = status === "present" ? "success" : status === "leave" ? "warning" : status === "out" ? "muted" : "destructive";
  return <Badge variant={variant}>{ATTENDANCE_LABEL[status]}</Badge>;
}

function StateBadge({ state }: { state: LoanState }) {
  const variant = state === "Paid" ? "success" : state === "Active" ? "default" : "destructive";
  return <Badge variant={variant} className="shrink-0">{state}</Badge>;
}

/** Under the Loan outstanding figure: open loans, and the worst state among them (defaulted, overdue). */
function loanStateNote(record: MemberRecord): string {
  if (!record.openLoans) return "No outstanding loans";
  const open = `${record.openLoans} open loan${record.openLoans === 1 ? "" : "s"}`;
  const worst = record.loans.find((l) => l.state === "Defaulted") ?? record.loans.find((l) => l.state === "Overdue");
  return worst ? `${open} · ${worst.state.toLowerCase()}` : open;
}
