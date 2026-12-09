import { endOfMonth, format, startOfMonth, subMonths } from "date-fns";
import { todayKey, type ReportPeriod } from "@/utils/accounting";
import { openYearsFrom } from "@/lib/openYears";

/** The periods a report can be made for: the Reports page and Send statements offer the same ones. */
export type PeriodPreset = "open" | "all" | "this-year" | "last-year" | "this-month" | "last-month" | "custom";

export const PRESETS: { value: PeriodPreset; label: string }[] = [
  { value: "open", label: "Open years" },
  { value: "all", label: "Since inception" },
  { value: "this-year", label: "This year to date" },
  { value: "last-year", label: "Last financial year" },
  { value: "this-month", label: "This month to date" },
  { value: "last-month", label: "Last month" },
  { value: "custom", label: "Custom period" },
];

const iso = (d: Date) => format(d, "yyyy-MM-dd");

/**
 * "open": the years not yet shared out at an AGM, from 1 January after the last year distributed
 * (lib/openYears.ts); earlier years come in as the balances brought forward. Since inception
 * while no year has been distributed.
 */
export function resolvePeriod(preset: PeriodPreset, settledYear: number | null, from?: Date, to?: Date): ReportPeriod {
  const today = todayKey();
  const now = new Date();
  const y = now.getFullYear();
  switch (preset) {
    case "open": {
      const start = openYearsFrom(settledYear);
      // This year distributed early: nothing is open, so the year itself.
      return { from: start && start > today ? `${y}-01-01` : start, to: today };
    }
    case "this-year":
      return { from: `${y}-01-01`, to: today };
    case "last-year":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case "this-month":
      return { from: iso(startOfMonth(now)), to: today };
    case "last-month": {
      const prev = subMonths(now, 1);
      return { from: iso(startOfMonth(prev)), to: iso(endOfMonth(prev)) };
    }
    case "custom":
      return { from: from ? iso(from) : null, to: to ? iso(to) : today };
    default:
      return { from: null, to: today };
  }
}

/** "01/01/2026 – 08/12/2026", or "Inception – 08/12/2026" for a period with no start. */
export const periodText = (p: ReportPeriod, fmt: (key: string) => string) =>
  p.from ? `${fmt(p.from)} – ${fmt(p.to)}` : `Inception – ${fmt(p.to)}`;
