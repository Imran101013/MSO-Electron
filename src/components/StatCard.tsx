import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { tinted, type Tone } from "@/lib/tones";
import CountUp from "@/components/CountUp";

interface StatCardProps {
  /** The slip's colour (src/lib/tones.ts): its tint, top edge, icon tile and caption. Without
   * one it takes the page's colour. */
  color?: Tone;
  title: string;
  value: string | number;
  icon: LucideIcon;
  trend?: string;
  trendUp?: boolean;
  /** A plain line under the value, e.g. what the figure is made of or the date it is for. */
  note?: string;
  /** Extra classes for the slip itself. */
  bgColor?: string;
  /** The icon's colour, if not the slip's. Only its text colour classes are used (e.g. "text-success"). */
  iconColor?: string;
  /** "danger" makes the slip rose (overdue loans), with its caption and figure in rose. ("binding"
   * is kept for older markup: every slip now has its coloured top edge.) */
  tone?: "default" | "danger" | "binding";
  /** The figure's money meaning: green for money collected, rose for money owed or lost. */
  valueTone?: "default" | "success" | "danger";
}

// Keeps only the text colours of an iconColor written for the old icon chips
// ("border-… bg-… text-…" → "text-…").
const textOnly = (classes?: string) =>
  (classes ?? "")
    .split(/\s+/)
    .filter((c) => /^(dark:)?text-/.test(c))
    .join(" ");

/**
 * A summary slip (MSO Ledger, coloured 2026-12-10): tinted in its colour with a 3px top edge of
 * it, a small uppercase caption in the colour's ink with the icon in a tile on the right, the
 * figure in Hanken Grotesk, and an optional note underneath.
 */
export default function StatCard({ title, value, icon: Icon, trend, trendUp, note, bgColor, color, iconColor, tone = "default", valueTone = "default" }: StatCardProps) {
  const danger = tone === "danger";
  return (
    <article
      className={cn(
        "ledger-sheet flex h-full flex-col justify-between gap-2 rounded-lg border p-4 text-card-foreground",
        tinted(danger ? "rose" : color),
        bgColor,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-tone-ink">{title}</span>
        {/* The tile stands out of the caption's line without making it taller. */}
        <span aria-hidden className="-my-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-tone/15">
          <Icon className={cn("h-4 w-4", (!danger && textOnly(iconColor)) || "text-tone")} />
        </span>
      </div>
      <p
        className={cn(
          "figure break-words font-headline text-headline-lg",
          danger || valueTone === "danger" ? "text-destructive" : valueTone === "success" ? "text-success" : "text-foreground",
        )}
      >
        {/* Counts up from zero when the slip first shows its figure. */}
        <CountUp value={value} />
      </p>
      {trend && (
        <p className={cn("figure flex items-center gap-1 text-xs font-medium", trendUp ? "text-success" : "text-destructive")}>
          {trendUp ? "▲" : "▼"} {trend}
        </p>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </article>
  );
}
