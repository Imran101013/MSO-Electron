import type { Settings } from "@/contexts/SettingsContext";

/**
 * The layout every WhatsApp message from MSO shares: a letterhead, bold capital section headings,
 * figures in monospace blocks with the amounts right-aligned in one column, and a footer.
 * WhatsApp formatting: *bold*, _italic_, ```monospace```, "> " quote.
 */

/** Monospace blocks are this many characters wide, so they don't wrap on a phone held upright. */
export const BLOCK_WIDTH = 28;

export const RULE = "━".repeat(16);

/** The organisation's full name: the one set in Settings, or Mogh Students Organisation. */
export const orgName = (settings: Pick<Settings, "organizationName">) => {
  const name = settings.organizationName?.trim();
  return name && name.toUpperCase() !== "MSO" ? name : "Mogh Students Organisation";
};

/** Organisation name in bold capitals, the kind of message, and a rule. */
export const letterhead = (settings: Pick<Settings, "organizationName">, title: string) => [
  `*${orgName(settings).toUpperCase()} (MSO)*`,
  title,
  RULE,
];

export const heading = (text: string) => `*${text.toUpperCase()}*`;

/** A blank line, the rule, and one italic line. */
export const footer = (text: string) => ["", RULE, `_${text}_`];

export interface FigureRow {
  label: string;
  /** A number is formatted as money; text (e.g. "absent", "18 of 20") is shown as it is. */
  amount: number | string;
  /** "+", "-" or "=" in a column of its own before the label, for workings. */
  sign?: "+" | "-" | "=";
  /**
   * A tag after the label (e.g. "ON LEAVE"). When the label and tag don't fit beside the amount,
   * they get a line of their own and the amount goes on the next line, so the name isn't cut.
   */
  tag?: string;
}

const hasPaise = (n: number) => Math.abs(n - Math.round(n)) > 0.005;

/**
 * Label / amount lines in a monospace block, every amount right-aligned at the block's edge.
 * "rule" draws a line under the figures above it. If any amount has paise, all of them show two
 * decimals, so the digits line up; otherwise none do.
 */
export function figureBlock(rows: Array<FigureRow | "rule">): string {
  const figures = rows.filter((r): r is FigureRow => r !== "rule");
  const decimals = figures.some((r) => typeof r.amount === "number" && hasPaise(r.amount)) ? 2 : 0;
  const text = (a: number | string) =>
    typeof a === "number" ? a.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : a;
  const signs = figures.some((r) => r.sign);
  const amountWidth = Math.max(0, ...figures.map((r) => text(r.amount).length));
  const labelWidth = Math.max(1, BLOCK_WIDTH - (signs ? 2 : 0) - amountWidth - 2);
  const fit = (label: string, tag?: string) => {
    const end = tag ? ` ${tag}` : "";
    const room = Math.max(1, labelWidth - end.length);
    return `${label.length > room ? `${label.slice(0, room - 1)}…` : label}${end}`.padEnd(labelWidth);
  };
  const lines = rows.flatMap((r) => {
    if (r === "rule") return ["-".repeat(BLOCK_WIDTH)];
    const sign = signs ? `${r.sign ?? " "} ` : "";
    const amount = text(r.amount).padStart(amountWidth);
    const tagged = r.tag ? `${r.label} ${r.tag}` : "";
    // Too long beside the amount, but fits the width on its own: name and tag on one line,
    // the amount under it at the same right edge as the others.
    if (r.tag && tagged.length > labelWidth && sign.length + tagged.length <= BLOCK_WIDTH) {
      return [`${sign}${tagged}`, `${" ".repeat(BLOCK_WIDTH - amountWidth)}${amount}`];
    }
    return [`${sign}${fit(r.label, r.tag)}  ${amount}`];
  });
  return "```" + lines.join("\n") + "```";
}
