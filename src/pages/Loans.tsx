import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Plus, Loader2, Ban, ArrowRight, Landmark } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import AmountsNote from "@/components/AmountsNote";
import CountUp from "@/components/CountUp";
import ViewReportButton from "@/components/ViewReportButton";
import ReportsMenu from "@/components/ReportsMenu";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSettings } from "@/contexts/SettingsContext";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { format, subDays } from "date-fns";
import { DatePicker } from "@/components/ui/date-picker";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useLoans, LoanWithMember, parseLocalDate } from "@/hooks/useLoans";
import { dueIn, endsMonth, loanDueDate, penaltyMonthFor, registersOverdueFrom } from "@/utils/loanPenalty";
import { loanIncome } from "@/utils/loanInterest";
import { useMembers } from "@/hooks/useMembers";
import NamesakeNote from "@/components/NamesakeNote";
import { fullName, namesakesOf } from "@/lib/namesakes";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { tinted } from "@/lib/tones";
import { useBooksConfig } from "@/lib/books";
import { useEntryDates } from "@/lib/openYears";
import { TablePager, usePaged } from "@/components/TablePager";
import { useOnce } from "@/hooks/useOnce";

/** Longest duration a loan can be given, so a typo (120 for 12) is caught. Checked by the schema,
 * not the input's max, so the browser's own tooltip doesn't replace the form's message. */
const MAX_LOAN_MONTHS = 60;

// A number the committee must type in: left blank it is "required", not 0 (as z.coerce would make it).
const typedIn = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

const issueSchema = z.object({
  memberId: z.string().min(1, "Please select a member"),
  amount: z.coerce.number({ invalid_type_error: "Enter a valid amount" }).positive("Amount must be greater than 0"),
  /** Flat interest on the amount lent, agreed for this loan (0 for none). */
  interestRate: z.preprocess(
    typedIn,
    z.number({ required_error: "Enter the interest rate (0 for none)", invalid_type_error: "Enter a number" }).min(0, "Can't be negative").max(100, "Can't be above 100%")
  ),
  /** Months the member has to repay it. */
  termMonths: z.preprocess(
    typedIn,
    z.number({ required_error: "Enter the duration in months", invalid_type_error: "Enter a number" })
      .int("Whole months only")
      .min(1, "At least 1 month")
      .max(MAX_LOAN_MONTHS, `At most ${MAX_LOAN_MONTHS} months`)
  ),
  date: z.date({ required_error: "Please pick a date" }),
  /** The bank's charge on the cheque withdrawal, for loans above the limit in Settings. */
  bankCharge: z.coerce.number({ invalid_type_error: "Enter a valid amount" }).min(0, "Can't be negative").optional(),
  /** Collected when the loan is issued, into the reserve fund; blank or 0 for none. */
  documentationFee: z.preprocess(typedIn, z.number({ invalid_type_error: "Enter a valid amount" }).min(0, "Can't be negative").optional()),
});
type IssueFormValues = z.infer<typeof issueSchema>;
// The rate and duration start blank: they are agreed for each loan.
const blankIssue = (): Partial<IssueFormValues> => ({ memberId: "", amount: 0, interestRate: undefined, termMonths: undefined, date: new Date(), bankCharge: undefined, documentationFee: undefined });

/** Columns left out of the loan tables in a narrow window, so the balance and View always fit; View shows them. */
const WIDE_ONLY = "max-[1180px]:hidden";

/** Money can come in on a loan still owed, one marked defaulted included. */
const canRepay = (l: LoanWithMember) => (l.status === "active" || l.status === "defaulted") && Number(l.remaining_amount) > 0.005;

/** What has been typed in a number field, or null if it is blank or not a number yet. */
const typedNumber = (v: unknown): number | null => {
  const text = String(v ?? "").trim();
  return text !== "" && Number.isFinite(Number(text)) ? Number(text) : null;
};

const buildPaymentSchema = (maxAmount: number) =>
  z.object({
    memberId: z.string().min(1, "Please select a member"),
    loanId: z.string().min(1, "Please select a loan"),
    amount: z.coerce
      .number({ invalid_type_error: "Enter a valid amount" })
      .positive("Amount must be greater than 0")
      .max(maxAmount, `Cannot exceed remaining balance of ${maxAmount.toLocaleString()}`),
    date: z.date({ required_error: "Please pick a date" }),
  });
type PaymentFormValues = z.infer<ReturnType<typeof buildPaymentSchema>>;

export default function Loans() {
  const { loans, installments, penalties, isLoading, issueLoan, recordPayment, markDefaulted, setBankCharge, getActiveLoans, getLoanStats, isOverdue } = useLoans();
  const { members, isLoading: membersLoading } = useMembers();
  const namesakes = useMemo(() => namesakesOf(members), [members]);
  const { isAdmin } = useAuth();
  const { settings } = useSettings();
  const [openIssue, setOpenIssue] = useState(false);
  const [openCollection, setOpenCollection] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [viewLoan, setViewLoan] = useState<LoanWithMember | null>(null);
  const [defaultOpen, setDefaultOpen] = useState(false);
  const [defaultDate, setDefaultDate] = useState<Date | undefined>(undefined);
  const [defaultSaving, setDefaultSaving] = useState(false);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [chargeText, setChargeText] = useState("");
  const [chargeSaving, setChargeSaving] = useState(false);

  // The Dashboard's "Record Loan Payment" comes here with { open: "record-payment" }: open the
  // dialog once, then clear the state so going back or reloading doesn't open it again.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if ((location.state as { open?: string } | null)?.open === "record-payment") {
      setOpenCollection(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  const issueForm = useForm<IssueFormValues>({
    resolver: zodResolver(issueSchema),
    defaultValues: blankIssue(),
  });

  const paymentForm = useForm<PaymentFormValues>({
    resolver: (values, context, options) => {
      const selectedLoan = loans.find((l) => l.id === (values as PaymentFormValues).loanId);
      const schema = buildPaymentSchema(selectedLoan?.remaining_amount ?? Number.MAX_SAFE_INTEGER);
      return zodResolver(schema)(values, context, options);
    },
    defaultValues: { memberId: "", loanId: "", amount: 0, date: new Date() },
  });

  // Terms shown in the Issue Loan dialog as the rate and duration are typed, worked out the same way
  // issueLoan records them. Null until a usable value is entered.
  const typedRate = typedNumber(issueForm.watch("interestRate"));
  const issueRate = typedRate !== null && typedRate >= 0 && typedRate <= 100 ? typedRate : null;
  const typedTerm = typedNumber(issueForm.watch("termMonths"));
  const issueTerm = typedTerm !== null && Number.isInteger(typedTerm) && typedTerm >= 1 && typedTerm <= MAX_LOAN_MONTHS ? typedTerm : null;
  const issueTotal = Math.round((Number(issueForm.watch("amount")) || 0) * (1 + (issueRate ?? 0) / 100) * 100) / 100;
  // A cheque withdrawal above the limit in Settings carries a bank charge, repaid by the member with the loan.
  const issueNeedsCharge = (Number(issueForm.watch("amount")) || 0) > settings.bankChargeThreshold;
  const issueCharge = issueNeedsCharge ? Math.max(0, Number(issueForm.watch("bankCharge")) || 0) : 0;
  const issueOwed = Math.round((issueTotal + issueCharge) * 100) / 100;
  const issueDate = issueForm.watch("date");
  const issueDueDate = issueDate && issueTerm ? loanDueDate(format(issueDate, "yyyy-MM-dd"), issueTerm) : null;

  const watchedMemberId = paymentForm.watch("memberId");
  // Payments are recorded against active and defaulted loans, so only their borrowers are offered.
  const membersWithOpenLoans = useMemo(() => {
    const borrowerIds = new Set(loans.filter(canRepay).map((l) => l.member_id));
    return members.filter((m) => borrowerIds.has(m.id));
  }, [loans, members]);
  const memberLoansForCollection = useMemo(
    () => (watchedMemberId ? loans.filter((l) => l.member_id === watchedMemberId && canRepay(l)) : []),
    [watchedMemberId, loans]
  );

  const watchedLoanId = paymentForm.watch("loanId");
  const paymentLoan = memberLoansForCollection.find((l) => l.id === watchedLoanId) ?? null;
  // The member's loan is chosen for them when they have only one.
  const pickPaymentMember = (memberId: string) => {
    const theirs = loans.filter((l) => l.member_id === memberId && canRepay(l));
    paymentForm.setValue("loanId", theirs.length === 1 ? theirs[0].id : "");
    paymentForm.clearErrors("loanId");
  };

  const handleIssueSubmit = useOnce(async (values: IssueFormValues) => {
    setIsSubmitting(true);
    const loan = await issueLoan({
      member_id: values.memberId,
      amount: values.amount,
      loan_date: format(values.date, "yyyy-MM-dd"),
      interest_rate: values.interestRate,
      term_months: values.termMonths,
      bank_charge: values.amount > settings.bankChargeThreshold ? Number(values.bankCharge) || 0 : 0,
      documentation_fee: values.documentationFee ?? 0,
    });
    setIsSubmitting(false);
    // Refused: the form stays open with what was typed, and the message says why.
    if (!loan) return;
    setOpenIssue(false);
    issueForm.reset(blankIssue());
  });

  const handleViewLoan = (loan: LoanWithMember) => setViewLoan(loan);

  const todayStr = format(new Date(), "yyyy-MM-dd");
  const defaultKey = defaultDate ? format(defaultDate, "yyyy-MM-dd") : "";
  const defaultProblem = !viewLoan || !defaultKey
    ? "Pick the date the committee decided."
    : defaultKey > todayStr
      ? "The date can't be in the future."
      : defaultKey < viewLoan.loan_date.slice(0, 10)
        ? "The date can't be before the loan was issued."
        : null;

  const handleMarkDefaulted = async () => {
    if (!viewLoan || defaultProblem) return;
    setDefaultSaving(true);
    const ok = await markDefaulted(viewLoan.id, defaultKey);
    setDefaultSaving(false);
    if (ok) { setDefaultOpen(false); setViewLoan(null); }
  };
  const viewDueDate = viewLoan ? loanDueDate(viewLoan.loan_date, viewLoan.term_months) : null;
  // Already past due when brought in from the paper registers: penalties counted from the cut-over.
  const viewOverdueFrom = viewLoan ? registersOverdueFrom(viewLoan.loan_date, viewLoan.term_months, viewLoan.opening_as_at) : null;
  const viewPenalties = viewLoan ? penalties.filter((p) => p.loan_id === viewLoan.id) : [];
  const viewRepayments = (() => {
    if (!viewLoan) return [];
    const rnd = (n: number) => Math.round(n * 100) / 100;
    const owedBase = Number(viewLoan.total_payable) + (Number(viewLoan.bank_charge) || 0);
    const penaltiesBy = (date: string) => viewPenalties.filter((p) => p.charge_date.slice(0, 10) <= date).reduce((sum, p) => sum + Number(p.amount), 0);
    const paid = installments
      .filter((i) => i.loan_id === viewLoan.id)
      .sort((a, b) => a.payment_date.localeCompare(b.payment_date) || a.created_at.localeCompare(b.created_at));
    // Repaid before payments were entered one by one (a loan brought in from the paper registers).
    const repaidInAll = rnd(owedBase + (Number(viewLoan.penalty_total) || 0) - Number(viewLoan.remaining_amount));
    const earlier = rnd(repaidInAll - paid.reduce((sum, i) => sum + Number(i.amount), 0));
    let repaid = 0;
    const rows: { key: string; date: string | null; amount: number; balance: number }[] = [];
    if (earlier > 0.005) {
      repaid = earlier;
      const asAt = (viewLoan.opening_as_at ?? viewLoan.loan_date).slice(0, 10);
      rows.push({ key: "earlier", date: null, amount: earlier, balance: rnd(owedBase + penaltiesBy(asAt) - repaid) });
    }
    for (const i of paid) {
      repaid = rnd(repaid + Number(i.amount));
      rows.push({ key: i.id, date: i.payment_date.slice(0, 10), amount: Number(i.amount), balance: rnd(owedBase + penaltiesBy(i.payment_date.slice(0, 10)) - repaid) });
    }
    return rows;
  })();

  const handleCollectionSubmit = useOnce(async (values: PaymentFormValues) => {
    setIsSubmitting(true);
    const saved = await recordPayment({ loan_id: values.loanId, amount: values.amount, payment_date: format(values.date, "yyyy-MM-dd") });
    setIsSubmitting(false);
    if (!saved) return;
    setOpenCollection(false);
    paymentForm.reset({ memberId: "", loanId: "", amount: 0, date: new Date() });
  });

  const { config: books } = useBooksConfig();
  const entryDates = useEntryDates();
  const issueMember = members.find((m) => m.id === issueForm.watch("memberId"));
  const dayBefore = (key: string) => format(subDays(parseLocalDate(key.slice(0, 10)), 1), "yyyy-MM-dd");
  const laterOf = (a: string | null, b: string | null) => ((a ?? "") > (b ?? "") ? a : b);
  const activeLoans = getActiveLoans();
  const loanStats = getLoanStats();

  // Interest and late penalties on every loan, repaid ones included (rule in utils/loanInterest.ts).
  const incomeRows = useMemo(() => {
    const paymentsByLoan = new Map<string, { date: string; amount: number }[]>();
    for (const i of installments) {
      const list = paymentsByLoan.get(i.loan_id) ?? [];
      list.push({ date: i.payment_date, amount: Number(i.amount) });
      paymentsByLoan.set(i.loan_id, list);
    }
    return loans
      .map((loan) => ({
        loan,
        ...loanIncome({
          loanDate: loan.loan_date,
          amount: Number(loan.amount),
          totalPayable: Number(loan.total_payable),
          bankCharge: Number(loan.bank_charge) || 0,
          remaining: Number(loan.remaining_amount),
          penaltiesCharged: Number(loan.penalty_total) || 0,
          payments: paymentsByLoan.get(loan.id) ?? [],
        }),
      }))
      .filter((x) => x.interest > 0.005 || x.penaltiesCharged > 0.005);
  }, [loans, installments]);
  type IncomeRow = (typeof incomeRows)[number];
  const incomeSum = (rows: IncomeRow[], pick: (x: IncomeRow) => number) =>
    Math.round(rows.reduce((s, x) => s + pick(x), 0) * 100) / 100;
  // Collected: loans repaid in full. Still to collect: the rest, split into active loans
  // (collected when repaid) and defaulted ones.
  const collectedRows = incomeRows.filter((x) => x.receivedOn);
  const openRows = incomeRows.filter((x) => !x.receivedOn && x.loan.status !== "defaulted");
  const defaultedRows = incomeRows.filter((x) => !x.receivedOn && x.loan.status === "defaulted");
  const collectedTotal = incomeSum(collectedRows, (x) => x.interestReceived + x.penaltiesReceived);
  const toCollectTotal = incomeSum(openRows, (x) => x.interestOutstanding + x.penaltiesOutstanding);
  const defaultedTotal = incomeSum(defaultedRows, (x) => x.interestOutstanding + x.penaltiesOutstanding);

  const defaultedLoans = useMemo(
    () => loans
      .filter((l) => l.status === "defaulted")
      .sort((a, b) => String(b.defaulted_on ?? "").localeCompare(String(a.defaulted_on ?? "")) || b.loan_date.localeCompare(a.loan_date)),
    [loans]
  );
  const activePaged = usePaged(activeLoans);
  const defaultedPaged = usePaged(defaultedLoans);
  const repaymentsPaged = usePaged(viewRepayments, viewLoan?.id ?? null);
  const penaltiesPaged = usePaged(viewPenalties, viewLoan?.id ?? null);

  // Totals under the loan tables: every loan in the list, not only the page shown.
  const activeTotals = totalsOf(activeLoans);
  const defaultedTotals = totalsOf(defaultedLoans);
  const viewOverdue = viewLoan ? isOverdue(viewLoan) : false;

  if (isLoading || membersLoading) return <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin text-tone" /></div>;

  return (
    <div className="space-y-5">
      {/* Page head */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="font-headline text-headline-lg text-foreground">Loan Management</h1>
          <p className="text-body-md text-muted-foreground">Active, overdue and defaulted member loans · <AmountsNote /></p>
        </div>
        {isAdmin && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <ReportsMenu
              reports={[
                { label: "Active Loans", request: { kind: "active-loans" } },
                { label: "Paid Loans", request: { kind: "paid-loans" } },
                { label: "Loan Portfolio", request: { kind: "loan-portfolio" } },
              ]}
            />
            <div className="flex items-center gap-2">
              {/* Record Payment Dialog */}
              <Dialog open={openCollection} onOpenChange={(o) => { setOpenCollection(o); if (!o) paymentForm.reset({ memberId: "", loanId: "", amount: 0, date: new Date() }); }}>
                <DialogTrigger asChild>
                  <Button variant="outline">Record Payment</Button>
                </DialogTrigger>
                <DialogContent className="max-w-xl gap-0 overflow-hidden p-0">
                  <div className="border-b border-border px-5 py-3.5 pr-14">
                    <DialogTitle>Record Loan Payment</DialogTitle>
                    <DialogDescription>Log a repayment on a loan still owed</DialogDescription>
                  </div>
                  <Form {...paymentForm}>
                    <form onSubmit={paymentForm.handleSubmit(handleCollectionSubmit)} className="flex min-h-0 flex-col">
                      <div className="grid max-h-[70vh] grid-cols-12 content-start gap-3 overflow-y-auto p-5">
                        <FormField control={paymentForm.control} name="memberId" render={({ field }) => (
                          <FormItem className="col-span-7 space-y-1">
                            <FormLabel className={FIELD_LABEL}>Select Member</FormLabel>
                            <Select value={field.value} onValueChange={(v) => { field.onChange(v); pickPaymentMember(v); }}>
                              <FormControl>
                                <SelectTrigger><SelectValue placeholder="Select a member" /></SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {membersWithOpenLoans.length === 0 ? (
                                  <SelectItem value="__none" disabled>No members with outstanding loans</SelectItem>
                                ) : (
                                  membersWithOpenLoans.map((m) => <SelectItem key={m.id} value={m.id}>{fullName(m.name, namesakes.get(m.id))}</SelectItem>)
                                )}
                              </SelectContent>
                            </Select>
                            <FormMessage className="text-xs" />
                          </FormItem>
                        )} />
                        {watchedMemberId && (
                          <FormField control={paymentForm.control} name="loanId" render={({ field }) => (
                            <FormItem className="col-span-5 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Select Loan</FormLabel>
                              <Select value={field.value} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger className="figure"><SelectValue placeholder="Select a loan" /></SelectTrigger>
                                </FormControl>
                                <SelectContent>{memberLoansForCollection.map((l) => <SelectItem key={l.id} value={l.id} className="figure">Lent {l.amount.toLocaleString()} on {format(parseLocalDate(l.loan_date), settings.dateFormat)}{l.status === "defaulted" ? " (defaulted)" : ""}</SelectItem>)}</SelectContent>
                              </Select>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                        )}
                        {paymentLoan && (
                          <div className="figure col-span-12 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-border bg-muted/60 px-3 py-2">
                            <p className="text-body-md text-foreground">
                              Owes <span className="font-semibold">{paymentLoan.remaining_amount.toLocaleString()}</span>
                              {(Number(paymentLoan.penalty_total) || 0) > 0 && (
                                <span className="text-body-sm text-muted-foreground"> · {Number(paymentLoan.penalty_total).toLocaleString()} late penalties charged so far</span>
                              )}
                              <span className={cn("block text-body-sm", isOverdue(paymentLoan) || paymentLoan.status === "defaulted" ? "text-destructive" : "text-muted-foreground")}>
                                {paymentLoan.status === "defaulted" && "Marked defaulted: stays so until it is repaid in full · "}
                                Due by {format(parseLocalDate(loanDueDate(paymentLoan.loan_date, paymentLoan.term_months)), settings.dateFormat)} · {dueIn(loanDueDate(paymentLoan.loan_date, paymentLoan.term_months), todayStr).text}
                              </span>
                            </p>
                            <Button type="button" variant="outline" size="sm" onClick={() => paymentForm.setValue("amount", paymentLoan.remaining_amount, { shouldValidate: true, shouldDirty: true })}>
                              Pay in full
                            </Button>
                          </div>
                        )}
                        <FormField control={paymentForm.control} name="amount" render={({ field }) => (
                          <FormItem className="col-span-6 space-y-1">
                            <FormLabel className={FIELD_LABEL}>Payment Amount</FormLabel>
                            <FormControl>
                              <Input type="number" placeholder="Enter payment amount" className="figure" {...field} />
                            </FormControl>
                            <FormMessage className="text-xs" />
                          </FormItem>
                        )} />
                        <FormField control={paymentForm.control} name="date" render={({ field }) => (
                          <FormItem className="col-span-6 space-y-1">
                            <FormLabel className={FIELD_LABEL}>Payment Date</FormLabel>
                            <FormControl>
                              <DatePicker date={field.value} onDateChange={field.onChange} placeholder="Pick a date" disabledThrough={laterOf(entryDates.disabledThrough, paymentLoan ? dayBefore(paymentLoan.loan_date) : null)} disabledAfter={entryDates.disabledAfter} />
                            </FormControl>
                            <FormMessage className="text-xs" />
                          </FormItem>
                        )} />
                      </div>
                      <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
                        <span className="text-xs text-muted-foreground">Amounts in {settings.currency}</span>
                        <div className="flex gap-2">
                          <Button type="button" variant="outline" onClick={() => setOpenCollection(false)}>Cancel</Button>
                          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? <><Loader2 className="animate-spin" />Recording…</> : "Record Payment"}</Button>
                        </div>
                      </div>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>

              {/* Issue Loan Dialog */}
              <Dialog open={openIssue} onOpenChange={(o) => { setOpenIssue(o); if (!o) issueForm.reset(blankIssue()); }}>
                <DialogTrigger asChild>
                  <Button><Plus /> Issue Loan</Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl gap-0 overflow-hidden p-0">
                  <div className="border-b border-border px-5 py-3.5 pr-14">
                    <DialogTitle>Issue New Loan</DialogTitle>
                    <DialogDescription>Assign a loan to a member</DialogDescription>
                  </div>
                  <Form {...issueForm}>
                    <form onSubmit={issueForm.handleSubmit(handleIssueSubmit)} className="flex min-h-0 flex-col">
                      <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto p-5">
                        <div className="grid grid-cols-12 gap-3">
                          <FormField control={issueForm.control} name="memberId" render={({ field }) => (
                            <FormItem className="col-span-5 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Select Member</FormLabel>
                              <Select value={field.value} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger><SelectValue placeholder="Select a member" /></SelectTrigger>
                                </FormControl>
                                <SelectContent>{members.filter((m) => !m.left_on).map((m) => <SelectItem key={m.id} value={m.id}>{fullName(m.name, namesakes.get(m.id))}</SelectItem>)}</SelectContent>
                              </Select>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={issueForm.control} name="date" render={({ field }) => (
                            <FormItem className="col-span-3 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Issue Date</FormLabel>
                              <FormControl>
                                <DatePicker date={field.value} onDateChange={field.onChange} placeholder="Pick a date" disabledThrough={laterOf(entryDates.disabledThrough, issueMember ? dayBefore(issueMember.join_date) : null)} disabledAfter={entryDates.disabledAfter} />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={issueForm.control} name="documentationFee" render={({ field }) => (
                            <FormItem className="col-span-4 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Documentation Fees</FormLabel>
                              <FormControl>
                                <Input type="number" step="any" placeholder="0 for none" className="figure" {...field} value={field.value ?? ""} />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={issueForm.control} name="amount" render={({ field }) => (
                            <FormItem className="col-span-4 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Amount</FormLabel>
                              <FormControl>
                                <Input type="number" placeholder="Enter amount" className="figure" {...field} />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={issueForm.control} name="interestRate" render={({ field }) => (
                            <FormItem className="col-span-4 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Interest rate (%)</FormLabel>
                              <FormControl>
                                <Input type="number" step="any" placeholder="e.g. 10" className="figure" {...field} value={field.value ?? ""} />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={issueForm.control} name="termMonths" render={({ field }) => (
                            <FormItem className="col-span-4 space-y-1">
                              <FormLabel className={FIELD_LABEL}>Duration (months)</FormLabel>
                              <FormControl>
                                <Input type="number" step="any" placeholder="e.g. 12" className="figure" {...field} value={field.value ?? ""} />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <p className="col-span-12 text-xs text-muted-foreground">
                            Agreed for this loan. The interest is flat: charged once on the amount lent, whatever the duration. Enter 0 for no interest.
                            Documentation fees are collected now and go to the reserve fund; they are not added to what the member owes.
                          </p>
                        </div>

                        {issueNeedsCharge && (
                          <FormField control={issueForm.control} name="bankCharge" render={({ field }) => (
                            <FormItem className="space-y-0 rounded-lg border border-border bg-muted/60 p-3">
                              <FormLabel className="text-label-lg">Bank charge on this withdrawal</FormLabel>
                              <div className="mt-2 grid grid-cols-12 items-start gap-3">
                                <div className="col-span-4 space-y-1">
                                  <FormControl>
                                    <Input type="number" placeholder="From the bank statement" className="figure bg-card" {...field} value={field.value ?? ""} />
                                  </FormControl>
                                  <FormMessage className="text-xs" />
                                </div>
                                <p className="col-span-8 text-xs text-muted-foreground">
                                  Loans above {settings.bankChargeThreshold.toLocaleString()} are paid by a cheque the bank charges for. The member repays the charge with
                                  the loan, with no interest on it. Leave it blank if the statement isn't in yet, and add it later from the loan's View.
                                </p>
                              </div>
                            </FormItem>
                          )} />
                        )}

                        {/* What the member will owe and by when, worked out as the terms are typed. */}
                        <div className="rounded-lg border border-border bg-muted/60 p-3">
                          <p className="figure text-label-lg text-foreground">
                            Repayment terms{issueTerm !== null && <> · within {issueTerm} month{issueTerm === 1 ? "" : "s"}</>}
                          </p>
                          {issueRate === null || issueTerm === null ? (
                            <p className="mt-1 text-xs text-muted-foreground">Enter the interest rate and duration to see what the member will owe and by when.</p>
                          ) : (
                            <dl className="mt-2.5 grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-3">
                              <Term label={issueRate > 0 ? `Interest · ${issueRate}% flat` : "Interest"}>
                                {issueRate > 0 ? round2(issueTotal - (Number(issueForm.watch("amount")) || 0)).toLocaleString() : "No interest"}
                              </Term>
                              <Term label="Total payable">{issueTotal.toLocaleString()}</Term>
                              {issueCharge > 0 && <Term label="+ Bank charge">{issueCharge.toLocaleString()}</Term>}
                              {issueCharge > 0 && <Term label="Owed in all">{issueOwed.toLocaleString()}</Term>}
                              {issueDueDate && <Term label="Due by">{format(parseLocalDate(issueDueDate), settings.dateFormat)}</Term>}
                            </dl>
                          )}
                          <div className="mt-2.5 space-y-0.5 border-t border-border pt-2 text-xs text-muted-foreground">
                            <p>Repaid in any amounts, at any time, until it is all paid by the due date.</p>
                            {settings.latePenaltyPerMonth > 0 && (
                              <p className="figure">
                                Late penalty: {settings.latePenaltyPerMonth.toLocaleString()} for each full month unpaid after the due date.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
                        <span className="text-xs text-muted-foreground">Amounts in {settings.currency}</span>
                        <div className="flex gap-2">
                          <Button type="button" variant="outline" onClick={() => setOpenIssue(false)}>Cancel</Button>
                          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? <><Loader2 className="animate-spin" />Issuing…</> : "Issue Loan"}</Button>
                        </div>
                      </div>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        )}
      </div>

      {/* Interest & Penalties. A loan's interest and penalties are part of its balance (the
          Outstanding column below), not an extra amount owed; they are collected together when the
          loan is repaid in full. Each year's loans are listed on the Profit Distribution page. */}
      <section aria-label="Interest and penalties" className="space-y-2">
        <div className={cn("stagger grid grid-cols-1 gap-4", defaultedRows.length > 0 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          <Slip
            label="Interest & penalties collected"
            value={collectedTotal.toLocaleString()}
            tone="good"
            note={
              collectedRows.length > 0
                ? `From ${collectedRows.length} loan${collectedRows.length === 1 ? "" : "s"} repaid in full · interest ${incomeSum(collectedRows, (x) => x.interestReceived).toLocaleString()}, penalties ${incomeSum(collectedRows, (x) => x.penaltiesReceived).toLocaleString()}`
                : "Nothing yet: no loan with interest has been repaid in full"
            }
          />
          <Slip
            label="Still to collect (active)"
            value={toCollectTotal.toLocaleString()}
            note={
              openRows.length > 0
                ? `On ${openRows.length} active loan${openRows.length === 1 ? "" : "s"}, already included in the Outstanding balances below`
                : "Nothing: every active loan's interest has been collected"
            }
          />
          {defaultedRows.length > 0 && (
            <Slip
              label="On defaulted loans"
              value={defaultedTotal.toLocaleString()}
              tone="bad"
              note={`${defaultedRows.length} loan${defaultedRows.length === 1 ? "" : "s"} marked defaulted; collected only if repaid in full`}
            />
          )}
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p className="text-xs text-muted-foreground">
            Interest is added once, when a loan is issued; after the due date a late penalty is added for each full month the loan stays unpaid, until it is marked defaulted.
          </p>
          <Link
            to="/profit-distribution"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm text-[11px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Each year's loans on Profit Distribution <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </section>

      {/* Active Loans */}
      <Card tone="teal" className="ledger-sheet overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 border-b border-border px-4 py-3">
          <div>
            <CardTitle className="figure">Active Loans (<CountUp value={loanStats.activeLoansCount} />)</CardTitle>
            <CardDescription className="figure">
              {loanStats.membersWithLoans} member{loanStats.membersWithLoans === 1 ? "" : "s"} borrowing ·{" "}
              <span className={cn(loanStats.overdueCount > 0 && "font-semibold text-destructive")}>
                Overdue (past the due date): {loanStats.overdueCount} loan{loanStats.overdueCount === 1 ? "" : "s"} · {loanStats.overdueAmount.toLocaleString()}
              </span>
            </CardDescription>
          </div>
          <p className="figure max-w-md text-body-sm text-muted-foreground sm:text-right">
            Loans above {settings.bankChargeThreshold.toLocaleString()} are paid by cheque; the bank charge is added to the balance.
          </p>
        </div>
        {activeLoans.length === 0 ? (
          <p className="px-4 py-10 text-center text-body-md text-muted-foreground">
            No active loans.
            {isAdmin && (
              <>
                {" "}
                <button type="button" className="rounded-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpenIssue(true)}>
                  Issue a loan
                </button>
              </>
            )}
          </p>
        ) : (
          <Table className={TABLE_EDGES}>
            <TableHeader>
              {/* The money columns read left to right as the balance: lent + interest + penalties − repaid. */}
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead className="num">Lent</TableHead>
                <TableHead className={cn("num", WIDE_ONLY)}><Op>+</Op>Interest</TableHead>
                <TableHead className={cn("num", WIDE_ONLY)}><Op>+</Op>Penalties</TableHead>
                <TableHead className="num"><Op>−</Op>Repaid</TableHead>
                <TableHead className="num"><Op>=</Op>Outstanding</TableHead>
                <TableHead>Due By</TableHead>
                <TableHead className="ledger-stick text-right">Account</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activePaged.rows.map((loan) => {
                const overdue = isOverdue(loan);
                const due = dueIn(loanDueDate(loan.loan_date, loan.term_months), todayStr);
                const penaltyTotal = Number(loan.penalty_total) || 0;
                const interest = interestOf(loan);
                return (
                  <TableRow key={loan.id} data-overdue={overdue || undefined} className={cn(overdue && "bg-destructive-soft/20")}>
                    <TableCell className="min-w-[9rem]">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="whitespace-nowrap text-label-lg text-foreground">{loan.member_name || "Unknown"}<NamesakeNote note={namesakes.get(loan.member_id)} /></span>
                        {overdue && <Badge variant="destructive">Overdue</Badge>}
                      </div>
                      <BankChargeNote loan={loan} />
                    </TableCell>
                    <TableCell className="figure num">{loan.amount.toLocaleString()}</TableCell>
                    <TableCell className={cn("figure num", WIDE_ONLY)}>{interest > 0.005 ? interest.toLocaleString() : "—"}</TableCell>
                    <TableCell className={cn("figure num", WIDE_ONLY, penaltyTotal > 0 && "text-destructive")}>{penaltyTotal > 0 ? penaltyTotal.toLocaleString() : "—"}</TableCell>
                    <TableCell className="figure num text-success">{repaidOf(loan).toLocaleString()}</TableCell>
                    <TableCell className={cn("figure num font-semibold", overdue ? "text-destructive" : "text-foreground")}>
                      {loan.remaining_amount.toLocaleString()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className={cn("figure block", overdue ? "font-semibold text-destructive" : "text-foreground")}>
                        {format(parseLocalDate(loanDueDate(loan.loan_date, loan.term_months)), settings.dateFormat)}
                      </span>
                      <span className={cn("figure block text-body-sm", overdue ? "text-destructive" : "text-muted-foreground")}>{due.text}</span>
                    </TableCell>
                    <TableCell className="ledger-stick text-right">
                      <Button variant="outline" size="sm" onClick={() => handleViewLoan(loan)}>View</Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TotalLabel count={activeLoans.length} charges={activeTotals.charges} />
                <TableCell className="figure num">{activeTotals.lent.toLocaleString()}</TableCell>
                <TableCell className={cn("figure num", WIDE_ONLY)}>{activeTotals.interest.toLocaleString()}</TableCell>
                <TableCell className={cn("figure num", WIDE_ONLY)}>{activeTotals.penalties.toLocaleString()}</TableCell>
                <TableCell className="figure num text-success">{activeTotals.repaid.toLocaleString()}</TableCell>
                <TableCell className="figure num">{activeTotals.outstanding.toLocaleString()}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          </Table>
        )}
        <TablePager paged={activePaged} noun="active loans" />
      </Card>

      {/* Defaulted Loans: marked defaulted by the committee, so no longer in the active list above.
          Penalties stop on the day a loan was marked; the balance is still owed. */}
      {defaultedLoans.length > 0 && (
        <Card tone="rose" className="ledger-sheet overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <CardTitle className="figure">Defaulted Loans ({defaultedLoans.length})</CardTitle>
            <CardDescription>
              Marked defaulted by the committee. No late penalty is added after the date a loan was marked defaulted. The balance is still owed by the member: money that comes in is entered with Record Payment. It is provided for in full in the accounts from that date.
            </CardDescription>
          </div>
          <Table className={TABLE_EDGES}>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead className="num">Lent</TableHead>
                <TableHead className={cn("num", WIDE_ONLY)}><Op>+</Op>Interest</TableHead>
                <TableHead className={cn("num", WIDE_ONLY)}><Op>+</Op>Penalties</TableHead>
                <TableHead className="num"><Op>−</Op>Repaid</TableHead>
                <TableHead className="num"><Op>=</Op>Still owed</TableHead>
                <TableHead className={WIDE_ONLY}>Due By</TableHead>
                <TableHead>Defaulted On</TableHead>
                <TableHead className="ledger-stick text-right">Account</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {defaultedPaged.rows.map((loan) => {
                const penaltyTotal = Number(loan.penalty_total) || 0;
                const interest = interestOf(loan);
                return (
                  <TableRow key={loan.id}>
                    <TableCell className="min-w-[9rem]">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="whitespace-nowrap text-label-lg text-foreground">{loan.member_name || "Unknown"}<NamesakeNote note={namesakes.get(loan.member_id)} /></span>
                        <Badge variant="destructive">Defaulted</Badge>
                      </div>
                      <BankChargeNote loan={loan} />
                    </TableCell>
                    <TableCell className="figure num">{loan.amount.toLocaleString()}</TableCell>
                    <TableCell className={cn("figure num", WIDE_ONLY)}>
                      {interest > 0.005 ? (
                        <>
                          {interest.toLocaleString()}
                          <span className="block text-body-sm text-muted-foreground">{Number(loan.interest_rate)}% flat</span>
                        </>
                      ) : "—"}
                    </TableCell>
                    <TableCell className={cn("figure num", WIDE_ONLY, penaltyTotal > 0 && "text-destructive")}>{penaltyTotal > 0 ? penaltyTotal.toLocaleString() : "—"}</TableCell>
                    <TableCell className="figure num text-success">{repaidOf(loan).toLocaleString()}</TableCell>
                    <TableCell className="figure num font-semibold text-destructive">{loan.remaining_amount.toLocaleString()}</TableCell>
                    <TableCell className={cn("figure whitespace-nowrap text-muted-foreground", WIDE_ONLY)}>
                      {format(parseLocalDate(loanDueDate(loan.loan_date, loan.term_months)), settings.dateFormat)}
                    </TableCell>
                    <TableCell className="figure whitespace-nowrap">
                      {loan.defaulted_on ? (
                        <span className="font-semibold text-destructive">{format(parseLocalDate(loan.defaulted_on), settings.dateFormat)}</span>
                      ) : "—"}
                    </TableCell>
                    <TableCell className="ledger-stick text-right">
                      <Button variant="outline" size="sm" onClick={() => handleViewLoan(loan)}>View</Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            {defaultedLoans.length > 1 && (
              <TableFooter>
                <TableRow>
                  <TotalLabel count={defaultedLoans.length} charges={defaultedTotals.charges} />
                  <TableCell className="figure num">{defaultedTotals.lent.toLocaleString()}</TableCell>
                  <TableCell className={cn("figure num", WIDE_ONLY)}>{defaultedTotals.interest.toLocaleString()}</TableCell>
                  <TableCell className={cn("figure num", WIDE_ONLY)}>{defaultedTotals.penalties.toLocaleString()}</TableCell>
                  <TableCell className="figure num text-success">{defaultedTotals.repaid.toLocaleString()}</TableCell>
                  <TableCell className="figure num text-destructive">{defaultedTotals.outstanding.toLocaleString()}</TableCell>
                  <TableCell className={WIDE_ONLY} />
                  <TableCell colSpan={2} />
                </TableRow>
              </TableFooter>
            )}
          </Table>
          <TablePager paged={defaultedPaged} noun="defaulted loans" />
        </Card>
      )}

      {/* Loan account dialog */}
      <Dialog open={!!viewLoan} onOpenChange={(o) => { if (!o) setViewLoan(null); }}>
        <DialogContent className="flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0">
          <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-border px-5 py-3.5 pr-14">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>{viewLoan?.member_name || "Unknown"}<NamesakeNote note={viewLoan ? namesakes.get(viewLoan.member_id) : undefined} /></DialogTitle>
                {viewLoan?.status === "defaulted" ? (
                  <Badge variant="destructive">Defaulted</Badge>
                ) : viewOverdue ? (
                  <Badge variant="destructive">Overdue</Badge>
                ) : viewLoan?.status === "active" ? (
                  <Badge>Active</Badge>
                ) : viewLoan?.status === "paid" ? (
                  <Badge variant="success">Paid</Badge>
                ) : null}
              </div>
              <DialogDescription className="figure">
                Loan Account{viewLoan && <> · issued {format(parseLocalDate(viewLoan.loan_date), settings.dateFormat)}</>} · <AmountsNote />
              </DialogDescription>
            </div>
            {viewLoan && (
              <div className="flex flex-wrap items-center gap-2">
                <ViewReportButton request={{ kind: "loan-statement", loanId: viewLoan.id }} label="Loan Account Statement" />
                {isAdmin && viewLoan.status === 'active' && (viewLoan.amount > settings.bankChargeThreshold || Number(viewLoan.bank_charge) > 0) && (
                  <Button type="button" variant="outline" size="sm" onClick={() => { setChargeText(Number(viewLoan.bank_charge) > 0 ? String(viewLoan.bank_charge) : ""); setChargeOpen(true); }}>
                    <Landmark className="!size-3.5" /> Bank charge
                  </Button>
                )}
                {isAdmin && viewLoan.status !== 'defaulted' && (
                  <Button type="button" variant="danger" size="sm" onClick={() => { setDefaultDate(new Date()); setDefaultOpen(true); }}>
                    <Ban className="!size-3.5" /> Mark as Defaulted
                  </Button>
                )}
              </div>
            )}
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
            {viewLoan && (
              <>
                {/* Where the balance stands */}
                <div className="grid grid-cols-3 gap-3">
                  {([
                    { label: "Owed in all", tone: "teal", value: Number(viewLoan.total_payable) + (Number(viewLoan.bank_charge) || 0) + (Number(viewLoan.penalty_total) || 0) },
                    { label: "Repaid", tone: "emerald", value: Number(viewLoan.total_payable) + (Number(viewLoan.bank_charge) || 0) + (Number(viewLoan.penalty_total) || 0) - Number(viewLoan.remaining_amount) },
                    { label: "Outstanding", tone: "cyan", value: Number(viewLoan.remaining_amount) },
                  ] as const).map((f) => {
                    const owing = f.label === "Outstanding" && f.value > 0.005;
                    return (
                      <div key={f.label} className={cn("rounded-lg border p-3", tinted(owing ? "rose" : f.tone))}>
                        <p className="text-label-sm uppercase tracking-wider text-tone-ink">{f.label}</p>
                        <p className={cn("figure mt-0.5 font-headline text-headline-md", owing ? "text-destructive" : f.label === "Repaid" ? "text-success" : "text-foreground")}>
                          <CountUp value={round2(f.value).toLocaleString()} />
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* The terms */}
                <div>
                  <dl className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-3 rounded-lg border border-border bg-field p-3">
                    <Term label="Amount lent">{Number(viewLoan.amount).toLocaleString()}</Term>
                    <Term label={`Interest · ${Number(viewLoan.interest_rate)}% flat`}>
                      {interestOf(viewLoan) > 0.005 ? interestOf(viewLoan).toLocaleString() : "No interest"}
                    </Term>
                    <Term label="Duration">{viewLoan.term_months} month{viewLoan.term_months === 1 ? "" : "s"}</Term>
                    <Term label="Total payable">{Number(viewLoan.total_payable).toLocaleString()}</Term>
                    {Number(viewLoan.bank_charge) > 0 && <Term label="+ Bank charge">{Number(viewLoan.bank_charge).toLocaleString()}</Term>}
                    {Number(viewLoan.documentation_fee) > 0 && <Term label="Documentation fees (paid at issue)">{Number(viewLoan.documentation_fee).toLocaleString()}</Term>}
                    {viewDueDate && (
                      <Term label="Due by" tone={viewOverdue ? "bad" : undefined}>
                        {format(parseLocalDate(viewDueDate), settings.dateFormat)}
                        {viewLoan.status === "active" && Number(viewLoan.remaining_amount) > 0.005 && (
                          <span className={cn("block text-body-sm font-normal", viewOverdue ? "text-destructive" : "text-muted-foreground")}>{dueIn(viewDueDate, todayStr).text}</span>
                        )}
                      </Term>
                    )}
                  </dl>
                  {Number(viewLoan.penalty_per_month) > 0 && (
                    <p className="figure mt-2 text-xs text-muted-foreground">
                      {viewOverdueFrom ? (
                        <>Already past its due date when brought in from the paper registers, so its late penalties are counted from the cut-over date, {format(parseLocalDate(viewOverdueFrom), settings.dateFormat)}: {Number(viewLoan.penalty_per_month).toLocaleString()} for each full month it stays unpaid after that.</>
                      ) : (
                        <>Repaid in any amounts, at any time, until it is all paid by the due date. Late penalty after that: {Number(viewLoan.penalty_per_month).toLocaleString()} for each full month unpaid.</>
                      )}
                      {viewLoan.status === "defaulted" && viewLoan.defaulted_on && (
                        <> Marked defaulted on {format(parseLocalDate(viewLoan.defaulted_on), settings.dateFormat)}: no penalties after that date.</>
                      )}
                    </p>
                  )}
                </div>
              </>
            )}

            <div className={cn("grid items-start gap-5", viewPenalties.length > 0 && "lg:grid-cols-2")}>
              <section className="min-w-0">
                <h3 className="mb-2 font-headline text-title-md text-foreground">Repayments</h3>
                {viewRepayments.length === 0 ? (
                  <p className="rounded-lg border border-border px-4 py-6 text-center text-body-md text-muted-foreground">No repayments yet.</p>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table className={TABLE_EDGES}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead className="num">Amount</TableHead>
                          <TableHead className="num">Balance after</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {repaymentsPaged.rows.map((row) => (
                          <TableRow key={row.key}>
                            <TableCell className="figure">{row.date ? format(parseLocalDate(row.date), settings.dateFormat) : "Before the cut-over"}</TableCell>
                            <TableCell className="figure num font-semibold text-success">{row.amount.toLocaleString()}</TableCell>
                            <TableCell className="figure num">{Math.max(0, row.balance).toLocaleString()}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <TablePager paged={repaymentsPaged} noun="repayments" />
                  </div>
                )}
              </section>
              {viewPenalties.length > 0 && (
                <section className="min-w-0">
                  <h3 className="mb-2 font-headline text-title-md text-destructive">Late Penalties</h3>
                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table className={TABLE_EDGES}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{viewOverdueFrom ? (endsMonth(viewOverdueFrom) ? "For" : "Month After Cut-over") : "Month Late"}</TableHead>
                          <TableHead>Charged On</TableHead>
                          <TableHead className="num">Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {penaltiesPaged.rows.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell className="figure">{p.penalty_month === 0 ? "From registers" : viewOverdueFrom && endsMonth(viewOverdueFrom) ? penaltyMonthFor(p.charge_date) : p.penalty_month}</TableCell>
                            <TableCell className="figure">{format(parseLocalDate(p.charge_date), settings.dateFormat)}</TableCell>
                            <TableCell className="figure num text-destructive">{Number(p.amount).toLocaleString()}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter>
                        <TableRow>
                          <TableCell colSpan={2}>Total penalties</TableCell>
                          <TableCell className="figure num text-destructive">{(Number(viewLoan?.penalty_total) || 0).toLocaleString()}</TableCell>
                        </TableRow>
                      </TableFooter>
                    </Table>
                    <TablePager paged={penaltiesPaged} noun="penalties" />
                  </div>
                </section>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={chargeOpen} onOpenChange={setChargeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bank charge on this loan's withdrawal</AlertDialogTitle>
            <AlertDialogDescription>
              The amount the bank took for the cheque, as the bank statement shows it. {viewLoan?.member_name || "The member"} repays it with the loan, with no
              interest on it; it is added to the balance owed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <label htmlFor="bankChargeInput" className="block text-label-sm text-foreground">Bank charge</label>
            <Input id="bankChargeInput" inputMode="decimal" value={chargeText} onChange={(e) => setChargeText(e.target.value)} className="figure" placeholder="0" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={chargeSaving}
              onClick={async (e) => {
                e.preventDefault();
                if (!viewLoan) return;
                setChargeSaving(true);
                const ok = await setBankCharge(viewLoan.id, Number(chargeText.replace(/,/g, "")) || 0);
                setChargeSaving(false);
                if (ok) { setChargeOpen(false); setViewLoan(null); }
              }}
            >
              {chargeSaving ? "Saving…" : "Save"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={defaultOpen} onOpenChange={setDefaultOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark this loan as defaulted?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>
                  {viewLoan?.member_name || "This member"}'s loan of <span className="figure">{Number(viewLoan?.amount ?? 0).toLocaleString()}</span>, with{" "}
                  <span className="figure font-semibold text-destructive">{Number(viewLoan?.remaining_amount ?? 0).toLocaleString()}</span> still owed.
                </p>
                <p>
                  No late penalty is added after the date below. Penalties charged up to then stay in the balance, and the accounts
                  provide for the whole balance still owed from that date.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <p className="text-label-sm text-foreground">Date the committee decided</p>
            <DatePicker date={defaultDate} onDateChange={setDefaultDate} placeholder="Pick a date" disabledThrough={books.cutoverDate} disabledAfter={todayStr} />
            {defaultProblem && defaultDate && <p className="text-xs text-destructive">{defaultProblem}</p>}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleMarkDefaulted(); }}
              disabled={!!defaultProblem || defaultSaving}
              className={buttonVariants({ variant: "destructive" })}
            >
              {defaultSaving ? "Saving…" : "Mark as defaulted"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** A field's label: 11px semibold, above its control. */
const FIELD_LABEL = "text-label-sm font-semibold leading-[15px]";
/** The first and last columns line up with the panel header's padding. */
const TABLE_EDGES = "[&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4";

const round2 = (n: number) => Math.round(n * 100) / 100;
/** A loan's interest: flat, charged once when it was issued. */
const interestOf = (loan: LoanWithMember) => round2(Number(loan.total_payable) - Number(loan.amount));
/** Repaid so far: all the loan has owed (payable, bank charge, penalties) less what is still owed. */
const repaidOf = (loan: LoanWithMember) =>
  round2(Number(loan.total_payable) + (Number(loan.bank_charge) || 0) + (Number(loan.penalty_total) || 0) - Number(loan.remaining_amount));
/** The totals row of a list of loans. */
const totalsOf = (list: LoanWithMember[]) => {
  const sum = (pick: (l: LoanWithMember) => number) => round2(list.reduce((s, l) => s + pick(l), 0));
  return {
    lent: sum((l) => Number(l.amount)),
    charges: sum((l) => Number(l.bank_charge) || 0),
    interest: sum(interestOf),
    penalties: sum((l) => Number(l.penalty_total) || 0),
    repaid: sum(repaidOf),
    outstanding: sum((l) => Number(l.remaining_amount)),
  };
};

/** The + / − / = before a money column's head: the columns read as the balance, left to right. */
function Op({ children }: { children: ReactNode }) {
  return <span className={cn("mr-1 text-muted-foreground/60", WIDE_ONLY)}>{children}</span>;
}

/** Under a member's name: the bank charge on the loan's cheque, which is in the balance. */
function BankChargeNote({ loan }: { loan: LoanWithMember }) {
  if (!(Number(loan.bank_charge) > 0)) return null;
  return (
    <span className="figure block text-body-sm text-muted-foreground" title="Bank charge on the withdrawal, repaid with the loan">
      Incl. {Number(loan.bank_charge).toLocaleString()} bank charge
    </span>
  );
}

/** First cell of a totals row: how many loans, and the bank charges the balances include. */
function TotalLabel({ count, charges }: { count: number; charges: number }) {
  return (
    <TableCell className="whitespace-nowrap">
      <span className="figure">Total · {count} loan{count === 1 ? "" : "s"}</span>
      {charges > 0 && <span className="figure block text-body-sm font-normal text-muted-foreground">Incl. {charges.toLocaleString()} bank charges</span>}
    </TableCell>
  );
}

/** A figure in a strip of terms: small muted label, the value in semibold ink. */
function Term({ label, children, tone }: { label: string; children: ReactNode; tone?: "bad" }) {
  return (
    <div className="min-w-0">
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className={cn("figure text-label-lg", tone === "bad" ? "text-destructive" : "text-foreground")}>{children}</dd>
    </div>
  );
}

/**
 * A summary slip of the Interest & Penalties row, tinted by what it counts: emerald collected,
 * cyan still to collect, rose on defaulted loans.
 */
function Slip({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "good" | "bad" }) {
  return (
    <div className={cn("ledger-sheet rounded-lg border p-3.5", tinted(tone === "good" ? "emerald" : tone === "bad" ? "rose" : "cyan"))}>
      <p className="text-label-sm uppercase tracking-wider text-tone-ink">{label}</p>
      <p className={cn("figure mt-1 font-headline text-headline-md", tone === "good" ? "text-success" : tone === "bad" ? "text-destructive" : "text-foreground")}>
        <CountUp value={value} />
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
