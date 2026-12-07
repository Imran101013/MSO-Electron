import { useEffect, useMemo, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, LogOut, Wallet } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "@/components/ui/date-picker";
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
            bankChargeThreshold: Number(settings.bankChargeThreshold) || 0,
            bankCharge: Number(bankCharge.replace(/,/g, "")) || 0,
            shortfallChoice: choice,
            today: todayKey(),
            day,
            money,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [facts, settings.absencePenaltyPerMeeting, settings.bankChargeThreshold, bankCharge, choice],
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
        <DialogContent className="sm:max-w-[640px] flex flex-col max-h-[90vh] p-0 gap-0 overflow-hidden rounded-sm ledger-sheet">
          <div className="flex items-center gap-4 px-6 py-5 border-b bg-muted/30 flex-shrink-0">
            <div className="w-10 h-10 rounded-sm border-2 border-primary/40 bg-primary/10 flex items-center justify-center flex-shrink-0">
              {leaving ? <LogOut className="w-5 h-5 text-primary" /> : <Wallet className="w-5 h-5 text-primary" />}
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-bold text-foreground truncate">{title}</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {leaving
                  ? "Their savings are paid out by cheque, after their absence charges for the year so far, their loans and the bank's charge on the cheque."
                  : "A balance credited after they left (their dividend at the AGM), paid out or collected; any loan still owed is set off first."}
              </DialogDescription>
            </div>
          </div>

          <div className="overflow-y-auto flex-1 px-6 py-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">{leaving ? "Leaving date" : "Date"}</Label>
                <DatePicker date={date} onDateChange={(d) => d && setDate(d)} disabledThrough={books.cutoverDate} />
              </div>
            </div>

            {!plan ? (
              <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                {loadError ? <span className="text-destructive">{loadError}</span> : <Loader2 className="w-5 h-5 animate-spin text-primary" />}
              </div>
            ) : (
              <>
                <dl className="space-y-1.5 text-sm rounded-sm border border-border/60 p-4">
                  <Line label={leaving ? "Savings balance" : "Balance"} value={amount(plan.facts.savings)} strong />
                  {leaving && (
                    <Line
                      sign="−"
                      label={`Absence charges for ${plan.facts.absenceYear} so far`}
                      note={plan.absences ? `${plan.absences} × ${amount(plan.absenceFine)}` : "no absences"}
                      value={amount(plan.absenceCharge)}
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
                  {plan.bankChargeApplies && <Line sign="−" label="Bank charge on the cheque" note={`above ${amount(Number(settings.bankChargeThreshold) || 0)}`} value={amount(plan.bankCharge)} />}
                  <Line
                    sign="="
                    label={plan.chequeAmount < -0.005 ? "To collect from the member" : "Cheque to the member"}
                    value={amount(Math.abs(plan.chequeAmount))}
                    strong
                    rule
                    tone={plan.chequeAmount < -0.005 ? "bad" : "good"}
                  />
                </dl>

                {leaving && plan.absences > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Absent at the meetings of {plan.facts.absenceDates.map(day).join(", ")}. These charges are part of the {plan.facts.absenceYear} profit, shared at the next AGM.
                  </p>
                )}
                {plan.facts.pendingShareYear !== null && (
                  <p className="rounded-sm border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
                    {memberName} still gets a share of the {plan.facts.pendingShareYear} profit. It is credited to their savings at the AGM, less their {plan.facts.pendingShareYear} absence charges; then settle it from their details with Settle balance.
                  </p>
                )}

                {plan.bankChargeApplies && (
                  <div className="space-y-1.5">
                    <Label htmlFor="settle-bank-charge" className="text-xs font-medium">Bank charge on the cheque</Label>
                    <Input
                      id="settle-bank-charge"
                      inputMode="decimal"
                      placeholder="0"
                      value={bankCharge}
                      onChange={(e) => setBankCharge(e.target.value)}
                      className={cn("h-9 max-w-[220px]", badBankCharge && "border-destructive")}
                    />
                    <p className="text-xs text-muted-foreground">
                      The cheque is above {money(Number(settings.bankChargeThreshold) || 0)}, so the bank charges for it. It comes out of the member's money.
                    </p>
                  </div>
                )}

                {plan.shortfall > 0.005 && (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-foreground">
                      The loans are {money(plan.shortfall)} more than {leaving ? "the savings left" : "the balance"}. What did the committee decide?
                    </p>
                    <div role="radiogroup" aria-label="The committee's decision" className="grid gap-2">
                      {CHOICES.map((c) => (
                        <button
                          key={c.value}
                          type="button"
                          role="radio"
                          aria-checked={choice === c.value}
                          onClick={() => setChoice(c.value)}
                          className={cn(
                            "rounded-sm border px-3 py-2 text-left transition-colors",
                            choice === c.value ? "border-primary bg-primary/10" : "border-border hover:bg-muted/50",
                          )}
                        >
                          <span className="block text-sm font-medium text-foreground">{c.title}</span>
                          <span className="block text-xs text-muted-foreground">{c.note}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {plan.chequeAmount > 0.005 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="settle-cheque" className="text-xs font-medium">Cheque no. <span className="text-muted-foreground font-normal">(optional)</span></Label>
                      <Input id="settle-cheque" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} className="h-9" />
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="settle-notes" className="text-xs font-medium">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
                  <Textarea id="settle-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. the committee's decision at the meeting" />
                </div>

                {plan.receivedFromMember > 0.005 && (
                  <p className="text-xs font-medium text-foreground">
                    {memberName} pays MSO {money(plan.receivedFromMember)} at the settlement{plan.loanPaidCash > 0.005 ? ` (${money(plan.loanPaidCash)} to clear the loans)` : ""}.
                  </p>
                )}
                {(plan.problems.length > 0 || badBankCharge) && (
                  <ul className="space-y-1 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                    {badBankCharge && <li>Enter the bank charge as an amount.</li>}
                    {plan.problems.map((p) => <li key={p}>{p}</li>)}
                  </ul>
                )}
              </>
            )}
          </div>

          <div className="flex-shrink-0 flex justify-end gap-3 px-6 py-4 border-t bg-muted/20">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="button" size="sm" disabled={!plan || plan.problems.length > 0 || badBankCharge || saving} onClick={() => setConfirmOpen(true)}>
              {action}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !saving && setConfirmOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{leaving ? `Record ${memberName} leaving MSO?` : "Record this settlement?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {plan && (
                  <>
                    <p>
                      On {day(dateKey)}:{" "}
                      {[
                        plan.absenceCharge > 0.005 ? `${money(plan.absenceCharge)} of absence charges` : "",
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

function Line({ label, note, value, sign, strong, rule, tone }: { label: string; note?: string; value: string; sign?: string; strong?: boolean; rule?: boolean; tone?: "good" | "bad" }): ReactNode {
  return (
    <div className={cn("flex items-baseline gap-2", rule && "mt-1.5 border-t border-foreground/60 pt-1.5")}>
      <dt className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="w-3 shrink-0 text-muted-foreground">{sign ?? ""}</span>
        <span className={cn("min-w-0", strong ? "font-semibold text-foreground" : "text-muted-foreground")}>
          {label}
          {note && <span className="ml-1.5 text-xs text-muted-foreground">({note})</span>}
        </span>
        <span aria-hidden className="min-w-4 flex-1 -translate-y-1 border-b border-dotted border-border" />
      </dt>
      <dd className={cn("figure shrink-0", strong ? "font-bold" : "font-medium", tone === "good" ? "text-secondary" : tone === "bad" ? "text-destructive" : "text-foreground")}>{value}</dd>
    </div>
  );
}
