import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "@/components/ui/date-picker";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSettings } from "@/contexts/SettingsContext";
import { useBooksConfig } from "@/lib/books";
import { cn } from "@/lib/utils";
import { parseLocalDate } from "@/hooks/useLoans";
import { loadSettlementFacts, recordSettlement } from "@/hooks/useMemberPayouts";
import { planSettlement, type SettlementFacts, type SettlementKind, type ShortfallChoice } from "@/utils/settlement";

interface SettleMemberDialogProps {
  memberId: string;
  memberName: string;
  /** "leaving": the member leaves MSO; "balance": a balance after they left (a dividend from the AGM) is settled. */
  kind: SettlementKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After the settlement is saved. */
  onSettled: () => void;
}

const CHOICES: { value: ShortfallChoice; title: string; note: string }[] = [
  { value: "paid", title: "The member pays the rest now", note: "Received in cash today; the loans are cleared." },
  { value: "owing", title: "The rest stays owing", note: "Repaid later from the Loans page. Late penalties carry on after the due date." },
  { value: "defaulted", title: "Mark the rest defaulted", note: "Still owed, but no late penalty is added after the leaving date." },
];

const todayKey = () => format(new Date(), "yyyy-MM-dd");

/** "10 years, 10 months and 27 days": the time in MSO, only the parts there are. */
const spanText = (s: { years: number; months: number; days: number }) => {
  const parts = ([[s.years, "year"], [s.months, "month"], [s.days, "day"]] as const)
    .filter(([n]) => n > 0)
    .map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "less than a day";
};

/** A field's label (MSO Ledger): 11px semibold above the control. */
const fieldLabel = "text-label-sm text-foreground";

/**
 * Leaves MSO: works out a member's settlement (utils/settlement.ts) for the date chosen and records
 * it. Also used for a balance after they left, which is settled the same way without the charges.
 */
export default function SettleMemberDialog({ memberId, memberName, kind, open, onOpenChange, onSettled }: SettleMemberDialogProps) {
  const { settings } = useSettings();
  const { config: books } = useBooksConfig();
  const [date, setDate] = useState<Date>(() => new Date());
  const [facts, setFacts] = useState<SettlementFacts | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bankCharge, setBankCharge] = useState("");
  const [choice, setChoice] = useState<ShortfallChoice | null>(null);
  const [chequeNo, setChequeNo] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const leaving = kind === "leaving";
  const dateKey = format(date, "yyyy-MM-dd");

  const money = (n: number) => `${settings.currency} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const amount = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = (key: string) => format(parseLocalDate(key.slice(0, 10)), settings.dateFormat || "dd/MM/yyyy");

  // A fresh form each time it opens.
  useEffect(() => {
    if (!open) return;
    setDate(new Date());
    setBankCharge("");
    setChoice(null);
    setChequeNo("");
    setNotes("");
  }, [open]);

  // The figures, read again whenever the date changes (absences and late penalties depend on it).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFacts(null);
    setLoadError(null);
    loadSettlementFacts(memberId, dateKey, kind, settings.dateFormat)
      .then((f) => { if (!cancelled) setFacts(f); })
      .catch((err) => { if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err)); });
    return () => { cancelled = true; };
  }, [open, memberId, dateKey, kind, settings.dateFormat]);

  const plan = useMemo(
    () =>
      facts
        ? planSettlement(facts, {
            absenceFine: Number(settings.absencePenaltyPerMeeting) || 0,
            leavingChargePerYear: Number(settings.leavingChargePerYear) || 0,
            bankChargeThreshold: Number(settings.bankChargeThreshold) || 0,
            bankCharge: Number(bankCharge.replace(/,/g, "")) || 0,
            shortfallChoice: choice,
            today: todayKey(),
            day,
            money,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [facts, settings.absencePenaltyPerMeeting, settings.leavingChargePerYear, settings.bankChargeThreshold, bankCharge, choice],
  );
  const badBankCharge = bankCharge.trim() !== "" && !(Number(bankCharge.replace(/,/g, "")) >= 0);

  const save = async () => {
    if (!plan) return;
    setSaving(true);
    try {
      await recordSettlement(plan, chequeNo, notes);
      toast.success(leaving ? `${memberName} has left MSO` : "Balance settled", {
        description:
          plan.chequeAmount > 0.005
            ? `Cheque of ${money(plan.chequeAmount)} recorded${plan.loansLeft > 0.005 ? `; ${money(plan.loansLeft)} is still owed on loans` : ""}.`
            : plan.chequeAmount < -0.005
              ? `${money(-plan.chequeAmount)} received from ${memberName}.`
              : "Nothing was paid out.",
      });
      setConfirmOpen(false);
      onOpenChange(false);
      onSettled();
    } catch (err) {
      toast.error("Not recorded", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  };

  const title = leaving ? `${memberName} leaves MSO` : `Settle ${memberName}'s balance`;
  const action = leaving ? "Record leaving" : "Record settlement";

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <div className="shrink-0 border-b border-border px-5 py-3.5 pr-14">
            <DialogTitle className="truncate">{title}</DialogTitle>
            <DialogDescription>
              {leaving
                ? "Their savings are paid out by cheque, after their absence charges for the year so far, the leaving charge for their years in MSO, their loans and the bank's charge on the cheque."
                : "A balance credited after they left (their dividend at the AGM), paid out or collected; any loan still owed is set off first."}
            </DialogDescription>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 [&>*]:shrink-0">
            {/* What the settlement is worked out from: the date and, for a large cheque, the bank's charge. */}
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 flex flex-col gap-1 sm:col-span-6">
                <Label className={fieldLabel}>{leaving ? "Leaving date" : "Date"}</Label>
                <DatePicker date={date} onDateChange={(d) => d && setDate(d)} disabledThrough={books.cutoverDate} />
              </div>
              {plan?.bankChargeApplies && (
                <>
                  <div className="col-span-12 flex flex-col gap-1 sm:col-span-6">
                    <Label htmlFor="settle-bank-charge" className={fieldLabel}>Bank charge on the cheque</Label>
                    <Input
                      id="settle-bank-charge"
                      inputMode="decimal"
                      placeholder="0"
                      value={bankCharge}
                      onChange={(e) => setBankCharge(e.target.value)}
                      className={cn("figure text-right", badBankCharge && "border-destructive")}
                    />
                  </div>
                  <p className="col-span-12 text-body-sm text-muted-foreground">
                    The cheque is above {money(Number(settings.bankChargeThreshold) || 0)}, so the bank charges for it. It comes out of the member's money.
                  </p>
                </>
              )}
            </div>

            {!plan ? (
              <div className="flex items-center justify-center py-10 text-body-md text-muted-foreground">
                {loadError ? <span className="text-destructive">{loadError}</span> : <Loader2 className="w-5 h-5 animate-spin text-tone" />}
              </div>
            ) : (
              <>
                {/* The settlement worked out, as a small ledger: the balance, what comes off it, and the cheque. */}
                <div className="overflow-hidden rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">Particulars</TableHead>
                        <TableHead className="num w-40 pr-4">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <Line label={leaving ? "Savings balance" : "Balance"} value={amount(plan.facts.savings)} strong />
                      {leaving && (
                        <Line
                          sign="−"
                          label={`Absence charges for ${plan.facts.absenceYear} so far`}
                          note={plan.absences ? `${plan.absences} × ${amount(plan.absenceFine)}` : "no absences"}
                          value={amount(plan.absenceCharge)}
                          tone={plan.absenceCharge > 0.005 ? "bad" : undefined}
                        />
                      )}
                      {leaving && (
                        <Line
                          sign="−"
                          label="Leaving charge for years in MSO"
                          note={plan.membershipRate > 0.005 ? `${plan.membershipYears} year${plan.membershipYears === 1 ? "" : "s"} × ${amount(plan.membershipRate)}` : "none set in Settings"}
                          value={amount(plan.membershipCharge)}
                          tone={plan.membershipCharge > 0.005 ? "bad" : undefined}
                        />
                      )}
                      {plan.loans.map((l) => (
                        <Line
                          key={l.id}
                          sign="−"
                          label={`Loan of ${amount(l.amount)} from ${day(l.date)}`}
                          note={l.offset + 0.005 < l.owed ? `owes ${amount(l.owed)}; ${amount(l.offset)} set off` : `owes ${amount(l.owed)}${l.status === "defaulted" ? ", defaulted" : ""}`}
                          value={amount(l.offset)}
                        />
                      ))}
                      {plan.bankChargeApplies && (
                        <Line sign="−" label="Bank charge on the cheque" note={`above ${amount(Number(settings.bankChargeThreshold) || 0)}`} value={amount(plan.bankCharge)} tone={plan.bankCharge > 0.005 ? "bad" : undefined} />
                      )}
                    </TableBody>
                    <TableFooter>
                      <Line
                        sign="="
                        label={plan.chequeAmount < -0.005 ? "To collect from the member" : "Cheque to the member"}
                        value={amount(Math.abs(plan.chequeAmount))}
                        strong
                        tone={plan.chequeAmount < -0.005 ? "bad" : "good"}
                      />
                    </TableFooter>
                  </Table>
                </div>

                {leaving && plan.absences > 0 && (
                  <p className="figure text-body-sm text-muted-foreground">
                    Absent at the meetings of {plan.facts.absenceDates.map(day).join(", ")}. These charges are part of the {plan.facts.absenceYear} profit, shared at the next AGM.
                  </p>
                )}
                {leaving && plan.membershipCharge > 0.005 && (
                  <p className="figure text-body-sm text-muted-foreground">
                    In MSO from {day(plan.facts.joinDate)} to {day(dateKey)}: {spanText(plan.membershipSpan)}, counted as {plan.membershipYears} year{plan.membershipYears === 1 ? "" : "s"} (any part of a year counts as a whole year). The leaving charge goes to the reserve fund.
                  </p>
                )}
                {plan.facts.pendingShareYears.length > 0 && (
                  // The previous year, still to be shared; and this year when they leave on 31
                  // December, having completed it (user, 14/12/2026).
                  <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-body-sm text-foreground">
                    {(() => {
                      const year = plan.facts.absenceYear;
                      const previous = plan.facts.pendingShareYears.includes(year - 1);
                      const completed = plan.facts.pendingShareYears.includes(year);
                      const thisYear = `leaving on 31 December, ${memberName} has completed ${year}, so they get a share of the ${year} profit${previous ? " too" : ""}, on their savings today before this payout (their ${year} absence charges are taken now)`;
                      if (previous && completed) return `${memberName} still gets a share of the ${year - 1} profit, less their ${year - 1} absence charges, and ${thisYear}. Each is credited to their savings at its AGM; then settle it from their details with Settle balance.`;
                      if (completed) return `${thisYear.charAt(0).toUpperCase()}${thisYear.slice(1)}. It is credited to their savings at the next AGM; then settle it from their details with Settle balance.`;
                      return `${memberName} still gets a share of the ${year - 1} profit. It is credited to their savings at the AGM, less their ${year - 1} absence charges; then settle it from their details with Settle balance.`;
                    })()}
                  </p>
                )}

                {plan.shortfall > 0.005 && (
                  // The committee's decision when the loans are more than the money left.
                  <div className="flex flex-col gap-2.5 rounded-lg border border-seal-gold bg-muted/60 p-3">
                    <p className="figure flex items-start gap-2 text-label-lg text-foreground">
                      <AlertTriangle className="mt-px h-4 w-4 shrink-0 text-warning" />
                      <span>The loans are {money(plan.shortfall)} more than {leaving ? "the savings left" : "the balance"}. What did the committee decide?</span>
                    </p>
                    <div role="radiogroup" aria-label="The committee's decision" className="grid gap-2 sm:grid-cols-3">
                      {CHOICES.map((c) => {
                        const chosen = choice === c.value;
                        return (
                          <button
                            key={c.value}
                            type="button"
                            role="radio"
                            aria-checked={chosen}
                            onClick={() => setChoice(c.value)}
                            className={cn(
                              "flex items-start gap-2 rounded-sm border bg-card px-3 py-2 text-left transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              chosen ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted",
                            )}
                          >
                            <span aria-hidden className={cn("mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border", chosen ? "border-primary" : "border-muted-foreground/60")}>
                              {chosen && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-label-lg text-foreground">{c.title}</span>
                              <span className="block text-body-sm text-muted-foreground">{c.note}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-12 gap-3">
                  {plan.chequeAmount > 0.005 && (
                    <div className="col-span-12 flex flex-col gap-1 sm:col-span-6">
                      <Label htmlFor="settle-cheque" className={fieldLabel}>Cheque no. <span className="font-normal text-muted-foreground">(optional)</span></Label>
                      <Input id="settle-cheque" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} className="font-mono" />
                    </div>
                  )}
                  <div className="col-span-12 flex flex-col gap-1">
                    <Label htmlFor="settle-notes" className={fieldLabel}>Notes <span className="font-normal text-muted-foreground">(optional)</span></Label>
                    <Textarea id="settle-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. the committee's decision at the meeting" />
                  </div>
                </div>

                {plan.receivedFromMember > 0.005 && (
                  <p className="figure text-label-lg text-foreground">
                    {memberName} pays MSO {money(plan.receivedFromMember)} at the settlement{plan.loanPaidCash > 0.005 ? ` (${money(plan.loanPaidCash)} to clear the loans)` : ""}.
                  </p>
                )}
                {(plan.problems.length > 0 || badBankCharge) && (
                  <ul className="space-y-1 rounded-lg border border-destructive/40 bg-destructive-soft/30 px-3 py-2 text-body-sm text-destructive">
                    {badBankCharge && <li>Enter the bank charge as an amount.</li>}
                    {plan.problems.map((p) => <li key={p}>{p}</li>)}
                  </ul>
                )}
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
            <span className="text-xs text-muted-foreground">Amounts in {settings.currency}</span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="button" disabled={!plan || plan.problems.length > 0 || badBankCharge || saving} onClick={() => setConfirmOpen(true)}>
                {action}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !saving && setConfirmOpen(o)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{leaving ? `Record ${memberName} leaving MSO?` : "Record this settlement?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="figure space-y-2 text-body-md text-muted-foreground">
                {plan && (
                  <>
                    <p>
                      On {day(dateKey)}:{" "}
                      {[
                        plan.absenceCharge > 0.005 ? `${money(plan.absenceCharge)} of absence charges` : "",
                        plan.membershipCharge > 0.005 ? `a ${money(plan.membershipCharge)} leaving charge to the reserve fund (${plan.membershipYears} year${plan.membershipYears === 1 ? "" : "s"})` : "",
                        plan.loanOffset > 0.005 ? `${money(plan.loanOffset)} of loans set off against savings` : "",
                        plan.loanPaidCash > 0.005 ? `${money(plan.loanPaidCash)} of loans paid in cash` : "",
                        plan.bankCharge > 0.005 ? `${money(plan.bankCharge)} bank charge` : "",
                      ].filter(Boolean).join(", ") || "no charges or loans"}
                      ;{" "}
                      {plan.chequeAmount > 0.005 ? `a cheque of ${money(plan.chequeAmount)} to the member` : plan.chequeAmount < -0.005 ? `${money(-plan.chequeAmount)} received from the member` : "nothing paid out"}.
                    </p>
                    {plan.loansLeft > 0.005 && (
                      <p>{money(plan.loansLeft)} stays owed on their loans{plan.shortfallChoice === "defaulted" ? ", marked defaulted" : ""}.</p>
                    )}
                    {leaving && <p>{memberName} won't be listed for new meetings or loans. It can be undone from the Audit Log.</p>}
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); save(); }} disabled={saving}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** A line of the worked-out settlement: its sign, what it is (with a note), and the amount. */
function Line({ label, note, value, sign, strong, tone }: { label: string; note?: string; value: string; sign?: string; strong?: boolean; tone?: "good" | "bad" }) {
  return (
    <TableRow>
      <TableCell className="py-1.5 pl-4">
        <span className="flex items-baseline gap-2">
          <span className="w-3 shrink-0 text-muted-foreground">{sign ?? ""}</span>
          <span className={cn("min-w-0", strong ? "font-semibold text-foreground" : "text-foreground")}>
            {label}
            {note && <span className="figure ml-1.5 text-body-sm font-normal text-muted-foreground">({note})</span>}
          </span>
        </span>
      </TableCell>
      <TableCell className={cn("num figure py-1.5 pr-4", strong ? "font-bold" : "font-medium", tone === "good" ? "text-success" : tone === "bad" ? "text-destructive" : "text-foreground")}>{value}</TableCell>
    </TableRow>
  );
}
