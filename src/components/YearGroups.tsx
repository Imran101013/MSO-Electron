import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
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
  const state = closed ? "Closed year" : group.year < thisYear ? "Open year · awaiting the AGM" : "Open year";

  const line = (
    <button
      type="button"
      onClick={() => setFlipped((f) => !f)}
      aria-expanded={open}
      // The year bar (MSO Ledger): "2026 (Open year)" on the wash of the colour it is in, its
      // figures on the right.
      className={cn(
        "flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-left transition-colors duration-100 hover:bg-tone/15",
        "bg-ledger-wash",
      )}
    >
      {/* One chevron that turns down as the year opens, and back as it closes. */}
      <ChevronRight aria-hidden className={cn("h-4 w-4 shrink-0 text-tone transition-transform duration-200 ease-out", open && "rotate-90")} />
      <span className="figure text-[13px] font-semibold text-foreground">{group.year}</span>
      <span className={cn("text-[13px] font-semibold", closed ? "text-muted-foreground" : "text-tone-ink")}>({state})</span>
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
            <TableCell colSpan={colSpan} className="border-y border-border p-0">{line}</TableCell>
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
    <section className="border-t border-border first:border-t-0">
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
