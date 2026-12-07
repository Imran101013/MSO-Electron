import { useEffect, useState, type ElementType, type ReactNode } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { Cake, CalendarDays, IdCard, Loader2, LogOut, MapPin, MessageCircle, Phone, Upload, User, Wallet } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/contexts/SettingsContext";
import { dbQuery } from "@/lib/db";
import { cn } from "@/lib/utils";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { parseLocalDate } from "@/hooks/useLoans";
import { ATTENDANCE_LABEL, type AttendanceStatus } from "@/hooks/useAttendance";
import ViewReportButton from "@/components/ViewReportButton";
import AmountsNote from "@/components/AmountsNote";
import { TablePager, usePaged } from "@/components/TablePager";
import YearGroups from "@/components/YearGroups";
import { yearOfDay } from "@/lib/openYears";
import { PHOTO_ACCEPT, photoFromFile } from "@/lib/memberPhoto";
import { ageFrom, durationSince, formatMemberSummary, getMemberRecord, type LoanState, type MemberRecord, type SavingsEntry } from "@/utils/memberRecord";
import SettleMemberDialog from "@/components/SettleMemberDialog";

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[900px] flex flex-col max-h-[90vh] p-0 gap-0 overflow-hidden rounded-sm ledger-sheet">
        {!ready ? (
          <>
            <DialogTitle className="sr-only">Member Details</DialogTitle>
            <DialogDescription className="sr-only">Loading member details</DialogDescription>
            <div className="flex items-center justify-center py-20 text-sm text-muted-foreground">
              {loadError ? <span className="text-destructive">{loadError}</span> : <Loader2 className="w-6 h-6 animate-spin text-primary" />}
            </div>
          </>
        ) : (
          <>
            {/* Header */}
            <div className="flex-shrink-0 px-6 pt-5 pb-4 pr-12 border-b bg-muted/30">
              <div className="flex items-start gap-4">
                <Avatar className="h-16 w-16 rounded-sm border-2 border-primary/50 flex-shrink-0">
                  <AvatarImage src={record.member.profile_picture || undefined} className="object-cover" />
                  <AvatarFallback className="rounded-sm bg-primary/10 text-primary text-xl font-bold">
                    {record.member.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <DialogTitle className="text-xl font-bold text-foreground leading-tight truncate">{record.member.name}</DialogTitle>
                    {record.leftOn && <Badge variant="outline" className="flex-shrink-0 text-[10px]">Left MSO</Badge>}
                  </div>
                  <DialogDescription className="text-sm text-muted-foreground mt-0.5">
                    {record.member.father_name ? `Father: ${record.member.father_name} · ` : ""}
                    {record.leftOn ? `Member from ${day(record.member.join_date)} to ${day(record.leftOn)}` : `Member since ${day(record.member.join_date)}`}
                  </DialogDescription>
                  <AmountsNote className="block mt-1" />
                </div>
                {isAdmin && (
                  <div className="flex flex-col gap-2 flex-shrink-0">
                    <ViewReportButton request={{ kind: "member-statement", memberId: record.member.id }} label="Member Account Statement" className="h-8 justify-start" />
                    <Button variant="outline" size="sm" className="gap-2 h-8 rounded-sm justify-start" onClick={sendSummary} disabled={sharing}>
                      {sharing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />} WhatsApp summary
                    </Button>
                    <Button variant="outline" size="sm" className="gap-2 h-8 rounded-sm justify-start" onClick={updatePhoto} disabled={uploading}>
                      {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Update photo
                    </Button>
                    {!record.leftOn && (
                      <Button variant="outline" size="sm" className="gap-2 h-8 rounded-sm justify-start" onClick={() => setSettle("leaving")}>
                        <LogOut className="w-3.5 h-3.5" /> Leaves MSO
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-y-auto flex-1 px-6 py-5 space-y-5">
              {record.leftOn && <LeftNotice record={record} day={day} amount={amount} canSettle={isAdmin} onSettle={() => setSettle("balance")} />}

              {/* Account summary */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <SummaryTile
                  label="Savings balance"
                  value={amount(record.savingsBalance)}
                  sub={
                    record.profitTotal > 0 || record.payouts.length > 0
                      ? [
                          `Contributions ${amount(record.contributionsTotal)}`,
                          record.profitTotal > 0 ? `+ profit ${amount(record.profitTotal)}` : "",
                          record.absenceChargesTotal > 0 ? `− absence charges ${amount(record.absenceChargesTotal)}` : "",
                          record.loanOffsetTotal > 0 ? `− loans set off ${amount(record.loanOffsetTotal)}` : "",
                          Math.abs(record.paidOutTotal) > 0.005 ? `${record.paidOutTotal > 0 ? "− paid out" : "+ received"} ${amount(Math.abs(record.paidOutTotal))}` : "",
                          record.bankChargesTotal > 0 ? `− bank charge ${amount(record.bankChargesTotal)}` : "",
                        ].filter(Boolean).join(" ")
                      : "Total contributions"
                  }
                  // tone="good"
                />
                <SummaryTile
                  label="Loan outstanding"
                  value={amount(record.loanOutstanding)}
                  sub={loanStateNote(record)}
                  tone={record.loans.some((l) => l.state === "Overdue" || l.state === "Defaulted") ? "bad" : undefined}
                />
                <SummaryTile
                  label="Attendance"
                  value={record.recordedMeetings ? `${Math.round((record.attended / record.recordedMeetings) * 100)}%` : "—"}
                  sub={[
                    record.recordedMeetings ? `${record.attended} of ${record.recordedMeetings} meetings` : "",
                    record.onLeaveMeetings ? `${record.onLeaveMeetings} on leave` : "",
                    record.outMeetings ? `${record.outMeetings} out` : "",
                  ].filter(Boolean).join(" · ") || "No attendance recorded"}
                />
                <SummaryTile
                  label="Last dividend"
                  value={record.lastDividend ? amount(record.lastDividend.amount) : "—"}
                  sub={
                    !record.lastDividend
                      ? "No profit shared yet"
                      : [
                          record.lastDividend.year ? `For ${record.lastDividend.year}` : `On ${day(record.lastDividend.date)}`,
                          record.lastDividend.ratio !== null ? `${(record.lastDividend.ratio * 100).toFixed(2)}% share` : null,
                        ].filter(Boolean).join(" · ")
                  }
                />
              </div>

              {/* Personal details */}
              <div>
                <SectionLabel>Personal details</SectionLabel>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 rounded-sm border border-border/60 p-4">
                  <Detail icon={User} label="Father's name" value={record.member.father_name || "—"} />
                  <Detail
                    icon={Cake}
                    label="Date of birth"
                    value={record.member.dob ? `${day(record.member.dob)} (${ageFrom(record.member.dob)} yrs)` : "—"}
                    mono
                  />
                  <Detail icon={CalendarDays} label="Member since" value={`${day(record.member.join_date)} · ${durationSince(record.member.join_date)}`} mono />
                  <Detail icon={Phone} label="Phone" value={record.member.phone || "—"} mono />
                  <Detail icon={IdCard} label="CNIC number" value={record.member.cnic || "—"} mono />
                  <Detail icon={MapPin} label="Address" value={record.member.address || "—"} wide />
                </dl>
              </div>

              {/* Records */}
              <Tabs defaultValue="savings">
                <TabsList className="grid w-full grid-cols-2 rounded-sm">
                  <TabsTrigger value="savings" className="rounded-sm">Savings account ({record.savings.length})</TabsTrigger>
                  <TabsTrigger value="loans" className="rounded-sm">Loans ({record.loans.length})</TabsTrigger>
                </TabsList>

                <TabsContent value="savings" className="mt-3">
                  {record.savings.length === 0 ? (
                    <Empty>No contributions recorded yet.</Empty>
                  ) : (
                    <div className="overflow-hidden rounded-sm border border-border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="px-2.5">Date</TableHead>
                            <TableHead className="px-2.5">Particulars</TableHead>
                            <TableHead className="px-2.5">Attendance</TableHead>
                            <TableHead className="num px-2.5">Amount</TableHead>
                            <TableHead className="num px-2.5">Balance</TableHead>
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
                              <TableCell className="figure px-2.5 py-1.5">{day(s.date)}</TableCell>
                              <TableCell className={cn("px-2.5 py-1.5", s.amount < 0 ? "font-medium text-destructive" : s.kind !== "contribution" && "font-medium text-primary")}>
                                {savingsLabel(s)}
                              </TableCell>
                              <TableCell className="px-2.5 py-1.5">
                                {s.attendance === null ? <span className="text-xs text-muted-foreground">—</span> : <PresenceBadge status={s.attendance} />}
                              </TableCell>
                              <TableCell className={cn("num figure px-2.5 py-1.5 font-semibold", s.amount < 0 && "text-destructive")}>{amount(s.amount)}</TableCell>
                              <TableCell className="num figure px-2.5 py-1.5 text-muted-foreground">{amount(s.balance)}</TableCell>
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
                    loansPaged.rows.map((l) => {
                      const owedInAll = l.totalPayable + l.bankCharge + l.penaltyTotal;
                      const progress = owedInAll > 0 ? Math.min(100, (l.repaid / owedInAll) * 100) : 0;
                      return (
                        <div key={l.id} className="rounded-sm border border-border/60 overflow-hidden">
                          <div className="flex items-center justify-between gap-3 px-4 py-3 bg-muted/40">
                            <div>
                              <p className="text-sm font-semibold text-foreground">Loan of {amount(l.principal)}</p>
                              <p className="figure text-xs text-muted-foreground">
                                Issued {day(l.date)} · due by {day(l.dueDate)} · {l.interestRate}% interest
                              </p>
                            </div>
                            <StateBadge state={l.state} />
                          </div>
                          <div className="px-4 py-3 space-y-3">
                            <div className="grid grid-cols-3 gap-3">
                              <Figure label={l.penaltyTotal > 0 || l.bankCharge > 0 ? "Owed in all" : "Total payable"} value={amount(owedInAll)} />
                              <Figure label="Repaid" value={amount(l.repaid)} tone="good" />
                              <Figure label="Remaining" value={amount(l.remaining)} tone={l.remaining > 0 ? "bad" : undefined} />
                            </div>
                            <div>
                              <div className="h-1.5 w-full rounded-sm bg-muted overflow-hidden">
                                <div className="h-full bg-secondary" style={{ width: `${progress}%` }} />
                              </div>
                              <p className="figure text-[10.5px] text-muted-foreground mt-1">{progress.toFixed(0)}% repaid</p>
                            </div>
                            {l.state === "Overdue" && (
                              <p className="text-xs font-semibold text-destructive">
                                Overdue: {amount(l.arrears)} · {l.daysOverdue} day{l.daysOverdue === 1 ? "" : "s"} past the due date
                                {l.penaltyTotal > 0 && <> · incl. {amount(l.penaltyTotal)} late penalty</>}
                              </p>
                            )}
                            {l.timeLeft && (
                              <p className="figure text-xs text-foreground">Due by {day(l.dueDate)} · {l.timeLeft} · {amount(l.remaining)} to repay, in any amounts</p>
                            )}
                            {/* How the balance is made up. Interest and penalties are part of it, not an
                                extra amount, and are collected together when the loan is repaid in full. */}
                            <div className="rounded-sm border border-border/60">
                              <p className="text-xs font-semibold text-muted-foreground px-3 pt-2">How the balance is made up</p>
                              <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-3 py-2 text-xs">
                                <span className="text-foreground">Amount lent</span>
                                <span className="figure text-right">{amount(l.principal)}</span>
                                <span className="text-foreground">
                                  <span className="text-muted-foreground mr-1">+</span>Interest ({l.interestRate}% flat)
                                </span>
                                <span className="figure text-right">{amount(l.income.interest)}</span>
                                {l.bankCharge > 0 && (
                                  <>
                                    <span className="text-foreground"><span className="text-muted-foreground mr-1">+</span>Bank charge on the withdrawal</span>
                                    <span className="figure text-right">{amount(l.bankCharge)}</span>
                                  </>
                                )}
                                {l.income.penaltiesCharged > 0 && (
                                  <>
                                    <span className="text-foreground"><span className="text-muted-foreground mr-1">+</span>Late penalties</span>
                                    <span className="figure text-right">{amount(l.income.penaltiesCharged)}</span>
                                  </>
                                )}
                                <span className="text-foreground"><span className="text-muted-foreground mr-1">−</span>Repaid</span>
                                <span className="figure text-right text-secondary">{amount(l.repaid)}</span>
                                <span className="font-semibold text-foreground border-t border-border/60 pt-1"><span className="text-muted-foreground mr-1">=</span>Outstanding</span>
                                <span className={cn("figure text-right font-semibold border-t border-border/60 pt-1", l.remaining > 0 && "text-destructive")}>{amount(l.remaining)}</span>
                              </div>
                              {(l.income.interest > 0 || l.income.penaltiesCharged > 0) && (
                                <p className="figure text-[10.5px] text-muted-foreground px-3 pb-2">
                                  {l.income.receivedOn
                                    ? `Interest and penalties collected on ${day(l.income.receivedOn)}, when the loan was repaid in full.`
                                    : "Interest and penalties are calculated when the loan is repaid in full."}
                                </p>
                              )}
                            </div>
                            <div>
                              <p className="text-xs font-semibold text-muted-foreground mb-1.5">Repayments</p>
                              {l.repayments.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No repayments yet.</p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {l.repayments.map((p, i) => (
                                    <span key={i} className="figure text-xs px-2 py-1 rounded-sm border border-border/60 bg-muted/40" title={p.fromSavings ? "Set off against savings on leaving MSO" : undefined}>
                                      {day(p.date)} · {amount(p.amount)}{p.fromSavings ? " · from savings" : ""}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <TablePager paged={loansPaged} noun="loans" className="rounded-sm border border-border/60" />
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
    case "loan-offset": return "Loans set off against savings";
    case "bank-charge": return "Bank charge on the cheque";
    case "payout": return s.amount > 0 ? "Received from the member" : "Paid out by cheque";
    default: return "Contribution";
  }
}

/** ", after 1,500 of absence charges, 34,500 of loans set off and the 300 bank charge" (only the parts there were). */
function afterCharges(p: MemberRecord["payouts"][number], amount: (v: number) => string) {
  const parts = [
    p.absenceCharge > 0 ? `${amount(p.absenceCharge)} of absence charges` : "",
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
    <div className="rounded-sm border border-primary/30 bg-primary/5 px-4 py-3 text-sm space-y-1">
      <p className="font-semibold text-foreground">Left MSO on {day(record.leftOn)}</p>
      <p className="text-xs text-muted-foreground">
        {paid > 0.005 ? `Paid out ${amount(paid)} by cheque` : paid < -0.005 ? `Paid MSO ${amount(-paid)}` : "Nothing paid out"}
        {leaving?.chequeNo ? ` (cheque no. ${leaving.chequeNo})` : ""}
        {leaving ? afterCharges(leaving, amount) : ""}.
        {owing > 0.005 ? ` Still owes ${amount(owing)} on loans.` : ""}
      </p>
      {toSettle && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-xs font-medium text-foreground">
            {balance > 0.005 ? `Balance to pay out: ${amount(balance)}` : balance < -0.005 ? `Owes MSO ${amount(-balance)} on savings` : ""}
          </p>
          {canSettle && (
            <Button size="sm" variant="outline" className="h-7 gap-1.5 rounded-sm" onClick={onSettle}>
              <Wallet className="w-3.5 h-3.5" /> Settle balance
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{children}</p>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground text-center py-6 rounded-sm border border-dashed border-border/60">{children}</p>;
}

function SummaryTile({ label, value, unit, sub, tone }: { label: string; value: string; unit?: string; sub: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-sm border border-edge bg-card px-3 py-3 min-w-0 shadow-xs">
      <p className="text-[12px] font-medium leading-tight text-muted-foreground">{label}</p>
      <p className={cn("figure text-lg font-bold mt-1 leading-tight break-all", tone === "good" ? "text-secondary" : tone === "bad" ? "text-destructive" : "text-foreground")}>
        {unit && <span className="text-[10.5px] font-semibold text-muted-foreground mr-1">{unit}</span>}
        {value}
      </p>
      <p className="text-[10.5px] text-muted-foreground mt-0.5 leading-snug">{sub}</p>
    </div>
  );
}

function Detail({ icon: Icon, label, value, mono, wide }: { icon: ElementType; label: string; value: string; mono?: boolean; wide?: boolean }) {
  return (
    <div className={cn("flex items-start gap-3 min-w-0", wide && "sm:col-span-2")}>
      <Icon className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className={cn("text-sm font-medium text-foreground break-words", mono && "figure")}>{value}</dd>
      </div>
    </div>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("figure text-sm font-bold", tone === "good" ? "text-secondary" : tone === "bad" ? "text-destructive" : "text-foreground")}>{value}</p>
    </div>
  );
}

function PresenceBadge({ status }: { status: AttendanceStatus }) {
  const variant = status === "present" ? "secondary" : status === "leave" ? "outline" : status === "out" ? "default" : "destructive";
  return <Badge variant={variant} className="text-[10px] whitespace-nowrap">{ATTENDANCE_LABEL[status]}</Badge>;
}

function StateBadge({ state }: { state: LoanState }) {
  const variant = state === "Paid" ? "secondary" : state === "Active" ? "outline" : "destructive";
  return <Badge variant={variant} className="text-[10px] flex-shrink-0">{state}</Badge>;
}

/** Under the Loan outstanding figure: open loans, and the worst state among them (defaulted, overdue). */
function loanStateNote(record: MemberRecord): string {
  if (!record.openLoans) return "No outstanding loans";
  const open = `${record.openLoans} open loan${record.openLoans === 1 ? "" : "s"}`;
  const worst = record.loans.find((l) => l.state === "Defaulted") ?? record.loans.find((l) => l.state === "Overdue");
  return worst ? `${open} · ${worst.state.toLowerCase()}` : open;
}
