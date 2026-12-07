import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { TablePager, usePaged } from "@/components/TablePager";
import { cn } from "@/lib/utils";
import { groupByYear, type YearGroup } from "@/lib/openYears";

/**
 * A long record split by year, one line per year that opens and closes on a click. The open years
 * (not yet shared out at an AGM, lib/openYears.ts) start open and the distributed ones
 * closed, so a screen shows what is still in play in full and each settled year as its one line.
 * Each year's rows are paged like the app's other tables.
 */

interface YearGroupsProps<T> {
  /** In the order they are shown (newest first). */
  rows: T[];
  yearOf: (row: T) => number;
  /** The latest year distributed at an AGM (null: none yet, every year is open). */
  settledYear: number | null;
  /** What a row is, for the pager ("meetings"). */
  noun: string;
  /** The year line's figures, e.g. "12 meetings · 240,000 collected". */
  summary?: (rows: T[], year: number) => ReactNode;
  /** Draws a page of one year's rows; `offset` is the number of that year's rows before the page. */
  renderRows: (rows: T[], offset: number) => ReactNode;
  /** Inside a table: the number of columns. Leave out for a list. */
  colSpan?: number;
  /** Goes back to each year's first page when this changes (e.g. the member a dialog shows). */
  resetKey?: string | number | null;
}

export default function YearGroups<T>({ rows, yearOf, ...rest }: YearGroupsProps<T>) {
  const groups = groupByYear(rows, yearOf);
  return <>{groups.map((g) => <YearSection key={g.year} group={g} {...rest} />)}</>;
}

function YearSection<T>({ group, settledYear, noun, summary, renderRows, colSpan, resetKey }: Omit<YearGroupsProps<T>, "rows" | "yearOf"> & { group: YearGroup<T> }) {
  const closed = settledYear !== null && group.year <= settledYear;
  // Whether the reader has opened a closed year or closed an open one; the default follows the rule.
  const [flipped, setFlipped] = useState(false);
  const open = closed ? flipped : !flipped;
  const paged = usePaged(group.rows, `${resetKey ?? ""}|${group.year}`);
  const thisYear = new Date().getFullYear();
  const state = closed ? "Distributed" : group.year < thisYear ? "Awaiting the AGM" : "This year";

  const line = (
    <button
      type="button"
      onClick={() => setFlipped((f) => !f)}
      aria-expanded={open}
      className={cn(
        "flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2 text-left transition-colors hover:bg-primary/5",
        "bg-ledger-wash",
      )}
    >
      {open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="figure font-display text-base font-bold text-foreground">{group.year}</span>
      <span
        className={cn(
          "rounded-sm border px-1.5 py-px text-[11px] font-medium",
          closed ? "border-border bg-muted text-muted-foreground" : "border-primary/30 bg-primary/10 text-primary",
        )}
      >
        {state}
      </span>
      <span className="figure ml-auto text-xs text-muted-foreground">
        {summary ? summary(group.rows, group.year) : `${group.rows.length} ${noun}`}
      </span>
    </button>
  );

  if (colSpan) {
    return (
      <>
        <TableBody>
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={colSpan} className="border-t border-ledger-margin/40 p-0">{line}</TableCell>
          </TableRow>
        </TableBody>
        {open && (
          <TableBody>
            {renderRows(paged.rows, paged.offset)}
            {paged.pages > 1 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={colSpan} className="p-0">
                  <TablePager paged={paged} noun={`${noun} in ${group.year}`} className="border-t-0" />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        )}
      </>
    );
  }

  return (
    <section className="border-t border-ledger-margin/40 first:border-t-0">
      {line}
      {open && (
        <>
          {renderRows(paged.rows, paged.offset)}
          <TablePager paged={paged} noun={`${noun} in ${group.year}`} />
        </>
      )}
    </section>
  );
}
