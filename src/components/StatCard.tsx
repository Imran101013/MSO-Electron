import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  trend?: string;
  trendUp?: boolean;
  /** A plain line under the value, e.g. what the figure is made of or the date it is for. */
  note?: string;
  /** Extra classes for the slip itself. */
  bgColor?: string;
  /** The icon's colour. Only its text colour classes are used (e.g. "text-success"). */
  iconColor?: string;
  /** "danger" tints the whole slip rose (overdue loans); "binding" adds the navy top edge. */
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
 * A summary slip (MSO Ledger): a small uppercase caption with its icon on the right, the figure in
 * Hanken Grotesk, and an optional note underneath.
 */
export default function StatCard({ title, value, icon: Icon, trend, trendUp, note, bgColor, iconColor, tone = "default", valueTone = "default" }: StatCardProps) {
  const danger = tone === "danger";
  return (
    <article
      className={cn(
        "flex h-full flex-col justify-between gap-2 rounded-lg border bg-card p-4 text-card-foreground",
        danger ? "border-destructive/40 bg-destructive-soft/25 dark:bg-card" : "border-border",
        tone === "binding" && "ledger-sheet",
        bgColor,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn("text-[11px] font-semibold uppercase leading-[15px] tracking-wider", danger ? "text-destructive" : "text-muted-foreground")}>
          {title}
        </span>
        <Icon aria-hidden className={cn("h-[18px] w-[18px] shrink-0", danger ? "text-destructive" : textOnly(iconColor) || "text-primary")} />
      </div>
      <p
        className={cn(
          "figure break-words font-headline text-headline-lg",
          danger || valueTone === "danger" ? "text-destructive" : valueTone === "success" ? "text-success" : "text-foreground",
        )}
      >
        {value}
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
