import { Card, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowDownCircle, Plus, TrendingUp, Wallet } from "lucide-react";
import { useOrganization, type ReserveTransaction } from "@/contexts/OrganizationContext";
import {
  Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { parseLocalDate } from "@/hooks/useLoans";
import { useBooksConfig } from "@/lib/books";
import { useEffect, useMemo, useState } from "react";
import YearGroups from "@/components/YearGroups";
import { useSettledYear, yearOfDay } from "@/lib/openYears";
import { DatePicker } from "@/components/ui/date-picker";
import StatCard from "@/components/StatCard";
import CountUp from "@/components/CountUp";
import AmountsNote from "@/components/AmountsNote";
import ViewReportButton from "@/components/ViewReportButton";
import { Badge } from "@/components/ui/badge";
import { Table, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSettings } from "@/contexts/SettingsContext";
import { useOnce } from "@/hooks/useOnce";

const yearOfTx = (tx: ReserveTransaction) => yearOfDay(String(tx.date).slice(0, 10));

/** A field's label: 11px semibold, above its control. */
const fieldLabel = "block text-label-sm font-semibold text-foreground";

/** The two kinds of entry the form records, as a segmented choice. */
const TYPES = [
  { value: "donation", label: "Deposit / Donation" },
  { value: "expense", label: "Expense" },
] as const;

export default function Reserve() {
  const {
    reserveFund,
    addReserveTransaction,
    reserveTransactions,
    totalDonations,
    totalExpenses,
    refreshData,
  } = useOrganization();
  // The organisation data loads once; refresh it so a documentation fee collected on the Loans page is in.
  useEffect(() => {
    refreshData().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { settings } = useSettings();
  const { config: books } = useBooksConfig();
  const { settledYear } = useSettledYear();
  // Newest first. Numbered in date order, and each year's closing balance for its year line.
  const { numberOf, closingOf } = useMemo(() => {
    const numberOf = new Map<string, number>();
    const closingOf = new Map<number, number>();
    let balance = 0;
    [...reserveTransactions].reverse().forEach((tx, i) => {
      numberOf.set(tx.id, i + 1);
      balance += tx.type === "expense" ? -tx.amount : tx.amount;
      closingOf.set(yearOfTx(tx), balance);
    });
    return { numberOf, closingOf };
  }, [reserveTransactions]);
  const yearSummary = (rows: typeof reserveTransactions, year: number) => {
    // In: money into the fund. Out: expenses, and a year's bank charges beyond its profit (a negative profit share).
    const into = rows.reduce((s, tx) => (tx.type === "expense" || tx.amount < 0 ? s : s + tx.amount), 0);
    const out = rows.reduce((s, tx) => (tx.type === "expense" ? s + tx.amount : tx.amount < 0 ? s - tx.amount : s), 0);
    const n = rows.length;
    return `${n} transaction${n === 1 ? "" : "s"} · in ${into ? `+${into.toLocaleString()}` : "0"} · out ${out ? `−${out.toLocaleString()}` : "0"} · balance ${(closingOf.get(year) ?? 0).toLocaleString()}`;
  };
  const [formData, setFormData] = useState({
    type: "donation",
    amount: "",
    date: undefined as Date | undefined,
    donorName: "",
    notes: "",
    bankCharge: "",
  });
  // An expense above the limit in Settings is paid by a cheque the bank charges for.
  const needsCharge = formData.type === "expense" && Number(formData.amount) > settings.bankChargeThreshold;

  const handleSubmit = useOnce(async () => {
    const amount = Number(formData.amount);
    if (!formData.amount || !Number.isFinite(amount) || amount <= 0) return;
    setIsSubmitting(true);
    const success = await addReserveTransaction({
      type: formData.type as "donation" | "expense",
      amount,
      date: format(formData.date ?? new Date(), "yyyy-MM-dd"),
      donorName: formData.donorName || undefined,
      notes: formData.notes || undefined,
      bankCharge: needsCharge ? Number(formData.bankCharge) || 0 : 0,
    });
    setIsSubmitting(false);
    if (success) {
      setOpen(false);
      setFormData({ type: "donation", amount: "", date: undefined, donorName: "", notes: "", bankCharge: "" });
    }
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const isDonation = formData.type === "donation";

  return (
    <div className="space-y-5">

      {/* Page head */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="font-headline text-headline-lg text-foreground">Reserve Fund</h1>
          <p className="text-body-md text-muted-foreground">
            Receives {settings.reservePercent}% of each year's profit, donations, new members' registration fees, borrowers' documentation fees and leaving members' charges, and pays the organisation's expenses&nbsp;· <AmountsNote />
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <ViewReportButton request={{ kind: "reserve-ledger" }} label="Reserve Fund Ledger" size="default" />
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus /> Add Transaction
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg gap-0 overflow-hidden p-0">
              <div className="border-b border-border px-5 py-3.5 pr-14">
                <DialogTitle>Add Transaction</DialogTitle>
                <DialogDescription>Record a deposit or expense</DialogDescription>
              </div>

              <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }} className="flex min-h-0 flex-col">
                <div className="grid max-h-[70vh] grid-cols-12 gap-x-4 gap-y-4 overflow-y-auto p-5">
                  <div className="col-span-12 space-y-1">
                    <span id="reserve-type" className={fieldLabel}>Transaction Type</span>
                    <div role="radiogroup" aria-labelledby="reserve-type" className="flex w-full overflow-hidden rounded-sm border border-border">
                      {TYPES.map((t) => {
                        const chosen = formData.type === t.value;
                        return (
                          <button
                            key={t.value}
                            type="button"
                            role="radio"
                            aria-checked={chosen}
                            onClick={() => setFormData((p) => ({ ...p, type: t.value }))}
                            className={cn(
                              "flex-1 px-3 py-1.5 text-body-md font-semibold transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                              "border-l border-border first:border-l-0",
                              chosen ? "bg-tone-fill text-white" : "bg-field text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="col-span-12 space-y-1 sm:col-span-6">
                    <Label htmlFor="amount" className={fieldLabel}>Amount</Label>
                    <Input id="amount" name="amount" type="number" min="0" step="0.01" placeholder="Enter amount" className="figure"
                      value={formData.amount} onChange={handleInputChange} required />
                  </div>

                  <div className="col-span-12 space-y-1 sm:col-span-6">
                    <span className={fieldLabel}>Date</span>
                    <DatePicker
                      date={formData.date}
                      onDateChange={(date) => setFormData((p) => ({ ...p, date: date || new Date() }))}
                      placeholder="Pick a date"
                      disabledThrough={books.cutoverDate}
                    />
                  </div>

                  {needsCharge && (
                    <div className="col-span-12 space-y-1 rounded-lg border border-border bg-muted/60 p-3">
                      <Label htmlFor="bankCharge" className={fieldLabel}>Bank charge on this withdrawal</Label>
                      <Input id="bankCharge" name="bankCharge" type="number" min="0" step="0.01" placeholder="From the bank statement" className="figure sm:w-1/2"
                        value={formData.bankCharge} onChange={handleInputChange} />
                      <p className="pt-0.5 text-xs text-muted-foreground">
                        Expenses above <span className="figure">{settings.bankChargeThreshold.toLocaleString()}</span> are paid by a cheque the bank charges
                        for. The reserve fund pays the charge; it is recorded as a second expense on the same day.
                      </p>
                    </div>
                  )}

                  <div className="col-span-12 space-y-1">
                    <Label htmlFor="donorName" className={fieldLabel}>
                      {isDonation ? "Source" : "Spent At"}
                    </Label>
                    <Input id="donorName" name="donorName"
                      placeholder={isDonation ? "Enter source name" : "Enter expense details"}
                      value={formData.donorName} onChange={handleInputChange} />
                  </div>

                  <div className="col-span-12 space-y-1">
                    <Label htmlFor="notes" className={fieldLabel}>Notes</Label>
                    <Textarea id="notes" name="notes" placeholder="Add any additional notes"
                      value={formData.notes} onChange={handleInputChange} rows={3} className="resize-none" />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
                  <span className="text-xs text-muted-foreground">Amounts in {settings.currency} · no date picked means today</span>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                    <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Adding…" : "Add Transaction"}</Button>
                  </div>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Summary slips */}
      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          icon={Wallet}
          title="Current Balance"
          value={reserveFund.toLocaleString()}
          color="gold"
        />
        <StatCard
          icon={TrendingUp}
          title="Total Deposits"
          value={totalDonations.toLocaleString()}
          color="emerald"
          valueTone="success"
        />
        <StatCard
          icon={ArrowDownCircle}
          title="Total Expenses"
          value={totalExpenses.toLocaleString()}
          color="rose"
          valueTone="danger"
        />
      </div>

      {/* Transactions, by year */}
      <Card tone="gold" className="ledger-sheet overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <CardTitle>Transactions</CardTitle>
          {reserveTransactions.length > 0 && (
            <span className="figure text-body-sm text-muted-foreground">
              <CountUp value={reserveTransactions.length} /> record{reserveTransactions.length !== 1 ? "s" : ""}
            </span>
          )}
        </div>

        {reserveTransactions.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-6 py-12 text-center">
            <p className="text-label-lg font-semibold text-foreground">No transactions yet</p>
            <p className="text-body-sm text-muted-foreground">Start tracking donations and expenses for the reserve fund</p>
            <Button size="sm" className="mt-3" onClick={() => setOpen(true)}>
              <Plus /> Add Transaction
            </Button>
          </div>
        ) : (
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 pl-4">#</TableHead>
                <TableHead className="w-32">Type</TableHead>
                <TableHead className="w-[22%]">Source / Spent At</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead className="w-28">Date</TableHead>
                <TableHead className="num w-28 pr-4">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <YearGroups
              rows={reserveTransactions}
              yearOf={yearOfTx}
              settledYear={settledYear}
              noun="transactions"
              colSpan={6}
              summary={yearSummary}
              renderRows={(rows) => rows.map((tx) => {
                // A negative profit share is a year's bank charges beyond its profit, paid by the fund.
                const isInflow = tx.type !== "expense" && tx.amount >= 0;
                const label = tx.type === "expense" ? "Expense" : tx.type === "profit_allocation" ? (tx.amount < 0 ? "Bank charges" : "Profit Share") : tx.type === "opening" ? "Brought forward" : tx.type === "registration_fee" ? "Registration fee" : tx.type === "membership_charge" ? "Leaving charge" : tx.type === "documentation_fee" ? "Documentation fee" : "Deposit";
                return (
                  <TableRow key={tx.id}>
                    <TableCell className="figure pl-4 text-muted-foreground">
                      {numberOf.get(tx.id)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={isInflow ? "success" : "destructive"}>{label}</Badge>
                    </TableCell>
                    <TableCell className="break-words font-semibold text-foreground">
                      {tx.donorName || <span className="font-normal text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="break-words text-body-sm text-muted-foreground">
                      {tx.notes || "—"}
                    </TableCell>
                    <TableCell className="figure text-foreground">
                      {format(parseLocalDate(String(tx.date).slice(0, 10)), settings.dateFormat)}
                    </TableCell>
                    <TableCell className={cn("num figure pr-4 font-semibold", isInflow ? "text-success" : "text-destructive")}>
                      {isInflow ? "+" : "−"}{Math.abs(tx.amount).toLocaleString()}
                    </TableCell>
                  </TableRow>
                );
              })}
            />
            <TableFooter>
              <TableRow>
                <TableCell colSpan={5} className="pl-4">Current Reserve Fund Balance</TableCell>
                <TableCell className="num figure pr-4 text-foreground">{reserveFund.toLocaleString()}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        )}
      </Card>
    </div>
  );
}
