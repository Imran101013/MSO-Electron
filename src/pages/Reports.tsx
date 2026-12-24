import React, { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { badgeVariants } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/contexts/SettingsContext";
import { buildBooks, parseDay } from "@/utils/accounting";
import { type ReportKind, type ReportRequest } from "@/utils/pdfReports";
import { useReportViewer } from "@/contexts/ReportViewerContext";
import { toast } from "sonner";
import {
  BookOpen,
  HandCoins,
  PiggyBank,
  CalendarDays,
  ClipboardList,
  UserSquare2,
  Landmark,
  Scale,
  BookText,
  PieChart,
  Clock,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/tones";
import AmountsNote from "@/components/AmountsNote";
import { settledYearOf } from "@/lib/openYears";
import { periodText as rangeOf, resolvePeriod, type PeriodPreset } from "@/lib/reportPeriods";
import PeriodPicker from "@/components/PeriodPicker";

type Scope = "period" | "as-at" | "distribution";

const SCOPE_LABEL: Record<Scope, string> = { period: "Period", "as-at": "As at", distribution: "Per distribution" };

/** The scope chip: navy for a period report, grey for a position as at the end date. */
const scopeChip = (scope: Scope) => badgeVariants({ variant: scope === "period" ? "default" : "muted" });

export default function ReportsPage() {
  const { members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit, refreshData } = useOrganization();
  const { settings } = useSettings();
  const { openReport } = useReportViewer();

  const [preset, setPreset] = useState<PeriodPreset>("open");
  const [customFrom, setCustomFrom] = useState<Date | undefined>();
  const [customTo, setCustomTo] = useState<Date | undefined>();
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);
  const [selectedDistributionId, setSelectedDistributionId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(true);

  // Reload records on open so the member, loan and distribution pickers are current. (The viewer
  // reloads again before building each report.)
  useEffect(() => {
    let active = true;
    refreshData().finally(() => active && setRefreshing(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One derived ledger feeds every report so figures agree across documents.
  const books = useMemo(
    () => buildBooks({ members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit }),
    [members, meetings, reserveTransactions, profitDistributions, bankProfits, accountCharges, openingProfit],
  );

  const settledYear = settledYearOf(profitDistributions);
  const period = resolvePeriod(preset, settledYear, customFrom, customTo);
  const periodInvalid = !!period.from && period.from > period.to;
  const fmt = (key: string) => format(parseDay(key), settings.dateFormat || "dd/MM/yyyy");
  const periodText = rangeOf(period, fmt);
  const scopeText = (scope: Scope) =>
    scope === "period" ? `Period · ${periodText}` : scope === "as-at" ? `As at · ${fmt(period.to)}` : "Per distribution";

  const view = (kind: ReportKind, extra: Omit<ReportRequest, "kind" | "period"> = {}) => {
    if (periodInvalid) {
      toast.error("The period start date is after its end date");
      return;
    }
    openReport({ kind, period, ...extra });
  };

  const report = (kind: ReportKind, scope: Scope, props: Pick<ReportRowProps, "icon" | "title" | "description">, extra?: Omit<ReportRequest, "kind" | "period">, picker?: React.ReactNode, disabled?: boolean) => (
    <ReportRow
      {...props}
      scope={scope}
      scopeTitle={scopeText(scope)}
      picker={picker}
      disabled={disabled}
      onView={() => view(kind, extra)}
    />
  );

  return (
    <div className="space-y-5">
      {/* Page head, with the reporting period every report below is made for */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div className="min-w-0 flex-1 basis-[20rem]">
          <h1 className="font-headline text-headline-lg text-foreground">Reports</h1>
          <p className="text-body-md text-muted-foreground">
            Financial statements, ledgers and registers on the MSO letterhead. View a report, then
            download it from the viewer. · <AmountsNote />
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <label htmlFor="report-period" className="text-label-sm text-foreground">
            Reporting period
          </label>
          <PeriodPicker
            id="report-period"
            preset={preset}
            onPresetChange={setPreset}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={setCustomFrom}
            onCustomToChange={setCustomTo}
            period={period}
            fmt={fmt}
          />
        </div>
      </div>

      {/* What the scope chips on each report mean; whether the records are still loading */}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <p className="max-w-3xl text-body-sm leading-[22px] text-muted-foreground">
          <span className={scopeChip("period")}>Period</span> reports cover the selected dates with
          balances brought forward. <span className={scopeChip("as-at")}>As at</span> reports show the
          position at the end date. Open years start after the last year distributed at an AGM.
        </p>
        <p
          role="status"
          className={cn(
            "flex items-center gap-1.5 text-body-sm leading-[22px]",
            periodInvalid ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {refreshing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading latest records…
            </>
          ) : periodInvalid ? (
            "Start date is after end date"
          ) : null}
        </p>
      </div>

      <div className="stagger grid grid-cols-1 gap-4">
        <Section title="Financial Statements" tone="navy">
          {report("financial-statements", "period", {
            icon: Landmark,
            title: "Financial Statements",
            description:
              "Financial position, income & expenditure, changes in funds, cash flows, notes and approval page.",
          })}
          {report("trial-balance", "as-at", {
            icon: Scale,
            title: "Trial Balance",
            description:
              "Debit and credit balances of every account, proving the books agree.",
          })}
          {report("cash-book", "period", {
            icon: BookText,
            title: "Cash Book",
            description:
              "Every receipt and payment by voucher, with running cash balance.",
          })}
        </Section>

        <Section title="Member Accounts" tone="sky">
          {report(
            "member-statement",
            "period",
            {
              icon: BookOpen,
              title: "Member Account Statement",
              description:
                "Savings and loan accounts for one member, with balances brought forward.",
            },
            { memberId: selectedMemberId ?? undefined },
            <Select
              value={selectedMemberId ?? undefined}
              onValueChange={(v) => setSelectedMemberId(v || null)}
            >
              <SelectTrigger className="h-7 w-56 text-xs" aria-label="Member">
                <SelectValue placeholder="Select a member…" />
              </SelectTrigger>
              <SelectContent>
                {books.members.map((m) => {
                  // Two members with the same name are told apart by father's name.
                  const twin =
                    !!m.fatherName &&
                    books.members.some(
                      (o) => o.dbId !== m.dbId && o.name === m.name,
                    );
                  return (
                    <SelectItem key={m.dbId} value={m.dbId}>
                      {twin
                        ? `${m.name} (father's name ${m.fatherName})`
                        : m.name}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>,
            !selectedMemberId,
          )}
          {report("member-register", "as-at", {
            icon: UserSquare2,
            title: "Register of Members",
            description:
              "Members in order of admission with contact details and balances.",
          })}
        </Section>

        <Section title="Loans" tone="teal">
          {report("loan-portfolio", "as-at", {
            icon: HandCoins,
            title: "Loan Portfolio",
            description:
              "All loans with due dates, penalties and balances, plus interest and penalties charged, received and outstanding.",
          })}
          {report("active-loans", "as-at", {
            icon: Clock,
            title: "Active Loans",
            description:
              "Loans still being repaid, soonest due first, with the time left to each due date and anything overdue; defaulted loans listed separately.",
          })}
          {report("paid-loans", "period", {
            icon: CheckCircle2,
            title: "Paid Loans",
            description:
              "Loans repaid in full in the period, by year, with the interest and late penalties collected on each.",
          })}
          {report(
            "loan-statement",
            "as-at",
            {
              icon: BookOpen,
              title: "Loan Account Statement",
              description:
                "Terms, interest and penalties, and every repayment and charge on one loan.",
            },
            { loanId: selectedLoanId ?? undefined },
            <Select
              value={selectedLoanId ?? undefined}
              onValueChange={(v) => setSelectedLoanId(v || null)}
            >
              <SelectTrigger className="h-7 w-64 text-xs" aria-label="Loan">
                <SelectValue placeholder="Select a loan…" />
              </SelectTrigger>
              <SelectContent>
                {books.loans.length === 0 ? (
                  <SelectItem value="__none" disabled>
                    No loans available
                  </SelectItem>
                ) : (
                  [...books.loans].reverse().map((l) => (
                    <SelectItem key={l.dbId} value={l.dbId}>
                      <span className="figure">
                        {l.loanNo} · {l.memberName} · {l.principal.toLocaleString()}
                      </span>
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>,
            !selectedLoanId,
          )}
        </Section>

        <Section title="Funds & Collections" tone="emerald">
          {report("contribution-register", "period", {
            icon: ClipboardList,
            title: "Contribution Register",
            description:
              "One page a year: what each member paid at each meeting, with member and meeting totals.",
          })}
          {report("reserve-ledger", "period", {
            icon: PiggyBank,
            title: "Reserve Fund Ledger",
            description:
              "Donations, profit allocations and expenses with running fund balance.",
          })}
          {report(
            "profit-distribution",
            "distribution",
            {
              icon: PieChart,
              title: "Profit Distribution Statement",
              description:
                "How the year's profit is made up, the reserve fund's share, each member's dividend and the absence charges taken from their savings.",
            },
            { distributionId: selectedDistributionId ?? undefined },
            <Select
              value={selectedDistributionId ?? undefined}
              onValueChange={(v) => setSelectedDistributionId(v || null)}
            >
              <SelectTrigger className="h-7 w-56 text-xs" aria-label="Distribution">
                <SelectValue
                  placeholder={
                    books.distributions.length
                      ? "Latest distribution"
                      : "None recorded"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {books.distributions.length === 0 ? (
                  <SelectItem value="__none" disabled>
                    No distributions recorded
                  </SelectItem>
                ) : (
                  [...books.distributions].reverse().map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      <span className="figure">
                        {d.voucher} · {fmt(d.date.slice(0, 10))} ·{" "}
                        {d.totalProfit.toLocaleString()}
                      </span>
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>,
            books.distributions.length === 0,
          )}
        </Section>

        <Section title="Governance" tone="violet">
          {report("meetings-register", "period", {
            icon: CalendarDays,
            title: "Meetings & Attendance Register",
            description:
              "Year by year: each meeting's agenda, resolutions and collections, and an attendance grid (present, absent, on leave, out of station) by member.",
          })}
        </Section>
      </div>
    </div>
  );
}

/* ── Sub-components ── */

/** One group of reports: a panel in its colour, its name on the colour's wash, a row per report on white. */
function Section({ title, tone, children }: { title: string; tone: Tone; children: React.ReactNode }) {
  return (
    <Card tone={tone} className="ledger-sheet overflow-hidden">
      <h2 className="border-b border-border bg-ledger-wash px-4 py-2.5 font-headline text-title-md text-foreground">
        {title}
      </h2>
      <div className="divide-y divide-ledger-rule bg-card">{children}</div>
    </Card>
  );
}

interface ReportRowProps {
  icon: React.ElementType;
  title: string;
  description: string;
  scope: Scope;
  /** The scope with its dates, for the chip's tooltip. */
  scopeTitle: string;
  picker?: React.ReactNode;
  disabled?: boolean;
  onView: () => void;
}

/**
 * One report: its name with the Period / As at chip, what it contains under it, then the picker
 * (for one member, loan or distribution) and View at the right edge. On a narrow panel the picker
 * and View drop below the description.
 */
function ReportRow({ icon: Icon, title, description, scope, scopeTitle, picker, disabled, onView }: ReportRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
      <div className="flex min-w-0 flex-1 basis-[22rem] items-center gap-3">
        <Icon className="h-5 w-5 shrink-0 text-tone" aria-hidden="true" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="font-sans text-label-lg tracking-normal text-foreground">{title}</h3>
            <span className={scopeChip(scope)} title={scopeTitle}>
              {SCOPE_LABEL[scope]}
            </span>
          </div>
          <p className="text-body-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
        {picker}
        <Button size="sm" className="px-3" onClick={onView} disabled={disabled} aria-label={`View ${title}`}>
          View
        </Button>
      </div>
    </div>
  );
}
