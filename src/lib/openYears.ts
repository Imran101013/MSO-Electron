import { useEffect, useState } from "react";
import { format } from "date-fns";
import { useBooksConfig } from "@/lib/books";
import { dbQuery } from "@/lib/db";

/**
 * The open years: a year whose profit has been shared out at an AGM is closed (its records are
 * settled, see lib/auditUndo.ts), and every later year is open. Screens show the open years in full
 * and each closed year folded into one line (components/YearGroups.tsx); reports open on them.
 */

/** The latest year whose profit has been distributed, or null when none has been. */
export function settledYearOf(distributions: { profit_year?: number | null; profitYear?: number | null }[]): number | null {
  let y: number | null = null;
  for (const d of distributions) {
    const v = d.profit_year ?? d.profitYear;
    if (v != null && (y === null || Number(v) > y)) y = Number(v);
  }
  return y;
}

/** The first day of the open years (yyyy-MM-dd), or null when no year has been distributed yet. */
export function openYearsFrom(settledYear: number | null): string | null {
  return settledYear === null ? null : `${settledYear + 1}-01-01`;
}

/** The settled year, loaded from the database; `ready` is false until it has been read. */
export function useSettledYear(): { settledYear: number | null; ready: boolean } {
  const [state, setState] = useState<{ settledYear: number | null; ready: boolean }>({ settledYear: null, ready: false });
  useEffect(() => {
    let live = true;
    dbQuery<{ y: number | null }>("SELECT MAX(profit_year)::int AS y FROM public.profit_distributions")
      .then(([r]) => { if (live) setState({ settledYear: r?.y == null ? null : Number(r.y), ready: true }); })
      .catch(() => { if (live) setState({ settledYear: null, ready: true }); });
    return () => { live = false; };
  }, []);
  return state;
}

/** The days a date picker greys out for a new entry (lib/books.ts entryDateProblem checks the same when
 * it is saved): up to the cut-over or the end of the last closed year, and after today. */
export function useEntryDates(): { disabledThrough: string | null; disabledAfter: string } {
  const { config } = useBooksConfig();
  const { settledYear } = useSettledYear();
  const closed = settledYear === null ? "" : `${settledYear}-12-31`;
  const cutover = config.cutoverDate ?? "";
  return { disabledThrough: (closed > cutover ? closed : cutover) || null, disabledAfter: format(new Date(), "yyyy-MM-dd") };
}

export interface YearGroup<T> {
  year: number;
  rows: T[];
}

/** Rows grouped by year, newest year first; each year keeps the rows in the order given. */
export function groupByYear<T>(rows: T[], yearOf: (row: T) => number): YearGroup<T>[] {
  const byYear = new Map<number, T[]>();
  for (const row of rows) {
    const y = yearOf(row);
    const list = byYear.get(y);
    if (list) list.push(row);
    else byYear.set(y, [row]);
  }
  return [...byYear.entries()].sort(([a], [b]) => b - a).map(([year, list]) => ({ year, rows: list }));
}

/** The year of a yyyy-MM-dd date. */
export const yearOfDay = (day: string) => Number(String(day).slice(0, 4));
