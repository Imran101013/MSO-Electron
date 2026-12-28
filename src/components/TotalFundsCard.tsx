import { Layers } from "lucide-react";
import CountUp from "@/components/CountUp";
import { cn } from "@/lib/utils";
import { tinted } from "@/lib/tones";
import type { Balances } from "@/utils/accounting";

type Row = { label: string; value: number };

/** One side of the total: its parts, one to a line, and the total they come to. */
function Side({ title, rows, total, loading }: { title: string; rows: Row[]; total: number; loading: boolean }) {
  const figure = (n: number) => <CountUp value={loading ? "—" : n.toLocaleString()} />;
  return (
    <div className="flex flex-col">
      <p className="text-label-sm text-tone-ink">{title}</p>
      <dl className="mt-1 flex flex-1 flex-col text-body-md">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-3 py-1">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="figure text-foreground">{figure(r.value)}</dd>
          </div>
        ))}
        <div className="mt-auto flex items-baseline justify-between gap-3 border-t border-tone/40 pt-1.5 font-semibold text-foreground">
          <dt>Total</dt>
          <dd className="figure">{figure(total)}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * Total MSO Funds on the Savings page (user, 28/12/2026; not on the Dashboard): everything MSO owns today, seen from both sides. Where the
 * money is (the bank, and what is owed on active loans) and whose it is (members, the reserve fund,
 * and profit not yet shared out) are the same money, so they are never added together. The figures
 * are the books' own, the "Total assets" and "Total funds" of the Financial Statements. Defaulted
 * loans may never be repaid, so they are left out of the total and shown under it.
 */
export default function TotalFundsCard({ funds, loading }: { funds: Balances; loading: boolean }) {
  return (
    <section
      aria-label="Total MSO Funds"
      className={cn("ledger-sheet grid grid-cols-1 gap-x-8 gap-y-4 rounded-lg border p-5 text-card-foreground sm:grid-cols-2 lg:grid-cols-3", tinted("indigo"))}
    >
      <div className="flex items-start justify-between gap-3 sm:col-span-2 lg:col-span-1">
        <div>
          <p className="text-label-sm uppercase tracking-wider text-tone-ink">Total MSO Funds</p>
          <p className="figure mt-1 font-display text-[20px] text-foreground">
            <CountUp value={loading ? "—" : funds.totalAssets.toLocaleString()} duration={1100} />
          </p>
          <p className="text-body-sm text-muted-foreground">Everything MSO owns today: the money in the bank and the money owed on loans.</p>
          {!loading && funds.allowance > 0 && (
            <p className="mt-2 text-body-sm text-muted-foreground">
              Not counted: <span className="figure font-semibold text-destructive">{funds.allowance.toLocaleString()}</span> owed on defaulted loans.
            </p>
          )}
        </div>
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-tone/15">
          <Layers className="h-5 w-5 text-tone" />
        </span>
      </div>
      <Side
        title="Where the money is"
        rows={[
          { label: "Total Savings (bank balance)", value: funds.cash },
          { label: "Loans Outstanding", value: funds.netLoans },
        ]}
        total={funds.totalAssets}
        loading={loading}
      />
      <Side
        title="Whose money it is"
        rows={[
          { label: "Members' savings", value: funds.savings },
          { label: "Reserve fund", value: funds.reserve },
          { label: funds.surplus < 0 ? "Loss not yet covered" : "Profit not yet shared", value: funds.surplus },
        ]}
        total={funds.totalFunds}
        loading={loading}
      />
    </section>
  );
}
