/**
 * MSO PDF reports.
 *
 * Every report is rendered from the derived ledger in ./accounting so figures agree
 * across documents. House style follows common practice for audited statements:
 * A4, MSO letterhead with logo on every page, document reference and issue date,
 * right-aligned figures to two decimals, negatives in (parentheses), nil as "-",
 * single rules above subtotals and double rules under totals, balances carried
 * forward, "Page x of y", and signature panels where approval is expected.
 */
import jsPDF from "jspdf";
import { autoTable, type CellDef, type RowInput, type Styles } from "jspdf-autotable";
import { addMonths, differenceInCalendarDays, differenceInMonths, differenceInYears, format } from "date-fns";
import { timePattern } from "@/lib/utils";
import logoUrl from "@/assets/mso-logo.png";
import {
  AGING_LABELS,
  EPS,
  KIND_LABELS,
  SAVINGS_KINDS,
  type AgingBucket,
  type Books,
  type LedgerEntry,
  type LoanPosition,
  type ReportPeriod,
  dividendOf,
  entriesInPeriod,
  openingDate,
  parseDay,
  savingsEffect,
  r2,
} from "./accounting";
import { dueIn } from "./loanPenalty";
import { registersAbsenceFine } from "@/lib/books";

export type ReportKind =
  | "financial-statements"
  | "trial-balance"
  | "cash-book"
  | "member-statement"
  | "member-register"
  | "loan-portfolio"
  | "loan-statement"
  | "active-loans"
  | "paid-loans"
  | "contribution-register"
  | "reserve-ledger"
  | "profit-distribution"
  | "meetings-register";

export interface ReportRequest {
  kind: ReportKind;
  period: ReportPeriod;
  memberId?: string;
  loanId?: string;
  distributionId?: string;
}

export interface ReportSettings {
  organizationName?: string;
  dateFormat?: string;
  timeFormat?: string;
  currency?: string;
  /** Taken from a member's savings at the AGM for each meeting of the year they were absent at. */
  absencePenaltyPerMeeting?: number;
}

// ───────────────────────── Formatting ─────────────────────────

type RGB = [number, number, number];

// The app's colour scheme (src/index.css), taken from the MSO seal: its navy (#244272) for
// headings and rules, its sun gold (#E79B28) for attention lines, a navy-black ink, the seal's
// steel greys, a pale navy band for totals, and green / rose for money meaning. Gold is too light
// for text on white paper, so a letter in gold uses goldInk (4.9:1).
const C = {
  navy: [36, 66, 114] as RGB,
  gold: [231, 155, 40] as RGB,
  goldInk: [158, 101, 18] as RGB,
  ink: [18, 28, 43] as RGB,
  muted: [88, 99, 116] as RGB,
  rule: [215, 220, 229] as RGB,
  zebra: [247, 248, 251] as RGB,
  band: [233, 238, 247] as RGB,
  panel: [244, 246, 248] as RGB,
  good: [27, 131, 82] as RGB,
  bad: [219, 36, 60] as RGB,
  white: [255, 255, 255] as RGB,
};

const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Accounting format: 1,234.00 · (1,234.00) for negatives · "-" for nil. */
export const money = (n: number | null | undefined) => {
  if (n === null || n === undefined || Number.isNaN(n)) return "";
  if (Math.abs(n) < EPS) return "-";
  return n < 0 ? `(${nf.format(-n)})` : nf.format(n);
};

/** Inline/headline figures: like `money` but a nil amount reads "0.00" rather than "-". */
const plain = (n: number) => (Math.abs(n) < EPS ? "0.00" : money(n));

const amt = (cur: string, n: number) => `${cur} ${plain(n)}`;

const pct = (n: number | null, digits = 2) => (n === null || !Number.isFinite(n) ? "-" : `${(n * 100).toFixed(digits)}%`);

const sumOf = <T>(items: T[], pick: (t: T) => number) => r2(items.reduce((s, t) => s + (pick(t) || 0), 0));

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Settings default the name to the "MSO" abbreviation; documents carry the full registered name. */
const resolveOrgName = (name?: string) => {
  const n = (name || "").trim();
  return !n || n.toUpperCase() === "MSO" ? "Mogh Students Organisation" : n;
};

// ───────────────────────── Logo ─────────────────────────

let logoPromise: Promise<string | null> | null = null;

/** Loads the bundled MSO seal once, flattened onto white so it embeds without an alpha mask. */
function loadLogo(): Promise<string | null> {
  if (!logoPromise) {
    logoPromise = new Promise<string | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(null);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = logoUrl;
    }).then((result) => {
      if (!result) logoPromise = null; // allow a retry on the next report
      return result;
    });
  }
  return logoPromise;
}

// ───────────────────────── Page layout ─────────────────────────

interface ReportContext {
  orgName: string;
  dateFormat: string;
  timeFormat: string;
  currency: string;
  /** Absence penalty per meeting as currently set. */
  absenceFine: number;
  /** The last year kept in the paper registers, when absences were brought in from it, and the charge
   * for each (the rule then, entered in the opening-balances file). */
  registersAbsenceFine: { year: number; fine: number } | null;
  logo: string | null;
  generatedAt: Date;
}

interface ReportMeta {
  code: string;
  title: string;
  subtitle: string;
  landscape?: boolean;
  confidential?: boolean;
}

type Align = "l" | "r" | "c";

interface TableSpec {
  head: string[];
  body: RowInput[];
  foot?: RowInput[];
  align: Align[];
  widths?: Array<number | "auto">;
  fontSize?: number;
  empty?: string;
  /** Double rule under numeric footer cells (grand totals). Default true. */
  doubleRule?: boolean;
  /** Tighter rows, for the yearly registers so a year's members fit on one page. */
  compact?: boolean;
}

type Line =
  | { t: "section"; label: string }
  | { t: "item"; label: string; note?: string; v: Array<number | null>; indent?: number; bold?: boolean }
  | { t: "sub"; label: string; v: Array<number | null> }
  | { t: "total"; label: string; v: Array<number | null> }
  | { t: "gap" };

const HALIGN: Record<Align, "left" | "right" | "center"> = { l: "left", r: "right", c: "center" };

type Fmt = (key: string) => string;

const fmtDay = (key: string, pattern: string) => format(parseDay(key), pattern);

/** "01/01/2026 to 25/09/2026" or "Inception to 25/09/2026". */
const rangeText = (d: Fmt, p: ReportPeriod) => (p.from ? `${d(p.from)} to ${d(p.to)}` : `Inception to ${d(p.to)}`);

/** "18 years, 8 months" / "5 months" / "less than a month" from one yyyy-MM-dd day to another. */
const timeBetween = (from: string, to: string) => {
  const months = differenceInMonths(parseDay(to), parseDay(from));
  if (months < 1) return "less than a month";
  const part = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "");
  return [part(Math.floor(months / 12), "year"), part(months % 12, "month")].filter(Boolean).join(", ");
};

const periodSubtitle = (d: Fmt, p: ReportPeriod) => (p.from ? `For the period ${rangeText(d, p)}` : `From inception to ${d(p.to)}`);
const PT = 0.3528; // mm per point

class Report {
  readonly doc: jsPDF;
  readonly W: number;
  readonly H: number;
  readonly M = 14;
  readonly TOP = 26;
  readonly FIRST_TOP = 52.5;
  readonly BOTTOM: number;
  readonly ref: string;
  y: number;

  constructor(readonly meta: ReportMeta, readonly ctx: ReportContext) {
    this.doc = new jsPDF({ orientation: meta.landscape ? "landscape" : "portrait", unit: "mm", format: "a4", compress: true });
    this.W = this.doc.internal.pageSize.getWidth();
    this.H = this.doc.internal.pageSize.getHeight();
    this.BOTTOM = this.H - 18;
    this.y = this.FIRST_TOP;
    this.ref = `MSO/${meta.code}/${format(ctx.generatedAt, "yyyyMMdd-HHmm")}`;
    this.doc.setProperties({
      title: `${ctx.orgName} - ${meta.title}`,
      subject: `${meta.title} - ${meta.subtitle}`,
      author: ctx.orgName,
      creator: "MSO",
      keywords: `MSO, ${meta.title}, ${this.ref}`,
    });
    this.doc.setLanguage("en-GB");
  }

  get cw() {
    return this.W - 2 * this.M;
  }

  readonly d: Fmt = (key) => fmtDay(key, this.ctx.dateFormat);

  readonly long: Fmt = (key) => fmtDay(key, "d MMMM yyyy");

  private font(size: number, style: "normal" | "bold" | "italic" | "bolditalic" = "normal", color: RGB = C.ink) {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(size);
    this.doc.setTextColor(...color);
  }

  private text(s: string, x: number, y: number, opts: { align?: "left" | "right" | "center"; charSpace?: number } = {}) {
    const { align = "left", charSpace = 0 } = opts;
    if (!charSpace || align === "left") {
      this.doc.text(s, x, y, { baseline: "top", align, charSpace });
      return;
    }
    // jsPDF aligns on the unspaced width, so letter-spaced text drifts; position it from the left instead.
    const w = this.spacedWidth(s, charSpace);
    this.doc.text(s, align === "right" ? x - w : x - w / 2, y, { baseline: "top", charSpace });
  }

  private spacedWidth(s: string, charSpace: number) {
    return this.doc.getTextWidth(s) + charSpace * Math.max(0, s.length - 1);
  }

  private fit(s: string, width: number) {
    if (this.doc.getTextWidth(s) <= width) return s;
    let t = s;
    while (t.length > 1 && this.doc.getTextWidth(`${t}...`) > width) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  }

  private lastY() {
    return (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }

  ensure(h: number) {
    if (this.y + h > this.BOTTOM) this.newPage();
  }

  newPage() {
    this.doc.addPage();
    this.y = this.TOP;
  }

  gap(h = 3) {
    this.y += h;
  }

  heading(label: string, keepWithNext = 26) {
    this.ensure(keepWithNext);
    this.y += 1.5;
    this.font(9.6, "bold", C.navy);
    this.text(label.toUpperCase(), this.M, this.y, { charSpace: 0.25 });
    this.doc.setDrawColor(...C.gold);
    this.doc.setLineWidth(0.7);
    this.doc.line(this.M, this.y + 5, this.M + 16, this.y + 5);
    this.y += 8.5;
  }

  subheading(label: string) {
    this.ensure(14);
    this.font(8.6, "bold", C.ink);
    this.text(label, this.M, this.y);
    this.y += 5.2;
  }

  statementTitle(title: string, sub: string) {
    this.ensure(40);
    const cx = this.W / 2;
    this.font(11.5, "bold", C.navy);
    this.text(title.toUpperCase(), cx, this.y, { align: "center", charSpace: 0.3 });
    this.font(8.8, "normal", C.ink);
    this.text(sub, cx, this.y + 5.8, { align: "center" });
    this.font(7.2, "italic", C.muted);
    this.y += 16.5;
  }

  paragraph(s: string, o: { size?: number; style?: "normal" | "bold" | "italic"; color?: RGB; indent?: number; after?: number } = {}) {
    const size = o.size ?? 8.2;
    const lh = size * PT * 1.42;
    const x = this.M + (o.indent ?? 0);
    this.font(size, o.style ?? "normal", o.color ?? C.ink);
    const lines: string[] = this.doc.splitTextToSize(s, this.cw - (o.indent ?? 0));
    for (const ln of lines) {
      if (this.y + lh > this.BOTTOM) {
        this.newPage();
        this.font(size, o.style ?? "normal", o.color ?? C.ink);
      }
      this.text(ln, x, this.y);
      this.y += lh;
    }
    this.y += o.after ?? 2;
  }

  note(s: string) {
    this.paragraph(s, { size: 7.2, style: "italic", color: C.muted, after: 1.5 });
  }

  /**
   * Label / value pairs in a shaded box, `cols` to a row, each value cut to its column. A pair
   * marked "wide" has a row of its own and wraps onto more lines instead (an address). With
   * `photo` (a JPEG or PNG data URL) the picture stands at the box's right, the pairs beside it.
   */
  infoGrid(pairs: Array<[string, string] | [string, string, "wide"]>, cols = 3, photo?: string | null) {
    const rowH = 9.6;
    const lineH = 3.7;
    const pad = 3;
    const photoSize = photo ? 25 : 0;
    const gridW = photo ? this.cw - photoSize - pad : this.cw;
    const colW = gridW / cols;
    // Where each pair goes, worked out in the values' font before anything is drawn.
    this.font(8.6, "bold", C.ink);
    const cells: Array<{ k: string; x: number; top: number; lines: string[] }> = [];
    let col = 0;
    let top = 2.3;
    for (const [k, v, wide] of pairs) {
      if (wide) {
        if (col > 0) {
          top += rowH;
          col = 0;
        }
        const lines = this.doc.splitTextToSize(v || "-", gridW - 2 * pad) as string[];
        cells.push({ k, x: pad, top, lines });
        top += rowH + (lines.length - 1) * lineH;
      } else {
        cells.push({ k, x: col * colW + pad, top, lines: [this.fit(v || "-", colW - 2 * pad)] });
        col += 1;
        if (col === cols) {
          col = 0;
          top += rowH;
        }
      }
    }
    if (col > 0) top += rowH;
    const h = Math.max(top + 0.3, photoSize + 2 * pad);
    this.ensure(h + 4);
    this.doc.setFillColor(...C.panel);
    this.doc.setDrawColor(...C.rule);
    this.doc.setLineWidth(0.15);
    this.doc.rect(this.M, this.y, this.cw, h, "FD");
    for (const c of cells) {
      const x = this.M + c.x;
      const y = this.y + c.top;
      this.font(6.1, "bold", C.muted);
      this.text(c.k.toUpperCase(), x, y, { charSpace: 0.2 });
      this.font(8.6, "bold", C.ink);
      c.lines.forEach((ln, i) => this.text(ln, x, y + 3.3 + i * lineH));
    }
    if (photo) {
      // Fitted into its square, centred, so a photo that isn't square keeps its shape.
      try {
        const box = { x: this.M + this.cw - pad - photoSize, y: this.y + pad };
        const { width, height } = this.doc.getImageProperties(photo);
        const scale = photoSize / Math.max(width, height);
        const w = width * scale;
        const ph = height * scale;
        this.doc.addImage(photo, photo.startsWith("data:image/png") ? "PNG" : "JPEG", box.x + (photoSize - w) / 2, box.y + (photoSize - ph) / 2, w, ph);
        this.doc.setDrawColor(...C.rule);
        this.doc.setLineWidth(0.2);
        this.doc.rect(box.x, box.y, photoSize, photoSize, "S");
      } catch {
        // A photo jsPDF can't read is left out; the statement is still complete without it.
      }
    }
    this.y += h + 5;
  }

  kpis(items: Array<{ label: string; value: string; sub?: string; tone?: "good" | "bad" }>) {
    const gap = 3;
    const n = items.length;
    const w = (this.cw - gap * (n - 1)) / n;
    this.font(6.4, "normal");
    const subs = items.map((it) => (it.sub ? (this.doc.splitTextToSize(it.sub, w - 6) as string[]).slice(0, 2) : []));
    const h = 17.5 + (subs.some((s) => s.length > 1) ? 2.8 : 0);
    this.ensure(h + 5);
    items.forEach((it, i) => {
      const x = this.M + i * (w + gap);
      this.doc.setFillColor(...C.panel);
      this.doc.setDrawColor(...C.rule);
      this.doc.setLineWidth(0.15);
      this.doc.rect(x, this.y, w, h, "FD");
      this.doc.setDrawColor(...C.gold);
      this.doc.setLineWidth(0.9);
      this.doc.line(x, this.y + 0.45, x + w, this.y + 0.45);
      this.font(6, "bold", C.muted);
      this.text(this.fit(it.label.toUpperCase(), w - 6), x + 3, this.y + 3.2, { charSpace: 0.2 });
      this.font(11, "bold", it.tone === "good" ? C.good : it.tone === "bad" ? C.bad : C.ink);
      this.text(this.fit(it.value, w - 6), x + 3, this.y + 7.4);
      this.font(6.4, "normal", C.muted);
      subs[i].forEach((ln, k) => this.text(this.fit(ln, w - 6), x + 3, this.y + 13 + k * 2.8));
    });
    this.y += h + 5.5;
  }

  table(spec: TableSpec) {
    const fs = spec.fontSize ?? 7.8;
    const columnStyles: Record<number, Partial<Styles>> = {};
    spec.align.forEach((a, i) => {
      columnStyles[i] = { halign: HALIGN[a], cellWidth: spec.widths?.[i] ?? "auto" };
    });
    const body: RowInput[] = spec.body.length
      ? spec.body
      : [[{ content: spec.empty ?? "No records for the selected period.", colSpan: spec.head.length, styles: { halign: "center", fontStyle: "italic", textColor: C.muted } }]];
    this.ensure(20);
    autoTable(this.doc, {
      startY: this.y,
      head: [spec.head],
      body,
      foot: spec.foot,
      theme: "plain",
      margin: { top: this.TOP, bottom: this.H - this.BOTTOM, left: this.M, right: this.M },
      styles: {
        font: "helvetica",
        fontSize: fs,
        textColor: C.ink,
        cellPadding: spec.compact ? { top: 0.95, bottom: 0.95, left: 1.5, right: 1.5 } : { top: 1.45, bottom: 1.45, left: 1.7, right: 1.7 },
        lineColor: C.rule,
        lineWidth: { top: 0, right: 0, bottom: 0.1, left: 0 },
        valign: "middle",
        overflow: "linebreak",
      },
      headStyles: { fillColor: C.navy, textColor: C.white, fontStyle: "bold", fontSize: fs - 0.6, lineWidth: 0, valign: "bottom" },
      footStyles: { fillColor: C.band, textColor: C.ink, fontStyle: "bold", lineColor: C.navy, lineWidth: { top: 0.35, right: 0, bottom: 0, left: 0 } },
      alternateRowStyles: { fillColor: C.zebra },
      columnStyles,
      showHead: "everyPage",
      showFoot: "lastPage",
      rowPageBreak: "avoid",
      didParseCell: (h) => {
        if (h.section !== "body" && h.cell.colSpan === 1) h.cell.styles.halign = columnStyles[h.column.index]?.halign ?? "left";
      },
      didDrawCell: (h) => {
        if (spec.doubleRule === false || h.section !== "foot" || spec.align[h.column.index] !== "r" || h.cell.colSpan > 1) return;
        if (!h.cell.text.join("").trim()) return;
        const { x, y, width, height } = h.cell;
        this.doc.setDrawColor(...C.navy);
        this.doc.setLineWidth(0.18);
        this.doc.line(x + 2, y + height - 1.0, x + width - 0.6, y + height - 1.0);
        this.doc.line(x + 2, y + height - 0.4, x + width - 0.6, y + height - 0.4);
      },
    });
    this.y = this.lastY() + 5.5;
  }

  /** Financial-statement layout: particulars, optional note ref, value columns with sub/total rules. */
  statement(lines: Line[], headers: string[], opts: { note?: boolean; valueWidth?: number } = {}) {
    const noteCol = !!opts.note;
    const nVal = headers.length;
    const first = noteCol ? 2 : 1;
    const valW = opts.valueWidth ?? (nVal >= 4 ? 27 : nVal === 3 ? 30 : 34);
    const span = first + nVal;
    const kinds: Line["t"][] = [];
    const body: RowInput[] = lines.map((ln) => {
      kinds.push(ln.t);
      if (ln.t === "gap") return [{ content: "", colSpan: span, styles: { minCellHeight: 2.2, cellPadding: 0 } }];
      if (ln.t === "section") {
        return [{ content: ln.label.toUpperCase(), colSpan: span, styles: { fontStyle: "bold", textColor: C.navy, fontSize: 7.4, cellPadding: { top: 3.4, bottom: 1.1, left: 1.7, right: 1.7 } } }];
      }
      const strong = ln.t !== "item" || !!ln.bold;
      const indent = ln.t === "item" && !ln.bold ? 4 + (ln.indent ?? 0) * 4 : 1.7;
      const cells: CellDef[] = [{ content: ln.label, styles: { fontStyle: strong ? "bold" : "normal", cellPadding: { top: 1.35, bottom: 1.35, left: indent, right: 1.7 } } }];
      if (noteCol) cells.push({ content: ln.t === "item" ? ln.note ?? "" : "", styles: { halign: "center", textColor: C.muted } });
      ln.v.forEach((v) => cells.push({ content: money(v), styles: { fontStyle: strong ? "bold" : "normal" } }));
      return cells;
    });
    const columnStyles: Record<number, Partial<Styles>> = { 0: { cellWidth: "auto" } };
    if (noteCol) columnStyles[1] = { cellWidth: 11, halign: "center" };
    for (let i = first; i < span; i++) columnStyles[i] = { cellWidth: valW, halign: "right" };

    this.ensure(24);
    autoTable(this.doc, {
      startY: this.y,
      head: [["", ...(noteCol ? ["Note"] : []), ...headers]],
      body,
      theme: "plain",
      margin: { top: this.TOP, bottom: this.H - this.BOTTOM, left: this.M, right: this.M },
      styles: { font: "helvetica", fontSize: 8, textColor: C.ink, cellPadding: { top: 1.35, bottom: 1.35, left: 1.7, right: 1.7 }, lineWidth: 0, valign: "middle" },
      headStyles: { fontStyle: "bold", textColor: C.navy, fontSize: 7.3, lineColor: C.navy, lineWidth: { top: 0, right: 0, bottom: 0.4, left: 0 }, valign: "bottom" },
      columnStyles,
      showHead: "everyPage",
      rowPageBreak: "avoid",
      didParseCell: (h) => {
        if (h.section === "head") h.cell.styles.halign = h.column.index >= first ? "right" : h.column.index === 1 && noteCol ? "center" : "left";
      },
      didDrawCell: (h) => {
        if (h.section !== "body" || h.column.index < first || h.cell.colSpan > 1) return;
        const k = kinds[h.row.index];
        if ((k !== "sub" && k !== "total") || !h.cell.text.join("").trim()) return;
        const { x, y, width, height } = h.cell;
        this.doc.setDrawColor(...C.ink);
        this.doc.setLineWidth(0.2);
        this.doc.line(x + 3, y + 0.25, x + width - 0.6, y + 0.25);
        if (k === "total") {
          this.doc.line(x + 3, y + height - 0.9, x + width - 0.6, y + height - 0.9);
          this.doc.line(x + 3, y + height - 0.3, x + width - 0.6, y + height - 0.3);
        }
      },
    });
    this.y = this.lastY() + 5;
  }

  signatures(roles: string[], lead?: string) {
    this.ensure(36);
    if (lead) this.paragraph(lead, { size: 7.8, color: C.muted });
    this.y += 13;
    const gap = 10;
    const w = (this.cw - gap * (roles.length - 1)) / roles.length;
    roles.forEach((role, i) => {
      const x = this.M + i * (w + gap);
      this.doc.setDrawColor(...C.ink);
      this.doc.setLineWidth(0.25);
      this.doc.line(x, this.y, x + w, this.y);
      this.font(7.6, "bold", C.ink);
      this.text(role, x, this.y + 1.8);
      this.font(6.3, "normal", C.muted);
      this.text("Name, signature and date", x, this.y + 5.4);
    });
    this.y += 12;
  }

  private drawLogo(x: number, y: number, size: number) {
    if (this.ctx.logo) {
      this.doc.addImage(this.ctx.logo, "PNG", x, y, size, size, "mso-logo", "FAST");
      return;
    }
    // Fallback mark if the image asset could not be loaded.
    this.doc.setFillColor(...C.navy);
    this.doc.circle(x + size / 2, y + size / 2, size / 2, "F");
    this.doc.setDrawColor(...C.gold);
    this.doc.setLineWidth(size * 0.04);
    this.doc.circle(x + size / 2, y + size / 2, size / 2 - size * 0.08, "S");
    this.font(size * 0.9, "bold", C.white);
    this.doc.text("MSO", x + size / 2, y + size / 2, { align: "center", baseline: "middle" });
  }

  private drawLetterhead() {
    const { M, W } = this;
    // The seal spans the reference/date block on the right (top of "DOCUMENT REF." to the date's
    // baseline), and the name and tagline are centred against it.
    this.drawLogo(M, 10.3, 14.4);
    const x = M + 18.4;
    this.font(14.5, "bold", C.navy);
    this.text(this.ctx.orgName.toUpperCase(), x, 12.45, { charSpace: 0.35 });
    this.font(7.9, "normal", C.muted);
    this.text("MSO  |  Member Savings, Loans & Reserve Fund Records", x, 19.85);

    this.font(6, "bold", C.muted);
    this.text("DOCUMENT REF.", W - M, 10.2, { align: "right", charSpace: 0.25 });
    this.text("DATE OF ISSUE", W - M, 19, { align: "right", charSpace: 0.25 });
    this.font(8.4, "bold", C.ink);
    this.text(this.ref, W - M, 13.3, { align: "right" });
    this.text(`${format(this.ctx.generatedAt, this.ctx.dateFormat)}  ${format(this.ctx.generatedAt, timePattern(this.ctx.timeFormat))}`, W - M, 22.1, { align: "right" });

    this.doc.setDrawColor(...C.navy);
    this.doc.setLineWidth(0.7);
    this.doc.line(M, 29.5, W - M, 29.5);
    this.doc.setDrawColor(...C.gold);
    this.doc.setLineWidth(0.35);
    this.doc.line(M, 30.6, W - M, 30.6);

    this.font(15, "bold", C.ink);
    this.text(this.meta.title, M, 35);
    this.font(8.8, "normal", C.muted);
    this.text(this.meta.subtitle, M, 42.2);
    if (this.meta.confidential) {
      this.font(6.4, "bold", C.bad);
      const label = "CONFIDENTIAL";
      const w = this.spacedWidth(label, 0.3) + 4.8;
      this.doc.setDrawColor(...C.bad);
      this.doc.setLineWidth(0.3);
      this.doc.rect(W - M - w, 35.5, w, 5.2, "S");
      this.text(label, W - M - w / 2, 36.8, { align: "center", charSpace: 0.3 });
    }
  }

  private drawRunningHeader() {
    const { M, W } = this;
    // Sized to the two text lines beside it, as on the letterhead.
    this.drawLogo(M, 8, 6.6);
    this.font(8.6, "bold", C.navy);
    this.text(this.ctx.orgName.toUpperCase(), M + 9.4, 7.8, { charSpace: 0.25 });
    this.font(7.8, "normal", C.ink);
    this.text(this.meta.title, M + 9.4, 12.4);
    this.font(7.2, "normal", C.muted);
    this.text(this.meta.subtitle, W - M, 7.8, { align: "right" });
    this.text(this.ref, W - M, 12.4, { align: "right" });
    this.doc.setDrawColor(...C.navy);
    this.doc.setLineWidth(0.4);
    this.doc.line(M, 20.2, W - M, 20.2);
    this.doc.setDrawColor(...C.gold);
    this.doc.setLineWidth(0.25);
    this.doc.line(M, 21, W - M, 21);
  }

  private drawFooter(page: number, pages: number) {
    const { M, W, H } = this;
    this.doc.setDrawColor(...C.rule);
    this.doc.setLineWidth(0.2);
    this.doc.line(M, H - 12.5, W - M, H - 12.5);
    this.font(6.5, "normal", C.muted);
    const left = `Computer-generated by MSO from the records of ${this.ctx.orgName}  |  ${this.ref}`;
    this.text(this.meta.confidential ? `${left}  |  CONFIDENTIAL` : left, M, H - 10.4);
    this.font(6.8, "bold", C.ink);
    this.text(`Page ${page} of ${pages}`, W - M, H - 10.4, { align: "right" });
  }

  finalize() {
    const pages = this.doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      this.doc.setPage(i);
      if (i === 1) this.drawLetterhead();
      else this.drawRunningHeader();
      this.drawFooter(i, pages);
    }
    return this.doc;
  }
}

// ───────────────────────── Shared helpers ─────────────────────────

const periodLong = (r: Report, p: ReportPeriod) =>
  p.from ? `For the period from ${r.long(p.from)} to ${r.long(p.to)}` : `For the period from inception to ${r.long(p.to)}`;

/** A distribution's reserve share as a percentage (one decimal). */
const shareOf = (d: { totalProfit: number; reserveAllocation: number }) =>
  d.totalProfit > 0 ? Math.round((Number(d.reserveAllocation) / Number(d.totalProfit)) * 1000) / 10 : 0;
const pctText = (n: number) => `${Math.round(n * 10) / 10}%`;


const loanStatus = (pos: LoanPosition) =>
  pos.state === "paid" ? "Repaid" : pos.state === "defaulted" ? "Defaulted" : pos.daysPastDue > 0 ? "Overdue" : "Current";

const bfRow = (cols: number, label: string, date: string, balance: number, balanceCol: number): RowInput => {
  const cells: CellDef[] = Array.from({ length: cols }, () => ({ content: "" }));
  cells[0] = { content: date };
  cells[2] = { content: label };
  cells[balanceCol] = { content: money(balance) };
  return cells.map((c) => ({ ...c, styles: { fontStyle: "bold", fillColor: C.band } }));
};

function portfolio(books: Books, asAt: string) {
  const positions = books.loans.map((l) => books.loanPositionAt(l, asAt)).filter((p): p is LoanPosition => !!p);
  const open = positions.filter((p) => p.state !== "paid");
  // A loan's balance is everything still owed: interest (charged at issue) and penalties (charged
  // monthly after the due date) are part of it.
  const balance = sumOf(open, (p) => p.outstanding);
  const buckets = (Object.keys(AGING_LABELS) as AgingBucket[]).map((b) => {
    const ps = open.filter((p) => p.bucket === b);
    const bb = sumOf(ps, (p) => p.outstanding);
    return {
      bucket: b,
      label: AGING_LABELS[b],
      count: ps.length,
      balance: bb,
      arrears: sumOf(ps, (p) => p.arrears),
      share: balance > 0 ? bb / balance : null,
      allowance: b === "defaulted" ? bb : 0,
    };
  });
  const overdue = open.filter((p) => p.daysPastDue > 0);
  return { positions, open, balance, overdue, arrears: sumOf(open, (p) => p.arrears), buckets };
}

function agingTable(r: Report, pf: ReturnType<typeof portfolio>) {
  r.table({
    head: ["Classification", "Loans", "Balance outstanding", "% of portfolio", `Arrears`, `Allowance`],
    align: ["l", "r", "r", "r", "r", "r"],
    widths: ["auto", 14, 34, 24, 30, 30],
    body: pf.buckets.map((b) => [b.label, String(b.count), money(b.balance), pct(b.share, 1), money(b.arrears), money(b.allowance)]),
    foot: [["Total loan portfolio", String(pf.open.length), money(pf.balance), pf.balance > 0 ? "100.0%" : "-", money(pf.arrears), money(sumOf(pf.buckets, (b) => b.allowance))]],
  });
}

const INTEREST_RULE_NOTE =
  "Interest is charged once, when a loan is issued, and after the due date a late penalty is added to the balance for each full month until the loan is paid in full, penalties included, or is marked defaulted. Both are part of the loan's outstanding balance, not an amount owed on top of it. Repayments only reduce the balance; they are not split between the amount lent, interest and penalties. A loan's interest and penalties are therefore collected together, on the date the loan is repaid in full; until then they are still to collect, within the balance.";

/**
 * Per-loan interest and late penalties: what was charged, when it was collected (the loan was
 * repaid in full) and what is still to collect. "Still to collect" is already inside the loan's
 * outstanding balance, so it is never labelled "outstanding" here.
 */
function interestPenaltyTable(r: Report, positions: LoanPosition[], o: { borrower: boolean }) {
  const rows = positions.filter((x) => x.loan.interest > EPS || x.penaltiesCharged > EPS);
  const collectedOn = (x: LoanPosition) => (x.loan.paidInFullOn && x.loan.paidInFullOn <= x.asAt ? r.d(x.loan.paidInFullOn) : "-");
  const collected = (x: LoanPosition) => r2(x.interestReceived + x.penaltyReceived);
  const toCollect = (x: LoanPosition) => r2(x.interestOutstanding + x.penaltyOutstanding);
  const lead = (x: LoanPosition) => (o.borrower ? [x.loan.loanNo, x.loan.memberName] : [x.loan.loanNo]);
  const blank = o.borrower ? ["", `${rows.length} loans`] : ["Total"];
  r.table({
    head: [...(o.borrower ? ["Loan no.", "Borrower"] : ["Loan no."]), "Rate", "Interest charged", "Penalties charged", "Collected on (paid in full)", "Collected", "Still to collect (in balance)"],
    align: [...(o.borrower ? ["l", "l"] : ["l"]) as Align[], "r", "r", "r", "l", "r", "r"],
    widths: o.borrower ? [17, "auto", 11, 26, 26, 28, 26, 30] : [17, 10, 24, 24, 28, 24, "auto"],
    fontSize: o.borrower ? 7.3 : 7,
    body: rows.map((x) => [
      ...lead(x),
      `${x.loan.interestRate}%`,
      money(x.loan.interest),
      money(x.penaltiesCharged),
      collectedOn(x),
      money(collected(x)),
      money(toCollect(x)),
    ]),
    foot: [[
      ...blank,
      "",
      money(sumOf(rows, (x) => x.loan.interest)),
      money(sumOf(rows, (x) => x.penaltiesCharged)),
      "",
      money(sumOf(rows, collected)),
      money(sumOf(rows, toCollect)),
    ]],
    empty: "No interest or late penalties charged as at this date.",
  });
}

// ───────────────────────── Reports ─────────────────────────

function financialStatements(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const open = openingDate(p);
  const comparative = open !== null && books.firstActivity !== null && books.firstActivity <= open;
  const cb = books.balancesAt(p.to);
  const ob = books.balancesAt(open);
  const mv = books.movements(p);
  const toHead = `As at\n${r.d(p.to)}`;
  const openHead = open ? `As at\n${r.d(open)}` : "Opening";
  const vals = (a: number, b: number) => (comparative ? [a, b] : [a]);
  const headers = comparative ? [toHead, openHead] : [toHead];
  const openLabel = open ? `Balance as at ${r.d(open)}` : "Balance at inception";
  const closeLabel = `Balance as at ${r.d(p.to)}`;

  // Statement of Financial Position
  r.statementTitle("Statement of Financial Position", `As at ${r.long(p.to)}`);
  r.statement(
    [
      { t: "section", label: "Assets" },
      { t: "item", label: "Cash and cash equivalents", note: "3", v: vals(cb.cash, ob.cash) },
      { t: "item", label: "Loans to members - net of allowance", note: "4", v: vals(cb.netLoans, ob.netLoans) },
      { t: "total", label: "Total assets", v: vals(cb.totalAssets, ob.totalAssets) },
      { t: "section", label: "Members' funds and reserves" },
      { t: "item", label: "Members' savings accounts", note: "6", v: vals(cb.savings, ob.savings) },
      { t: "item", label: "Reserve fund (restricted)", note: "7", v: vals(cb.reserve, ob.reserve) },
      { t: "item", label: cb.surplus < 0 ? "Accumulated deficit" : "Accumulated surplus", note: "8", v: vals(cb.surplus, ob.surplus) },
      { t: "sub", label: "Total members' funds and reserves", v: vals(cb.totalFunds, ob.totalFunds) },
      { t: "section", label: "Liabilities" },
      { t: "item", label: "No liabilities recorded", v: vals(0, 0) },
      { t: "total", label: "Total funds and liabilities", v: vals(cb.totalFunds, ob.totalFunds) },
    ],
    headers,
    { note: true },
  );
  r.note("The accompanying notes 1 to 9 and Schedule A form an integral part of these financial statements.");

  // Statement of Income and Expenditure
  r.newPage();
  r.statementTitle("Statement of Income and Expenditure", periodLong(r, p));
  const loanIncome = r2(mv.interestIncome + mv.penaltyIncome);
  const genSurplus = r2(loanIncome + mv.bankProfit + mv.openingProfit + mv.leavingCharges - mv.impairment - mv.accountCharges);
  const genIncome = r2(loanIncome + mv.bankProfit + mv.openingProfit + mv.leavingCharges);
  const genExpenditure = r2(mv.impairment + mv.accountCharges);
  // The reserve fund's income: donations, the registration fees new members pay on joining, the documentation fees
  // borrowers pay when a loan is issued, and the
  // leaving charges taken from the savings of members who left.
  const resIncome = r2(mv.donations + mv.registrationFees + mv.documentationFees + mv.membershipCharges);
  const resSurplus = r2(resIncome - mv.expenses);
  r.statement(
    [
      { t: "section", label: "Income" },
      { t: "item", label: "Interest on loans to members", note: "5", v: [mv.interestIncome, null, mv.interestIncome] },
      { t: "item", label: "Late payment penalties on loans", note: "5", v: [mv.penaltyIncome, null, mv.penaltyIncome] },
      { t: "item", label: "Bank profit on funds held in the account", note: "2.5", v: [mv.bankProfit, null, mv.bankProfit] },
      ...(mv.openingProfit > EPS ? [{ t: "item" as const, label: "Interest and penalties collected before the cut-over, not yet shared", note: "2.5", v: [mv.openingProfit, null, mv.openingProfit] }] : []),
      ...(mv.leavingCharges > EPS ? [{ t: "item" as const, label: "Absence charges of members who left MSO", note: "2.3", v: [mv.leavingCharges, null, mv.leavingCharges] }] : []),
      { t: "item", label: "Donations received", note: "7", v: [null, mv.donations, mv.donations] },
      ...(mv.registrationFees > EPS ? [{ t: "item" as const, label: "Registration fees from new members", note: "7", v: [null, mv.registrationFees, mv.registrationFees] }] : []),
      ...(mv.documentationFees > EPS ? [{ t: "item" as const, label: "Documentation fees on loans issued", note: "7", v: [null, mv.documentationFees, mv.documentationFees] }] : []),
      ...(mv.membershipCharges > EPS ? [{ t: "item" as const, label: "Leaving charges of members who left MSO", note: "7", v: [null, mv.membershipCharges, mv.membershipCharges] }] : []),
      { t: "sub", label: "Total income", v: [genIncome, resIncome, r2(genIncome + resIncome)] },
      { t: "section", label: "Expenditure" },
      ...(mv.accountCharges > EPS ? [{ t: "item" as const, label: "Bank charges on the account (SMS alerts, cheque books, other)", note: "2.5", v: [mv.accountCharges, null, mv.accountCharges] }] : []),
      { t: "item", label: "Expenses charged to reserve fund", note: "7", v: [null, mv.expenses, mv.expenses] },
      { t: "item", label: mv.impairment < 0 ? "Reversal of impairment on loans" : "Impairment loss on loans", note: "4", v: [mv.impairment, null, mv.impairment] },
      { t: "sub", label: "Total expenditure", v: [genExpenditure, mv.expenses, r2(genExpenditure + mv.expenses)] },
      { t: "gap" },
      { t: "total", label: "Surplus / (deficit) for the period", v: [genSurplus, resSurplus, r2(genSurplus + resSurplus)] },
    ],
    ["General fund", "Reserve fund", "Total"],
    { note: true },
  );
  r.note(
    "The year's profit shared with members and the reserve fund (bank profit less the bank's charges on the account, and the loan interest and penalties collected) is an appropriation of surplus, not an expense. It is presented in the Statement of Changes in Members' Funds and Reserves.",
  );

  // Statement of Changes in Funds
  r.gap(4);
  r.statementTitle("Statement of Changes in Members' Funds and Reserves", periodLong(r, p));
  const row = (label: string, s: number | null, res: number | null, sur: number | null, t: "item" | "total" = "item", bold = false): Line => {
    const v = [s, res, sur, r2((s ?? 0) + (res ?? 0) + (sur ?? 0))];
    return t === "item" ? { t, label, v, bold } : { t, label, v };
  };
  r.statement(
    [
      row(openLabel, ob.savings, ob.reserve, ob.surplus, "item", true),
      row("Contributions received from members", mv.contributions, null, null),
      row("Surplus / (deficit) for the period", null, resSurplus, genSurplus),
      row("Profit shared with members (dividends)", mv.profitToMembers, null, -mv.profitToMembers),
      row("Profit shared with the reserve fund", null, mv.profitToReserve, -mv.profitToReserve),
      ...(mv.leavingCharges > EPS ? [row("Absence charges taken from members who left", -mv.leavingCharges, null, null)] : []),
      ...(mv.membershipCharges > EPS ? [row("Leaving charges taken from members who left", -mv.membershipCharges, null, null)] : []),
      ...(mv.loanOffsets > EPS ? [row("Loans of members who left, set off against their savings", -mv.loanOffsets, null, null)] : []),
      ...(Math.abs(mv.paidOut) > EPS ? [row("Savings paid out to members who left", -mv.paidOut, null, null)] : []),
      row(closeLabel, cb.savings, cb.reserve, cb.surplus, "total"),
    ],
    ["Members'\nsavings", "Reserve\nfund", "Accumulated\nsurplus", "Total"],
  );

  // Statement of Cash Flows
  r.newPage();
  r.statementTitle("Statement of Cash Flows", periodLong(r, p));
  const opNet = r2(mv.repayments + mv.bankProfit + mv.openingProfit + mv.donations + mv.registrationFees + mv.documentationFees - mv.expenses - mv.disbursements - mv.bankCharges - mv.accountCharges);
  const finNet = r2(mv.contributions - mv.paidOut);
  const netChange = r2(opNet + finNet);
  r.statement(
    [
      { t: "section", label: "Cash flows from operating activities" },
      { t: "item", label: "Loans disbursed to members", v: [-mv.disbursements] },
      ...(mv.bankCharges > EPS ? [{ t: "item" as const, label: "Bank charges on loan withdrawals (repaid by the borrowers)", v: [-mv.bankCharges] }] : []),
      { t: "item", label: "Loan repayments received", v: [mv.repayments] },
      { t: "item", label: "Bank profit received", v: [mv.bankProfit] },
      ...(mv.accountCharges > EPS ? [{ t: "item" as const, label: "Bank charges on the account (SMS alerts, cheque books, other)", v: [-mv.accountCharges] }] : []),
      ...(mv.openingProfit > EPS ? [{ t: "item" as const, label: "Interest and penalties collected before the cut-over", v: [mv.openingProfit] }] : []),
      { t: "item", label: "Donations received for reserve fund", v: [mv.donations] },
      ...(mv.registrationFees > EPS ? [{ t: "item" as const, label: "Registration fees from new members (reserve fund)", v: [mv.registrationFees] }] : []),
      ...(mv.documentationFees > EPS ? [{ t: "item" as const, label: "Documentation fees on loans issued (reserve fund)", v: [mv.documentationFees] }] : []),
      { t: "item", label: "Reserve fund expenses paid", v: [-mv.expenses] },
      { t: "sub", label: "Net cash from / (used in) operating activities", v: [opNet] },
      { t: "section", label: "Cash flows from financing activities" },
      { t: "item", label: "Contributions received from members", v: [mv.contributions] },
      ...(Math.abs(mv.paidOut) > EPS ? [{ t: "item" as const, label: "Savings paid out to members who left (with the bank's charges)", v: [-mv.paidOut] }] : []),
      { t: "sub", label: "Net cash from financing activities", v: [finNet] },
      { t: "gap" },
      { t: "sub", label: "Net increase / (decrease) in cash and cash equivalents", v: [netChange] },
      { t: "item", label: "Cash and cash equivalents at beginning of period", v: [ob.cash] },
      { t: "total", label: "Cash and cash equivalents at end of period", v: [r2(ob.cash + netChange)] },
    ],
    [rangeText(r.d, p)],
    { valueWidth: 44 },
  );
  r.note(
    "Prepared using the direct method. Lending to members is the scheme's principal activity and is therefore classified as operating; member contributions, and savings paid out to members who leave, are classified as financing. A loan set off against a leaving member's savings moves no cash and does not appear here. Loan interest and late penalties are added to the balance a member owes and are received as part of the loan repayments; repayments are not split between the amount lent, interest and penalties.",
  );

  // Notes
  r.newPage();
  r.statementTitle("Notes to the Financial Statements", periodLong(r, p));
  r.subheading("1. Reporting entity and basis of preparation");
  r.paragraph(
    `${r.ctx.orgName} ("MSO") operates a savings and loan scheme for its members. These financial statements are prepared from the transaction records maintained in MSO on a modified cash basis: receipts and payments are recognised when they occur, except that the flat interest on each loan is recognised in full when the loan is issued and late penalties when they are charged, and loans to members are carried at the balance still owed, net of an allowance for impairment. Fund accounting is applied, so members' savings, the restricted reserve fund and the general accumulated surplus are reported separately. Amounts are in ${cur === "PKR" ? "Pakistani Rupees (PKR)" : cur} under the historical cost convention.`,
  );
  r.subheading("2. Significant accounting policies");
  const fineText = amt(cur, r.ctx.absenceFine);
  // The last year kept in the paper registers is charged its absences under the rule then.
  const reg = r.ctx.registersAbsenceFine;
  const registersFine = reg && Math.abs(reg.fine - r.ctx.absenceFine) > EPS
    ? ` (for ${reg.year}, the last year kept in the paper registers, ${amt(cur, reg.fine)} for each absence entered from them, the rule then)`
    : "";
  const policies: Array<[string, string]> = [
    ["2.1 Interest and late penalties on loans", "Each loan is issued at the interest rate and for the duration (in months) agreed for it, and may be repaid in any amounts, at any time, until its due date at the end of that duration; there is no instalment plan. Loans brought forward from the paper registers run for one year. Interest is a flat charge calculated once, on the amount lent, when the loan is issued, whatever the duration; it is recognised as income on the issue date. The amount lent plus that interest is the loan's total payable. A late payment penalty, fixed per month when the loan is issued, is added to the balance owed for each full month after the due date that the loan has not been paid in full, penalties already added included, and is recognised as income when charged. For a loan brought forward from the paper registers that was already past its due date at the cut-over, the full months are counted from the cut-over instead, the first month after it being the first charged; penalties before the cut-over are the registers' figure. No penalty is added after the date the committee marks a loan as defaulted. Repayments reduce the balance owed and are not split between the amount lent, interest and penalties; no interest is calculated on individual instalments. A loan's interest and penalties are collected when the loan is repaid in full; until then they are part of the balance owed, not an amount owed in addition to it. Interest and penalties charged, collected and still to collect are analysed in note 5."],
    ["2.2 Loans to members and impairment", "Loans are stated at the balance still owed (the amount lent plus interest and penalties charged, less repayments) less an allowance for impairment. Loans marked defaulted by the committee are provided for in full from the date they were marked, including the interest and penalties already recognised. Loans are aged by the number of days since their due date; nothing is in arrears before then, as there is no instalment plan."],
    ["2.3 Members' savings", `Members' savings comprise contributions received and profit shares credited to each member's account, less the absence charges taken from them. Individual balances are set out in Schedule A. A member who leaves MSO is settled: the absence charges for the meetings of the year so far that they were absent at (${fineText} each) are taken from their savings and recognised as income, as part of that year's profit; a leaving charge, one fixed amount that is the same for every member, is taken from their savings and credited to the reserve fund; everything they owe on their loans is set off against their savings; and the rest is paid out to them by cheque, the bank's charge on the cheque coming out of their money. When their loans are more than their savings, the committee decides whether they pay the rest, it stays owing, or the loan is marked defaulted.`],
    ["2.4 Reserve fund", "The reserve fund is a restricted fund. It is credited with donations, with the registration fee each new member pays in full on joining (not part of their savings, and not paid back when they leave), with the documentation fee a borrower pays when a loan is issued (not part of the loan's balance), with the leaving charge taken from the savings of each member who leaves (policy 2.3), and with its share of each year's profit, and charged with expenses approved against it."],
    ["2.5 Annual profit and its distribution", `The profit for each year from January to December is shared out at the Annual General Meeting held in July of the following year. It is the bank's profit on the funds held in the account (recognised as income on the day the bank credits it, and recorded with the meeting at which it is reported), the interest and late penalties collected on loans repaid in full during the year, and the absence charges: ${fineText} for each meeting of the year a member was marked absent at${registersFine}, less the bank's own charges on the account for the year (the SMS alert charge, taken once a year, and the charge for each cheque book ordered, and any other charge), which are an expense on the day the bank takes them. A fixed share of the total is credited to the reserve fund and the rest is shared among members in proportion to their savings on 31 December, each member's dividend being credited to their savings in full; should a year's bank charges be more than the rest of its profit, the reserve fund bears the difference and there are no dividends. Each member's absence charges for the year are taken from their savings at the same Annual General Meeting. The absence charges taken from members who left during the year are part of its profit. A member who left before 31 December has no share in that year's profit; one who left on 31 December completed the year and shares in it, on their savings that day before they were paid out; and a member who leaves before the Annual General Meeting still shares in the previous year's profit. The interest and penalties shared out were recognised as income when charged (policy 2.1), so their distribution is an appropriation of the accumulated surplus.`],
    ["2.6 Cash and cash equivalents", "Cash and cash equivalents represent the net of all recorded receipts and payments. The records do not separate cash in hand from bank balances, so this balance should be agreed to a physical cash count and bank statements at each reporting date."],
  ];
  for (const [h, body] of policies) {
    r.paragraph(h, { style: "bold", size: 8, after: 0.6 });
    r.paragraph(body, { indent: 4, after: 2.2 });
  }

  const allTo = { from: null, to: p.to };
  const allOpen = open ? { from: null, to: open } : null;
  r.subheading("3. Cash and cash equivalents");
  const rcTo = books.movements(allTo);
  const rcOpen = allOpen ? books.movements(allOpen) : null;
  r.statement(
    [
      { t: "item", label: "Total receipts recorded since inception", v: vals(rcTo.cashIn, rcOpen?.cashIn ?? 0) },
      { t: "item", label: "Less: total payments recorded since inception", v: vals(-rcTo.cashOut, -(rcOpen?.cashOut ?? 0)) },
      { t: "total", label: "Cash and cash equivalents", v: vals(cb.cash, ob.cash) },
    ],
    headers,
  );

  r.subheading("4. Loans to members");
  const pfTo = portfolio(books, p.to);
  const pfOpen = open ? portfolio(books, open) : null;
  r.statement(
    [
      { t: "sub", label: "Balance owed on loans (amount lent plus interest, bank charges and penalties, less repayments)", v: vals(cb.loansReceivable, ob.loansReceivable) },
      { t: "item", label: "Less: allowance for impairment on defaulted loans", v: vals(-cb.allowance, -ob.allowance) },
      { t: "total", label: "Loans to members - net", v: vals(cb.netLoans, ob.netLoans) },
    ],
    headers,
  );
  r.ensure(62);
  r.paragraph(`Ageing of the loan portfolio as at ${r.d(p.to)}:`, { size: 7.8, color: C.muted, after: 1.2 });
  agingTable(r, pfTo);

  r.subheading("5. Interest and late penalties on loans");
  const owedAt = (pf: ReturnType<typeof portfolio> | null, pick: (x: LoanPosition) => number) => (pf ? sumOf(pf.open, pick) : 0);
  const intOpen = owedAt(pfOpen, (x) => x.interestOutstanding);
  const penOpen = owedAt(pfOpen, (x) => x.penaltyOutstanding);
  const intClose = owedAt(pfTo, (x) => x.interestOutstanding);
  const penClose = owedAt(pfTo, (x) => x.penaltyOutstanding);
  const both = (a: number, b: number) => [a, b, r2(a + b)];
  r.statement(
    [
      { t: "item", label: open ? `Still to collect as at ${r.d(open)}` : "Still to collect at inception", v: both(intOpen, penOpen) },
      { t: "item", label: "Charged in the period (income)", v: both(mv.interestIncome, mv.penaltyIncome) },
      { t: "item", label: "Collected on loans repaid in full in the period", v: both(-mv.interestReceived, -mv.penaltiesReceived) },
      { t: "total", label: `Still to collect as at ${r.d(p.to)} (included in note 4)`, v: both(intClose, penClose) },
    ],
    ["Interest", "Late penalties", "Total"],
  );
  r.note(
    "Interest is charged when a loan is issued and late penalties as each month passes after the due date; both are added to the balance owed and recognised as income when charged. Because repayments are not split between the amount lent, interest and penalties, a loan's interest and penalties are calculated when the loan is repaid in full. Until then they are still to collect: they form part of the balance owed in note 4 and are not an amount owed in addition to it. Each loan's interest and penalties are listed in the Loan Portfolio report.",
  );

  r.subheading("6. Members' savings accounts");
  r.statement(
    [
      { t: "item", label: openLabel, v: [ob.savings] },
      { t: "item", label: "Contributions received", v: [mv.contributions] },
      { t: "item", label: "Profit shares (dividends) credited", v: [mv.profitToMembers] },
      ...(mv.leavingCharges > EPS ? [{ t: "item" as const, label: "Absence charges of members who left", v: [-mv.leavingCharges] }] : []),
      ...(mv.membershipCharges > EPS ? [{ t: "item" as const, label: "Leaving charges of members who left (to the reserve fund)", v: [-mv.membershipCharges] }] : []),
      ...(mv.loanOffsets > EPS ? [{ t: "item" as const, label: "Loans set off against the savings of members who left", v: [-mv.loanOffsets] }] : []),
      ...(Math.abs(mv.paidOut) > EPS ? [{ t: "item" as const, label: "Paid out to members who left", v: [-mv.paidOut] }] : []),
      { t: "total", label: `${closeLabel} (Schedule A)`, v: [cb.savings] },
    ],
    [cur],
  );

  r.subheading("7. Reserve fund (restricted)");
  r.statement(
    [
      { t: "item", label: openLabel, v: [ob.reserve] },
      { t: "item", label: "Donations received", v: [mv.donations] },
      ...(mv.registrationFees > EPS ? [{ t: "item" as const, label: "Registration fees from new members", v: [mv.registrationFees] }] : []),
      ...(mv.documentationFees > EPS ? [{ t: "item" as const, label: "Documentation fees on loans issued", v: [mv.documentationFees] }] : []),
      ...(mv.membershipCharges > EPS ? [{ t: "item" as const, label: "Leaving charges from members who left", v: [mv.membershipCharges] }] : []),
      { t: "item", label: "Share of the year's profit", v: [mv.profitToReserve] },
      { t: "item", label: "Expenses charged to the fund", v: [-mv.expenses] },
      { t: "total", label: closeLabel, v: [cb.reserve] },
    ],
    [cur],
  );

  r.subheading("8. Accumulated surplus / (deficit)");
  r.statement(
    [
      { t: "item", label: openLabel, v: [ob.surplus] },
      { t: "item", label: "Interest charged on loans issued", v: [mv.interestIncome] },
      { t: "item", label: "Late payment penalties charged", v: [mv.penaltyIncome] },
      { t: "item", label: "Impairment (loss) / reversal on loans", v: [-mv.impairment] },
      { t: "item", label: "Bank profit received", v: [mv.bankProfit] },
      ...(mv.accountCharges > EPS ? [{ t: "item" as const, label: "Bank charges on the account (SMS alerts, cheque books, other)", v: [-mv.accountCharges] }] : []),
      ...(mv.openingProfit > EPS ? [{ t: "item" as const, label: "Interest and penalties collected before the cut-over", v: [mv.openingProfit] }] : []),
      ...(mv.leavingCharges > EPS ? [{ t: "item" as const, label: "Absence charges of members who left", v: [mv.leavingCharges] }] : []),
      { t: "item", label: "Profit shared with members (dividends)", v: [-mv.profitToMembers] },
      { t: "item", label: "Profit shared with the reserve fund", v: [-mv.profitToReserve] },
      { t: "total", label: closeLabel, v: [cb.surplus] },
    ],
    [cur],
  );
  if (cb.surplus < -EPS) {
    const life = books.movements(allTo);
    r.note(
      `The accumulated deficit arises because the impairment allowance on defaulted loans (${amt(cur, cb.allowance)}) exceeds the income retained to date (${amt(cur, r2(life.interestIncome + life.penaltyIncome + life.bankProfit + life.openingProfit + life.leavingCharges - life.accountCharges - life.profitToMembers - life.profitToReserve))}), being interest and late penalties charged on loans plus any bank profit (less the bank's charges on the account) not distributed.`,
    );
  }

  r.subheading("9. Record control checks");
  const checks = books.controls(p.to);
  r.table({
    head: ["Control", `Expected (${cur})`, `Recorded (${cur})`, `Difference (${cur})`, "Result"],
    align: ["l", "r", "r", "r", "c"],
    widths: ["auto", 26, 26, 24, 21],
    body: checks.map((c) => [
      c.note && !c.ok ? `${c.label}\n${c.note}` : c.label,
      money(c.expected),
      money(c.actual),
      money(c.difference),
      { content: c.ok ? "Agreed" : "Investigate", styles: { fontStyle: "bold", textColor: c.ok ? C.good : C.bad } },
    ]),
    doubleRule: false,
  });

  // Schedule A
  r.newPage();
  r.heading(`Schedule A - Members' savings accounts as at ${r.d(p.to)}`);
  const listed = books.members.filter((m) => m.joinDate <= p.to || Math.abs(books.memberSavingsAt(m.dbId, p.to)) > EPS);
  const schedRows = listed.map((m) => {
    const opening = books.memberSavingsAt(m.dbId, open);
    const es = entriesInPeriod(books, p).filter((e) => e.memberId === m.dbId);
    const contrib = sumOf(es.filter((e) => e.kind === "contribution"), (e) => e.amount);
    const profit = sumOf(es.filter((e) => e.kind === "profit_member"), (e) => e.amount);
    // On leaving MSO: absence charges, the leaving charge, loans set off and the payout (a negative figure).
    const left = sumOf(es.filter((e) => e.kind === "leaving_charge" || e.kind === "membership_charge" || e.kind === "loan_offset" || e.kind === "payout"), savingsEffect);
    const closing = r2(opening + contrib + profit + left);
    const name = m.leftOn && m.leftOn <= p.to ? `${m.name} (left ${r.d(m.leftOn)})` : m.name;
    return { m, name, opening, contrib, profit, left, closing };
  });
  const anyLeft = schedRows.some((x) => Math.abs(x.left) > EPS);
  const share = (x: { closing: number }) => pct(cb.savings > 0 ? x.closing / cb.savings : null, 1);
  r.table({
    head: ["Member", "Opening", "Contributions", "Profit share", ...(anyLeft ? ["Settled on\nleaving"] : []), "Closing", "Share"],
    align: ["l", "r", "r", "r", ...(anyLeft ? ["r" as const] : []), "r", "r"],
    widths: anyLeft ? ["auto", 24, 26, 24, 25, 25, 14] : ["auto", 26, 28, 26, 27, 15],
    body: schedRows.map((x) => [x.name, money(x.opening), money(x.contrib), money(x.profit), ...(anyLeft ? [money(x.left)] : []), money(x.closing), share(x)]),
    foot: [["Total members' savings", money(sumOf(schedRows, (x) => x.opening)), money(sumOf(schedRows, (x) => x.contrib)), money(sumOf(schedRows, (x) => x.profit)), ...(anyLeft ? [money(sumOf(schedRows, (x) => x.left))] : []), money(sumOf(schedRows, (x) => x.closing)), cb.savings > 0 ? "100.0%" : "-"]],
    empty: "No members recorded.",
  });
  if (anyLeft) r.note("Settled on leaving: the absence charges, leaving charge, loans set off and savings paid out (with the bank's charge on the cheque) of members who left MSO, and any balance paid to them or received from them after.");

  r.heading("Approval of the financial statements", 60);
  r.signatures(
    ["Prepared by - Treasurer", "Reviewed by - Accounts Committee", "Approved by - President"],
    `These financial statements were approved by the Executive Committee of ${r.ctx.orgName} on ____________________ and signed on its behalf by:`,
  );
}

function trialBalance(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const open = openingDate(p);
  const cb = books.balancesAt(p.to);
  const ob = books.balancesAt(open);
  const mv = books.movements(p);
  type Acc = { code: string; name: string; side: "Dr" | "Cr"; v: number };
  const accounts: Acc[] = [
    { code: "1000", name: "Cash and cash equivalents", side: "Dr", v: cb.cash },
    { code: "1100", name: "Loans to members - balance owed (incl. interest and penalties)", side: "Dr", v: cb.loansReceivable },
    { code: "1190", name: "Allowance for loan impairment", side: "Cr", v: cb.allowance },
    { code: "2000", name: "Members' savings accounts (closing)", side: "Cr", v: cb.savings },
    { code: "3000", name: open ? `Reserve fund - balance b/f at ${r.d(open)}` : "Reserve fund - balance b/f", side: "Cr", v: ob.reserve },
    { code: "3010", name: "Reserve fund - share of the year's profit", side: "Cr", v: mv.profitToReserve },
    { code: "3100", name: open ? `Accumulated surplus - balance b/f at ${r.d(open)}` : "Accumulated surplus - balance b/f", side: "Cr", v: ob.surplus },
    { code: "4000", name: "Interest income on loans (charged at issue)", side: "Cr", v: mv.interestIncome },
    { code: "4010", name: "Late payment penalties on loans (charged monthly after due date)", side: "Cr", v: mv.penaltyIncome },
    { code: "4100", name: "Donations received (reserve fund)", side: "Cr", v: mv.donations },
    ...(mv.registrationFees > EPS ? [{ code: "4110", name: "Registration fees from new members (reserve fund)", side: "Cr" as const, v: mv.registrationFees }] : []),
    ...(mv.documentationFees > EPS ? [{ code: "4115", name: "Documentation fees on loans issued (reserve fund)", side: "Cr" as const, v: mv.documentationFees }] : []),
    ...(mv.membershipCharges > EPS ? [{ code: "4120", name: "Leaving charges from members who left (reserve fund)", side: "Cr" as const, v: mv.membershipCharges }] : []),
    { code: "4200", name: "Bank profit received", side: "Cr", v: mv.bankProfit },
    ...(mv.openingProfit > EPS ? [{ code: "4300", name: "Interest and penalties collected before the cut-over", side: "Cr" as const, v: mv.openingProfit }] : []),
    ...(mv.leavingCharges > EPS ? [{ code: "4400", name: "Absence charges of members who left MSO", side: "Cr" as const, v: mv.leavingCharges }] : []),
    { code: "5000", name: "Reserve fund expenses", side: "Dr", v: mv.expenses },
    { code: "5100", name: "Impairment loss on loans", side: "Dr", v: mv.impairment },
    ...(mv.accountCharges > EPS ? [{ code: "5200", name: "Bank charges on the account (SMS alerts, cheque books, other)", side: "Dr" as const, v: mv.accountCharges }] : []),
    { code: "6000", name: "Profit shared with members (dividends)", side: "Dr", v: mv.profitToMembers },
    { code: "6010", name: "Profit shared with the reserve fund", side: "Dr", v: mv.profitToReserve },
  ];
  const rows = accounts.map((a) => {
    // A negative balance sits on the opposite side (e.g. an accumulated deficit is a debit).
    const dr = (a.side === "Dr" && a.v >= 0) || (a.side === "Cr" && a.v < 0) ? Math.abs(a.v) : 0;
    const cr = (a.side === "Cr" && a.v >= 0) || (a.side === "Dr" && a.v < 0) ? Math.abs(a.v) : 0;
    return { ...a, dr: r2(dr), cr: r2(cr) };
  });
  const totDr = sumOf(rows, (x) => x.dr);
  const totCr = sumOf(rows, (x) => x.cr);
  r.infoGrid([
    ["Balances as at", r.d(p.to)],
    ["Income & expense period", rangeText(r.d, p)],
    ["Result", Math.abs(totDr - totCr) < 0.01 ? "Debits equal credits" : `Out of balance by ${money(totDr - totCr)}`],
  ]);
  r.table({
    head: ["Code", "Account", `Debit (${cur})`, `Credit (${cur})`],
    align: ["l", "l", "r", "r"],
    widths: [16, "auto", 36, 36],
    fontSize: 8.2,
    body: rows.map((x) => [x.code, x.name, money(x.dr), money(x.cr)]),
    foot: [["", "Totals", money(totDr), money(totCr)]],
  });
  r.ensure(50);
  r.note(
    "Balance-sheet accounts (1000-2000) show closing balances; reserve fund and accumulated surplus are shown at their opening balances with the period's movements listed separately (3010, 4000-6010), so the trial balance agrees before closing entries.",
  );
  r.signatures(["Prepared by - Treasurer", "Checked by"]);
}

function cashBook(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const open = openingDate(p);
  const opening = books.balancesAt(open).cash;
  const es = entriesInPeriod(books, p).filter((e) => e.cashIn > 0 || e.cashOut > 0);
  let bal = opening;
  const body: RowInput[] = [bfRow(7, open ? "Balance brought forward" : "Opening balance (inception)", r.d(p.from ?? es[0]?.date ?? p.to), opening, 6)];
  // Members' contributions are collected at the meeting and banked together, so each meeting's
  // collection is one line, with its run of receipt vouchers (each member's amount is in the
  // Contribution Register). Contributions sort together within a day (KIND_ORDER), so a meeting's
  // vouchers are consecutive. (The savings brought forward at the cut-over are dated the cut-over
  // day, before every report period: they are in the balance brought forward.)
  const groupOf = (e: LedgerEntry) => (e.kind === "contribution" ? `${e.date}|${e.meetingId ?? ""}` : null);
  for (let i = 0; i < es.length; ) {
    const key = groupOf(es[i]);
    let j = i + 1;
    if (key !== null) while (j < es.length && groupOf(es[j]) === key) j++;
    if (j - i > 1) {
      const run = es.slice(i, j);
      const into = sumOf(run, (e) => e.cashIn);
      bal = r2(bal + into);
      const vouchers = `${run[0].voucher} to ${run[run.length - 1].voucher}`;
      body.push([r.d(run[0].date), vouchers, "Members' contributions - see Contribution Register", `${run.length} members`, money(into), money(0), money(bal)]);
    } else {
      const e = es[i];
      bal = r2(bal + e.cashIn - e.cashOut);
      const particulars = e.kind === "donation" || e.kind === "expense" ? (e.detail ? `${KIND_LABELS[e.kind]} - ${e.detail}` : KIND_LABELS[e.kind]) : e.particulars;
      body.push([r.d(e.date), e.voucher, particulars, e.memberName || "-", money(e.cashIn), money(e.cashOut), money(bal)]);
    }
    i = j;
  }
  const rec = sumOf(es, (e) => e.cashIn);
  const pay = sumOf(es, (e) => e.cashOut);
  r.kpis([
    { label: "Opening balance", value: amt(cur, opening) },
    { label: "Receipts", value: amt(cur, rec), sub: `${es.filter((e) => e.cashIn > 0).length} receipt vouchers`, tone: "good" },
    { label: "Payments", value: amt(cur, pay), sub: `${es.filter((e) => e.cashOut > 0).length} payment vouchers`, tone: "bad" },
    { label: "Closing balance", value: amt(cur, bal) },
  ]);
  r.table({
    head: ["Date", "Voucher", "Particulars", "Member", `Receipts (${cur})`, `Payments (${cur})`, `Balance (${cur})`],
    align: ["l", "l", "l", "l", "r", "r", "r"],
    widths: [20, 22, "auto", 55, 30, 30, 32],
    body,
    foot: [["", "", "Totals / balance carried forward", "", money(rec), money(pay), money(bal)]],
  });

  r.heading("Summary by transaction type");
  const by = (k: LedgerEntry["kind"], pick: (e: LedgerEntry) => number = (e) => e.amount) => sumOf(es.filter((e) => e.kind === k), pick);
  r.table({
    head: ["Transaction type", "Vouchers", `Receipts (${cur})`, `Payments (${cur})`],
    align: ["l", "r", "r", "r"],
    widths: ["auto", 22, 36, 36],
    body: [
      [KIND_LABELS.contribution, String(es.filter((e) => e.kind === "contribution").length), money(by("contribution")), "-"],
      [KIND_LABELS.repayment, String(es.filter((e) => e.kind === "repayment").length), money(by("repayment")), "-"],
      [KIND_LABELS.donation, String(es.filter((e) => e.kind === "donation").length), money(by("donation")), "-"],
      ...(es.some((e) => e.kind === "registration_fee") ? [[KIND_LABELS.registration_fee, String(es.filter((e) => e.kind === "registration_fee").length), money(by("registration_fee")), "-"]] : []),
      ...(es.some((e) => e.kind === "documentation_fee") ? [[KIND_LABELS.documentation_fee, String(es.filter((e) => e.kind === "documentation_fee").length), money(by("documentation_fee")), "-"]] : []),
      [KIND_LABELS.bank_profit, String(es.filter((e) => e.kind === "bank_profit").length), money(by("bank_profit")), "-"],
      ...(es.some((e) => e.kind === "opening_profit") ? [[KIND_LABELS.opening_profit, String(es.filter((e) => e.kind === "opening_profit").length), money(by("opening_profit")), "-"]] : []),
      [KIND_LABELS.disbursement, String(es.filter((e) => e.kind === "disbursement").length), "-", money(by("disbursement"))],
      ...(es.some((e) => e.kind === "bank_charge") ? [[KIND_LABELS.bank_charge, String(es.filter((e) => e.kind === "bank_charge").length), "-", money(by("bank_charge"))]] : []),
      ...(es.some((e) => e.kind === "account_charge") ? [[KIND_LABELS.account_charge, String(es.filter((e) => e.kind === "account_charge").length), "-", money(by("account_charge"))]] : []),
      [KIND_LABELS.expense, String(es.filter((e) => e.kind === "expense").length), "-", money(by("expense"))],
      ...(es.some((e) => e.kind === "payout")
        ? [[KIND_LABELS.payout, String(es.filter((e) => e.kind === "payout").length), money(by("payout", (e) => e.cashIn)) === "0.00" ? "-" : money(by("payout", (e) => e.cashIn)), money(by("payout", (e) => e.cashOut))]]
        : []),
    ],
    foot: [["Total", String(es.length), money(rec), money(pay)]],
  });
  r.ensure(50);
  r.note(
    "Voucher series: RV = receipt voucher, PV = payment voucher. Members' contributions are shown as one line for each meeting, the total banked, with its run of receipt vouchers; each member's amount is in the Contribution Register. Bank profit is shown as received on the day the bank credited it; sharing the year's profit with members and the reserve fund is a journal entry (JV) and does not appear here. A bank charge on a loan withdrawal is a payment, owed back by the borrower with the loan. The bank's own charges on the account (the yearly SMS alert charge, a cheque book, any other) are payments on the day the bank took them, and come off that year's profit. Savings paid out to a member who left MSO are a payment, with the bank's charge on the cheque as a second payment from their savings; the charges taken from those savings (absences and the leaving charge) and a loan set off against them move no cash and do not appear here. Reconcile the closing balance with cash in hand and bank statements before approval.",
  );
  r.signatures(["Prepared by - Treasurer", "Verified by"]);
}

/**
 * The member statement's savings year by year, from their first entry to the statement date
 * whatever the period: the whole history on the first page, the entries of the period after it.
 * Each year's opening is its closing less its movements, so the year of the balance brought
 * forward from the paper registers opens with it. Left out when the history is a single year.
 */
function memberYearByYear(r: Report, books: Books, memberId: string, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const es = books.entries.filter((e) => e.memberId === memberId && SAVINGS_KINDS.has(e.kind) && e.date <= p.to);
  if (!es.length) return;
  const isBf = (e: LedgerEntry) => e.kind === "contribution" && e.particulars.startsWith("Savings brought forward");
  const first = Number(es[0].date.slice(0, 4));
  const last = Number(p.to.slice(0, 4));
  if (last <= first) return;
  type Year = { year: number; opening: number; contributions: number; dividends: number; charges: number; settled: number; closing: number };
  const rows: Year[] = [];
  for (let y = first; y <= last; y++) {
    const inYear = es.filter((e) => Number(e.date.slice(0, 4)) === y && !isBf(e));
    const contributions = sumOf(inYear.filter((e) => e.kind === "contribution"), (e) => e.amount);
    const dividends = sumOf(inYear.filter((e) => e.kind === "profit_member" && e.amount > 0), (e) => e.amount);
    // At the AGM, and for the year so far on leaving MSO.
    const charges = sumOf(inYear.filter((e) => (e.kind === "profit_member" && e.amount < 0) || e.kind === "leaving_charge"), (e) => Math.abs(e.amount));
    // On leaving MSO: the leaving charge, loans set off against the savings, and the cheque (with its bank charge).
    const settled = sumOf(inYear.filter((e) => e.kind === "membership_charge" || e.kind === "loan_offset" || e.kind === "payout"), (e) => -savingsEffect(e));
    const closing = books.memberSavingsAt(memberId, y === last ? p.to : `${y}-12-31`);
    rows.push({ year: y, opening: r2(closing - contributions - dividends + charges + settled), contributions, dividends, charges, settled, closing });
  }
  const anySettled = rows.some((x) => Math.abs(x.settled) > EPS);
  const bf = es.find(isBf);
  r.heading("Savings year by year");
  r.table({
    head: ["Year", `Opening (${cur})`, "Contributions", "Dividends", "Absence charges", ...(anySettled ? ["Settled on leaving"] : []), `Closing (${cur})`],
    align: ["l", "r", "r", "r", "r", ...(anySettled ? ["r" as const] : []), "r"],
    widths: anySettled ? [18, "auto", 25, 23, 25, 27, 29] : [18, "auto", 30, 28, 30, 32],
    body: rows.map((x) => [
      x.year === last && p.to < `${last}-12-31` ? `${x.year} to ${r.d(p.to)}` : String(x.year),
      money(x.opening),
      money(x.contributions),
      money(x.dividends),
      x.charges > EPS ? money(-x.charges) : "-",
      ...(anySettled ? [Math.abs(x.settled) > EPS ? money(-x.settled) : "-"] : []),
      money(x.closing),
    ]),
    // The whole account to the statement date: the first year's opening, every year's movements, the closing balance.
    foot: [[
      "All years",
      money(rows[0].opening),
      money(sumOf(rows, (x) => x.contributions)),
      money(sumOf(rows, (x) => x.dividends)),
      money(-sumOf(rows, (x) => x.charges)),
      ...(anySettled ? [money(-sumOf(rows, (x) => x.settled))] : []),
      money(rows[rows.length - 1].closing),
    ]],
  });
  r.note(
    `One line for each year${bf ? `, starting with the balance brought forward from the paper registers on ${r.d(bf.date)}` : ""}; dividends are credited at the July AGM for the year before, and the absence charges are taken from savings with them. The savings account below lists every entry in the statement period.`,
  );
}

/**
 * The member statement's attendance line, after "Meeting attendance in the period: ". Only
 * meetings where attendance was taken count; meetings on leave (excused) or out of station are
 * never absences and are left out of the rate, and when every meeting was one, there is no rate.
 */
function attendanceSentence(a: { eligible: number; present: number; absent: number; leave: number; out: number; rate: number | null }): string {
  const counted = a.eligible - a.leave - a.out;
  if (counted <= 0) {
    if (a.out === 0) {
      return a.leave === 1
        ? "on leave at the 1 meeting where attendance was taken, which is excused, so there is no attendance rate."
        : `on leave at all ${a.leave} meetings where attendance was taken, which are excused, so there is no attendance rate.`;
    }
    if (a.leave === 0) {
      return a.out === 1
        ? "out of station at the 1 meeting where attendance was taken, which is not counted as an absence, so there is no attendance rate."
        : `out of station at all ${a.out} meetings where attendance was taken, which are not counted as absences, so there is no attendance rate.`;
    }
    return `on leave at ${a.leave} and out of station at ${a.out} of the ${a.eligible} meetings where attendance was taken, none of which is counted as an absence, so there is no attendance rate.`;
  }
  const rate = `(${pct(a.rate, 0)})`;
  let s: string;
  if (a.present === counted) {
    s = counted === 1 ? `present at the 1 meeting where attendance was taken ${rate}` : `present at all ${counted} meetings where attendance was taken ${rate}`;
  } else if (a.present === 0) {
    s = counted === 1 ? `absent from the 1 meeting where attendance was taken ${rate}` : `present at none of the ${counted} meetings where attendance was taken ${rate}, absent from all ${counted}`;
  } else {
    s = `present at ${a.present} of ${counted} meetings where attendance was taken ${rate}, absent from ${a.absent}`;
  }
  if (a.leave > 0) s += `; on leave at ${a.leave} more, which ${a.leave === 1 ? "is" : "are"} excused and not counted`;
  if (a.out > 0) s += `; out of station at ${a.out} more, which ${a.out === 1 ? "is" : "are"} not counted as ${a.out === 1 ? "an absence" : "absences"}`;
  return `${s}.`;
}

function memberStatement(r: Report, books: Books, p: ReportPeriod, memberId: string) {
  const cur = r.ctx.currency;
  const m = books.memberById.get(memberId);
  if (!m) throw new Error("Member not found");
  const open = openingDate(p);
  const es = entriesInPeriod(books, p).filter((e) => e.memberId === m.dbId);
  const openingSavings = books.memberSavingsAt(m.dbId, open);
  const closingSavings = books.memberSavingsAt(m.dbId, p.to);
  const openingOwed = books.memberLoanOwedAt(m.dbId, open);
  const closingOwed = books.memberLoanOwedAt(m.dbId, p.to);
  const totalSavings = books.balancesAt(p.to).savings;
  // Paid on joining, into the reserve fund: not part of their savings.
  const fee = books.entries.find((e) => e.kind === "registration_fee" && e.memberId === m.dbId && e.date <= p.to);
  // Everything in the member's details (user, 2026-12-14): the statement is how a member sees their
  // whole account, as members don't sign in to the app.
  const src = m.source;
  const leftBy = m.leftOn && m.leftOn <= p.to ? m.leftOn : null;
  const age = src.birthDate ? differenceInYears(parseDay(p.to), parseDay(src.birthDate)) : null;

  r.infoGrid(
    [
      ["Member name", m.name],
      ["Father's name", m.fatherName],
      ["Status", leftBy ? `Left MSO on ${r.d(leftBy)}` : "Active member"],
      ["Date of birth", src.birthDate ? `${r.d(src.birthDate)} (age ${age})` : "Not recorded"],
      ["CNIC number", src.cnic || "Not recorded"],
      ["Phone", m.phone || "Not recorded"],
      ["Member since", r.d(m.joinDate)],
      ["Time in MSO", `${timeBetween(m.joinDate, leftBy ?? p.to)}${leftBy ? " (until leaving)" : ""}`],
      ["Registration fee", fee ? `${amt(cur, fee.amount)} on ${r.d(fee.date)}` : "None"],
      ["Address", m.address || "Not recorded", "wide"],
      ["Statement period", rangeText(r.d, p)],
      ["Statement date", r.d(p.to)],
    ],
    3,
    src.profilePicture,
  );
  r.kpis([
    { label: "Savings balance", value: amt(cur, closingSavings), sub: `as at ${r.d(p.to)}` },
    { label: "Loan balance owed", value: amt(cur, closingOwed), sub: "total payable and penalties still due", tone: closingOwed > EPS ? "bad" : undefined },
    { label: "Share of members' fund", value: pct(totalSavings > 0 ? closingSavings / totalSavings : null), sub: "basis for profit sharing" },
  ]);

  // Attendance in the period, the latest dividend, and the loans taken, to the statement date.
  const att = books.attendanceSummary(p).find((a) => a.member.dbId === m.dbId);
  const counted = att ? att.eligible - att.leave - att.out : 0;
  const lastShare = books.distributions
    .filter((d) => d.date.slice(0, 10) <= p.to)
    .flatMap((d) => d.memberAllocations.filter((a) => a.memberId === m.dbId).map((a) => ({ d, a })))
    .pop();
  const taken = books.loans.filter((l) => l.memberId === m.dbId && l.date <= p.to);
  const stillOwed = taken.filter((l) => (books.loanPositionAt(l, p.to)?.outstanding ?? 0) > EPS).length;
  r.kpis([
    {
      label: "Attendance in the period",
      value: counted > 0 ? pct(att!.rate, 0) : "-",
      sub: att && att.eligible > 0
        ? [counted > 0 ? `${att.present} of ${counted} meetings` : "", att.leave ? `${att.leave} on leave` : "", att.out ? `${att.out} out of station` : ""].filter(Boolean).join("; ")
        : "no meetings in the period",
    },
    {
      label: "Last dividend",
      value: lastShare ? amt(cur, dividendOf(lastShare.a)) : "-",
      sub: lastShare
        ? [lastShare.d.profitYear ? `for ${lastShare.d.profitYear}` : "", `credited ${r.d(lastShare.d.date.slice(0, 10))}`, lastShare.a.ratio != null ? `${pct(Number(lastShare.a.ratio))} share` : ""].filter(Boolean).join("; ")
        : "no profit shared yet",
    },
    {
      label: "Loans taken",
      value: String(taken.length),
      sub: taken.length ? `${amt(cur, sumOf(taken, (l) => l.principal))} lent in all; ${stillOwed} still owed` : "none",
    },
  ]);

  memberYearByYear(r, books, m.dbId, p);

  r.heading("Savings account");
  let bal = openingSavings;
  const savingsRows: RowInput[] = [bfRow(6, open ? "Balance brought forward" : "Opening balance", r.d(p.from ?? m.joinDate), openingSavings, 5)];
  const savingsEntries = es.filter((e) => SAVINGS_KINDS.has(e.kind));
  // A contribution received at a meeting the member was not at: (L) on leave, (O) out of station, (A) absent.
  const awayMark = (meetingId: string | null | undefined) => {
    const a = meetingId ? m.source.attendance.find((x) => x.meetingId === meetingId) : undefined;
    return a && !a.present ? (a.outOfStation ? " (O)" : a.onLeave ? " (L)" : " (A)") : "";
  };
  let marked = false;
  for (const e of savingsEntries) {
    const effect = savingsEffect(e);
    bal = r2(bal + effect);
    const mark = e.kind === "contribution" ? awayMark(e.meetingId) : "";
    if (mark) marked = true;
    // Debits: absence charges (at the AGM, or on leaving), loans set off and payouts on leaving MSO.
    savingsRows.push([r.d(e.date), e.voucher, e.kind === "contribution" ? `Contribution received${mark}` : e.particulars, effect < 0 ? money(-effect) : "-", effect < 0 ? "-" : money(effect), money(bal)]);
  }
  const savingsDebits = sumOf(savingsEntries.filter((e) => savingsEffect(e) < 0), (e) => -savingsEffect(e));
  const savingsCredits = sumOf(savingsEntries.filter((e) => savingsEffect(e) > 0), savingsEffect);
  r.table({
    head: ["Date", "Voucher", "Particulars", `Debit (${cur})`, `Credit (${cur})`, `Balance (${cur})`],
    align: ["l", "l", "l", "r", "r", "r"],
    widths: [20, 22, "auto", 26, 26, 30],
    body: savingsRows,
    foot: [["", "", "Totals / closing balance", savingsDebits > EPS ? money(savingsDebits) : "-", money(savingsCredits), money(closingSavings)]],
  });
  if (marked) r.note("(L) savings sent for a meeting the member was on leave at (excused); (O) sent for a meeting they were out of station for (not an absence); (A) received for a meeting they were marked absent at.");

  r.heading("Loan account");
  const memberLoans = books.loans.filter((l) => l.memberId === m.dbId);
  // On one day: the loan, its interest and the bank's charge on the withdrawal (both owed with it),
  // then any penalty, then repayments, so the balance never dips below what is owed.
  type LoanLine = { date: string; order: number; voucher: string; text: string; dr: number; cr: number };
  const loanLines: LoanLine[] = [];
  for (const l of memberLoans) {
    if (l.date >= (p.from ?? "0000-00-00") && l.date <= p.to) {
      loanLines.push({ date: l.date, order: 0, voucher: l.disbursementVoucher, text: `Loan ${l.loanNo} disbursed`, dr: l.principal, cr: 0 });
      if (l.interest > EPS) loanLines.push({ date: l.date, order: 1, voucher: l.loanNo, text: `Interest charged @ ${l.interestRate}% flat on ${l.loanNo}`, dr: l.interest, cr: 0 });
      if (l.bankCharge > EPS) {
        const chargeVoucher = books.entries.find((e) => e.kind === "bank_charge" && e.loanId === l.dbId)?.voucher ?? "";
        loanLines.push({ date: l.date, order: 2, voucher: chargeVoucher, text: `Bank charge on the cheque withdrawal for ${l.loanNo}, owed with the loan`, dr: l.bankCharge, cr: 0 });
      }
    }
    for (const pen of l.penalties) {
      if (pen.date >= (p.from ?? "0000-00-00") && pen.date <= p.to) {
        loanLines.push({ date: pen.date, order: 3, voucher: l.loanNo, text: `Late payment penalty - month ${pen.month} past due on ${l.loanNo}`, dr: pen.amount, cr: 0 });
      }
    }
    for (const rc of l.receipts) {
      if (rc.date >= (p.from ?? "0000-00-00") && rc.date <= p.to) {
        loanLines.push({ date: rc.date, order: 4, voucher: rc.voucher, text: rc.fromSavings ? `Set off against savings on leaving MSO - ${l.loanNo}` : rc.itemised ? `Repayment - ${l.loanNo}` : `Repayment b/f (not itemised) - ${l.loanNo}`, dr: 0, cr: rc.amount });
      }
    }
  }
  loanLines.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.voucher.localeCompare(b.voucher));
  let owed = openingOwed;
  const loanRows: RowInput[] = [bfRow(6, open ? "Balance brought forward" : "Opening balance", r.d(p.from ?? m.joinDate), openingOwed, 5)];
  for (const ln of loanLines) {
    owed = r2(owed + ln.dr - ln.cr);
    loanRows.push([r.d(ln.date), ln.voucher, ln.text, money(ln.dr), money(ln.cr), money(owed)]);
  }
  r.table({
    head: ["Date", "Voucher", "Particulars", `Debit (${cur})`, `Credit (${cur})`, "Balance owed"],
    align: ["l", "l", "l", "r", "r", "r"],
    widths: [20, 22, "auto", 26, 26, 30],
    body: loanRows,
    foot: [["", "", "Totals / closing balance", money(sumOf(loanLines, (x) => x.dr)), money(sumOf(loanLines, (x) => x.cr)), money(closingOwed)]],
  });

  const positions = memberLoans.map((l) => books.loanPositionAt(l, p.to)).filter((x): x is LoanPosition => !!x);
  if (positions.length) {
    r.subheading("Loans summary");
    // A loan brought forward from before the period shows only as an opening balance in the loan
    // account, so the bank's charge on its withdrawal gets its own column here whenever a loan has
    // one. The other columns give up the space, so the due date keeps its width.
    const charged = positions.some((x) => x.loan.bankCharge > EPS);
    r.table({
      head: ["Loan no.", "Disbursed", "Principal", "Rate", ...(charged ? ["Bank charge"] : []), "Total payable", "Repaid", "Outstanding", "Due date", "Status"],
      align: ["l", "l", "r", "r", ...(charged ? ["r" as const] : []), "r", "r", "r", "l", "l"],
      widths: charged ? [16, 18, 20, 9, 17, 21, 21, 21, "auto", 15] : [18, 19, 22, 12, 24, 22, 24, "auto", 17],
      fontSize: 7.4,
      body: positions.map((x) => [
        x.loan.loanNo,
        r.d(x.loan.date),
        money(x.loan.principal),
        `${x.loan.interestRate}%`,
        ...(charged ? [money(x.loan.bankCharge)] : []),
        // Principal + interest + any bank charge on the withdrawal, as in the loan portfolio.
        money(r2(x.loan.totalPayable + x.loan.bankCharge)),
        money(x.repaid),
        money(x.outstanding),
        x.state === "active" && x.daysPastDue === 0 ? `${r.d(x.loan.maturityDate)} (${dueIn(x.loan.maturityDate, p.to).text})` : r.d(x.loan.maturityDate),
        // How late, or since when defaulted, beside the state.
        x.state === "defaulted" && x.loan.defaultedOn
          ? `Defaulted ${r.d(x.loan.defaultedOn)}`
          : x.state === "active" && x.daysPastDue > 0
            ? `Overdue ${x.daysPastDue} day${x.daysPastDue === 1 ? "" : "s"}`
            : loanStatus(x),
      ]),
    });
    if (positions.some((x) => x.loan.interest > EPS || x.penaltiesCharged > EPS)) {
      r.subheading("Interest and late penalties");
      interestPenaltyTable(r, positions, { borrower: false });
      r.note("After its due date, a late penalty is added to a loan's balance for each full month until it is paid in full, penalties included, or marked defaulted. Interest and penalties are part of the outstanding balance, not an amount owed on top of it, and are collected when the loan is repaid in full; repayments are not split between the amount lent, interest and penalties.");
    }
  }

  const docFees = books.entries.filter((e) => e.kind === "documentation_fee" && e.memberId === m.dbId && e.date <= p.to);
  if (docFees.length) {
    r.note(`Documentation fees paid when loans were issued, into the reserve fund and not part of the balance owed: ${docFees.map((e) => `${amt(cur, e.amount)} on ${r.d(e.date)}${e.loanNo ? ` (${e.loanNo})` : ""}`).join("; ")}.`);
  }

  // Meeting attendance in the period, with the dates of the meetings they were not at.
  if (att && att.eligible > 0) {
    r.heading("Meeting attendance", 18);
    r.paragraph(`In the period: ${attendanceSentence(att)}`, { size: 7.8 });
    const held = books.meetings.filter(
      (mt) => mt.recorded && (p.from === null || mt.date >= p.from) && mt.date <= p.to && mt.date >= m.joinDate && (!m.leftOn || mt.date <= m.leftOn),
    );
    const missed = { absent: [] as string[], leave: [] as string[], out: [] as string[] };
    for (const mt of held) {
      const a = src.attendance.find((x) => x.meetingId === mt.dbId);
      // As in the attendance count: a meeting with no mark for them counts as an absence.
      if (a?.present) continue;
      if (a?.outOfStation) missed.out.push(mt.date);
      else if (a?.onLeave) missed.leave.push(mt.date);
      else missed.absent.push(mt.date);
    }
    const list = (keys: string[]) => keys.map((k) => r.d(k)).join(", ");
    if (missed.absent.length) r.paragraph(`Absent: ${list(missed.absent)}.`, { size: 7.8, after: 1 });
    if (missed.leave.length) r.paragraph(`On leave (excused): ${list(missed.leave)}.`, { size: 7.8, after: 1 });
    if (missed.out.length) r.paragraph(`Out of station (not an absence): ${list(missed.out)}.`, { size: 7.8, after: 1 });
  }

  // Leaving MSO: each settlement to the statement date, worked out as in the Leaves MSO window.
  const settlements = (src.payouts ?? []).filter((x) => x.date.slice(0, 10) <= p.to);
  if (settlements.length) {
    r.heading("Leaving MSO", 40);
    for (const x of settlements) {
      const day = x.date.slice(0, 10);
      const leaving = x.kind === "leaving";
      r.subheading(leaving ? `Settlement on leaving MSO, ${r.d(day)}` : `Balance settled after leaving, ${r.d(day)}`);
      if (leaving) {
        r.paragraph(`Left MSO on ${r.d(day)}, after ${timeBetween(m.joinDate, day)} in MSO from ${r.d(m.joinDate)}.`, { size: 7.8, after: 1.5 });
      }
      const n = (v: number) => (Number(v) || 0).toLocaleString("en-US");
      const rows: RowInput[] = [[leaving ? "Savings balance on leaving" : "Savings balance at the settlement", money(x.savingsBefore)]];
      if (x.absenceCharge > EPS) {
        const how = x.absences && x.absenceFine ? ` (${x.absences} x ${n(x.absenceFine)})` : "";
        rows.push([`Less: absence charges${x.absenceYear ? ` for ${x.absenceYear}${leaving ? " so far" : ""}` : ""}${how}`, money(x.absenceCharge)]);
      }
      if (x.membershipCharge > EPS) {
        rows.push([x.membershipYears <= 0 ? "Less: leaving charge, to the reserve fund" : `Less: leaving charge for ${x.membershipYears} year${x.membershipYears === 1 ? "" : "s"} in MSO (${x.membershipYears} x ${n(x.membershipRate)}; any part of a year counts as a whole year), to the reserve fund`, money(x.membershipCharge)]);
      }
      if (x.loanOffset > EPS) rows.push(["Less: loans set off against the savings", money(x.loanOffset)]);
      if (x.bankCharge > EPS) rows.push(["Less: bank charge on the cheque", money(x.bankCharge)]);
      r.table({
        head: ["Particulars", `Amount (${cur})`],
        align: ["l", "r"],
        widths: ["auto", 34],
        body: rows,
        foot: [[
          x.chequeAmount < -EPS ? "Paid to MSO by the member" : x.chequeAmount > EPS ? `Paid to the member by cheque${x.chequeNo ? ` no. ${x.chequeNo}` : ""}` : "Nothing left to pay out",
          money(Math.abs(x.chequeAmount)),
        ]],
      });
      if (x.loansOwed > EPS) {
        const parts = [
          x.loanOffset > EPS ? `${amt(cur, x.loanOffset)} set off against the savings` : "",
          x.loanPaidCash > EPS ? `${amt(cur, x.loanPaidCash)} paid in cash` : "",
          x.loansLeft > EPS ? `${amt(cur, x.loansLeft)} ${x.shortfallChoice === "defaulted" ? "marked defaulted (still owed)" : "still owed"}` : "",
        ].filter(Boolean);
        r.paragraph(`Loans owed at the settlement: ${amt(cur, x.loansOwed)}${parts.length ? ` (${parts.join(", ")})` : ""}.`, { size: 7.8, after: 1 });
      }
      if (x.notes) r.note(`Committee's note: ${x.notes}`);
      r.gap(1);
    }
    // Anything still to settle at the statement date.
    const due = [
      closingSavings > EPS ? `balance of savings due to the member ${amt(cur, closingSavings)}` : closingSavings < -EPS ? `owed to MSO on savings ${amt(cur, -closingSavings)}` : "",
      closingOwed > EPS ? `still owed on loans ${amt(cur, closingOwed)}` : "",
    ].filter(Boolean);
    r.paragraph(due.length ? `Still to settle at ${r.d(p.to)}: ${due.join("; ")}.` : `Nothing is left to settle at ${r.d(p.to)}.`, { size: 7.8, style: "bold" });
  }
  r.gap(2);
  r.note(
    "Please examine this statement. Any discrepancy should be reported in writing to the Treasurer within 15 days of issue; otherwise the balances shown will be taken as confirmed. Loan balances include flat interest charged at disbursement, the bank's charge on a loan's cheque withdrawal where there was one, and any late payment penalties charged after a loan's due date.",
  );
}

function memberRegister(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  // Members on the date; those who had left by then are listed after them, while anything is still
  // owed to them or by them, or they left in the period.
  const hasLeft = (m: (typeof books.members)[number]) => !!m.leftOn && m.leftOn <= p.to;
  const all = books.members
    .filter((m) => m.joinDate <= p.to)
    .map((m) => ({ m, savings: books.memberSavingsAt(m.dbId, p.to), owed: books.memberLoanOwedAt(m.dbId, p.to) }));
  const current = all.filter((x) => !hasLeft(x.m));
  const leavers = all.filter((x) => hasLeft(x.m) && (Math.abs(x.savings) > EPS || x.owed > EPS || (x.m.leftOn as string) >= (p.from ?? "0000-00-00")));
  const rows = [...current, ...leavers];
  const listed = current.map((x) => x.m);
  const admittedInPeriod = p.from ? listed.filter((m) => m.joinDate >= p.from!).length : listed.length;
  r.kpis([
    { label: "Members on register", value: String(listed.length), sub: leavers.length ? `as at ${r.d(p.to)}; ${leavers.length} who left listed after` : `as at ${r.d(p.to)}` },
    { label: "Admitted in period", value: String(admittedInPeriod), sub: rangeText(r.d, p) },
    { label: "Members' savings", value: amt(cur, sumOf(rows, (x) => x.savings)) },
    { label: "Loans owed by members", value: amt(cur, sumOf(rows, (x) => x.owed)), sub: `${rows.filter((x) => x.owed > EPS).length} member(s) with loans` },
  ]);
  r.table({
    head: ["Member name", "Father's name", "Phone", "Address", "Admitted", `Savings (${cur})`, `Loan owed (${cur})`],
    align: ["l", "l", "l", "l", "l", "r", "r"],
    widths: [36, 32, 25, "auto", 19, 25, 25],
    fontSize: 7.4,
    body: rows.map((x) => [hasLeft(x.m) ? `${x.m.name}
Left MSO ${r.d(x.m.leftOn as string)}` : x.m.name, x.m.fatherName || "-", x.m.phone || "-", x.m.address || "-", r.d(x.m.joinDate), money(x.savings), money(x.owed)]),
    foot: [[leavers.length ? `${current.length} members, ${leavers.length} left` : `${rows.length} members`, "", "", "", "", money(sumOf(rows, (x) => x.savings)), money(sumOf(rows, (x) => x.owed))]],
    empty: "No members on the register at this date.",
  });
  r.note("Members are listed in order of admission, then members who left MSO (settled, not deleted) while anything is still due to or from them, or if they left in the period. Savings balances are per the members' ledger; loan balances include flat interest charged at disbursement and any late payment penalties. Personal data in this register must be handled in confidence.");
}

function loanPortfolio(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const pf = portfolio(books, p.to);
  const overdueOwed = sumOf(pf.overdue, (x) => x.outstanding);
  r.kpis([
    { label: "Loans outstanding", value: String(pf.open.length), sub: `${pf.positions.length} loans issued to date` },
    { label: "Balance outstanding", value: amt(cur, pf.balance), sub: "incl. interest and late penalties" },
    { label: "Past due date", value: amt(cur, overdueOwed), sub: `${pf.overdue.length} loan${pf.overdue.length === 1 ? "" : "s"} still owing`, tone: overdueOwed > EPS ? "bad" : "good" },
  ]);
  r.table({
    head: ["Loan no.", "Borrower", "Disbursed", "Due date", `Principal`, "Rate", `Total payable`, `Penalties`, `Repaid`, `Outstanding`, "Status"],
    align: ["l", "l", "l", "l", "r", "r", "r", "r", "r", "r", "l"],
    widths: [17, "auto", 18, 18, 24, 11, 25, 22, 24, 25, 17],
    fontSize: 7.3,
    body: pf.positions.map((x) => {
      const late = x.daysPastDue > 0;
      return [
        x.loan.loanNo,
        x.loan.memberName,
        r.d(x.loan.date),
        { content: r.d(x.loan.maturityDate), styles: late ? { fontStyle: "bold", textColor: C.bad } : {} },
        money(x.loan.principal),
        `${x.loan.interestRate}%`,
        money(r2(x.loan.totalPayable + x.loan.bankCharge)),
        money(x.penaltiesCharged),
        money(x.repaid),
        money(x.outstanding),
        { content: loanStatus(x), styles: { fontStyle: "bold", textColor: x.state === "defaulted" || late ? C.bad : x.state === "paid" ? C.muted : C.good } },
      ];
    }),
    foot: [["", `${pf.positions.length} loans`, "", "", money(sumOf(pf.positions, (x) => x.loan.principal)), "", money(sumOf(pf.positions, (x) => x.loan.totalPayable + x.loan.bankCharge)), money(sumOf(pf.positions, (x) => x.penaltiesCharged)), money(sumOf(pf.positions, (x) => x.repaid)), money(sumOf(pf.positions, (x) => x.outstanding)), ""]],
    empty: "No loans issued as at this date.",
  });
  r.note(
    "Each loan is due at the end of the duration agreed when it was disbursed and may be repaid in any amounts, at any time, by then; due dates already passed with money still owing are shown in red. After the due date a late penalty is added to the balance for each full month until the loan is paid in full, penalties included (Penalties column), so Outstanding = total payable + penalties - repaid. Total payable is the amount lent plus interest, plus the bank's charge on the withdrawal where there is one (repaid with the loan; no interest is charged on it). No penalty is added after a loan is marked defaulted; defaulted loans are provided for in full.",
  );

  r.heading("Interest and late penalties", 60);
  interestPenaltyTable(r, pf.positions, { borrower: true });
  r.note(INTEREST_RULE_NOTE);
}

/** Loans still being repaid as at the date, soonest due first: the Treasurer's collection list. */
function activeLoans(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const pf = portfolio(books, p.to);
  const byDue = (a: LoanPosition, b: LoanPosition) => a.loan.maturityDate.localeCompare(b.loan.maturityDate) || a.loan.loanNo.localeCompare(b.loan.loanNo);
  const active = pf.open.filter((x) => x.state === "active").sort(byDue);
  const defaulted = pf.open.filter((x) => x.state === "defaulted").sort(byDue);
  const overdue = active.filter((x) => x.daysPastDue > 0);
  const in3Months = format(addMonths(parseDay(p.to), 3), "yyyy-MM-dd");
  const dueSoon = active.filter((x) => x.daysPastDue === 0 && x.loan.maturityDate <= in3Months);
  const loansWord = (n: number) => `${n} loan${n === 1 ? "" : "s"}`;
  r.kpis([
    { label: "Active loans", value: String(active.length), sub: `${amt(cur, sumOf(active, (x) => x.loan.principal))} lent` },
    { label: "Balance outstanding", value: amt(cur, sumOf(active, (x) => x.outstanding)), sub: "incl. interest and late penalties" },
    { label: "Past due date", value: amt(cur, sumOf(overdue, (x) => x.outstanding)), sub: loansWord(overdue.length), tone: overdue.length ? "bad" : "good" },
    { label: "Due in the next 3 months", value: amt(cur, sumOf(dueSoon, (x) => x.outstanding)), sub: loansWord(dueSoon.length) },
  ]);

  r.table({
    head: ["Loan no.", "Borrower", "Disbursed", "Due date", "Principal", "Total payable", "Penalties", "Repaid", "Outstanding", "Time left", "Status"],
    align: ["l", "l", "l", "l", "r", "r", "r", "r", "r", "l", "l"],
    widths: [16, "auto", 18, 18, 22, 23, 19, 22, 23, 26, 21],
    fontSize: 7.2,
    body: active.map((x) => {
      const late = x.daysPastDue > 0;
      return [
        x.loan.loanNo,
        x.loan.memberName,
        r.d(x.loan.date),
        { content: r.d(x.loan.maturityDate), styles: late ? { fontStyle: "bold", textColor: C.bad } : {} },
        money(x.loan.principal),
        money(r2(x.loan.totalPayable + x.loan.bankCharge)),
        money(x.penaltiesCharged),
        money(x.repaid),
        { content: money(x.outstanding), styles: { fontStyle: "bold" } },
        // No instalment plan: the whole balance is due by the due date, repaid in any amounts until then.
        late ? "Whole balance due" : dueIn(x.loan.maturityDate, p.to).text,
        { content: late ? `${x.daysPastDue} days late` : "Current", styles: { fontStyle: "bold", textColor: late ? C.bad : C.good } },
      ];
    }),
    foot: [[
      "",
      loansWord(active.length),
      "",
      "",
      money(sumOf(active, (x) => x.loan.principal)),
      money(sumOf(active, (x) => x.loan.totalPayable + x.loan.bankCharge)),
      money(sumOf(active, (x) => x.penaltiesCharged)),
      money(sumOf(active, (x) => x.repaid)),
      money(sumOf(active, (x) => x.outstanding)),
      "",
      "",
    ]],
    empty: "No loans were being repaid as at this date.",
  });
  r.note(
    "Each loan is due at the end of the duration agreed when it was disbursed and may be repaid in any amounts, at any time, by then; there is no instalment plan. Time left is until the due date. Once the due date has passed (shown in red) the whole balance is due, and a late penalty is added to it for each full month until the loan is paid in full. Outstanding = total payable + penalties - repaid; total payable includes interest and any bank charge on the withdrawal.",
  );

  if (defaulted.length) {
    r.heading("Defaulted loans still owed", 40);
    r.table({
      head: ["Loan no.", "Borrower", "Disbursed", "Due date", "Marked defaulted", "Principal", "Penalties", "Repaid", "Outstanding"],
      align: ["l", "l", "l", "l", "l", "r", "r", "r", "r"],
      widths: [16, "auto", 18, 18, 24, 22, 19, 22, 23],
      fontSize: 7.2,
      body: defaulted.map((x) => [
        x.loan.loanNo,
        x.loan.memberName,
        r.d(x.loan.date),
        r.d(x.loan.maturityDate),
        x.loan.defaultedOn ? r.d(x.loan.defaultedOn) : "-",
        money(x.loan.principal),
        money(x.penaltiesCharged),
        money(x.repaid),
        { content: money(x.outstanding), styles: { fontStyle: "bold", textColor: C.bad } },
      ]),
      foot: [["", loansWord(defaulted.length), "", "", "", money(sumOf(defaulted, (x) => x.loan.principal)), money(sumOf(defaulted, (x) => x.penaltiesCharged)), money(sumOf(defaulted, (x) => x.repaid)), money(sumOf(defaulted, (x) => x.outstanding))]],
    });
    r.note("Marked defaulted by the committee: no late penalty is added after that date, and the balance is provided for in full in the accounts. Any repayment received still reduces it.");
  }
}

/** Loans repaid in full in the period, by the year they were repaid: when their interest and penalties were collected. */
function paidLoans(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const inP = (d: string) => (p.from === null || d >= p.from) && d <= p.to;
  const paid = books.loans
    .filter((l) => l.paidInFullOn && inP(l.paidInFullOn))
    .map((l) => books.loanPositionAt(l, p.to))
    .filter((x): x is LoanPosition => !!x)
    .sort((a, b) => String(a.loan.paidInFullOn).localeCompare(String(b.loan.paidInFullOn)) || a.loan.loanNo.localeCompare(b.loan.loanNo));
  const loansWord = (n: number) => `${n} loan${n === 1 ? "" : "s"}`;
  const interest = (xs: LoanPosition[]) => sumOf(xs, (x) => x.loan.interest);
  const penalties = (xs: LoanPosition[]) => sumOf(xs, (x) => x.penaltiesCharged);
  r.kpis([
    { label: "Loans repaid in full", value: String(paid.length) },
    { label: "Amount lent", value: amt(cur, sumOf(paid, (x) => x.loan.principal)) },
    { label: "Interest collected", value: amt(cur, interest(paid)), tone: "good" },
    { label: "Late penalties collected", value: amt(cur, penalties(paid)), tone: "good" },
  ]);

  const years = [...new Set(paid.map((x) => String(x.loan.paidInFullOn).slice(0, 4)))];
  const money6 = (xs: LoanPosition[]) => [
    money(sumOf(xs, (x) => x.loan.principal)),
    money(interest(xs)),
    money(sumOf(xs, (x) => x.loan.bankCharge)),
    money(penalties(xs)),
    money(sumOf(xs, (x) => x.repaid)),
    String(sumOf(xs, (x) => x.loan.receipts.filter((rc) => rc.date <= p.to).length)),
  ];
  const band = (label: string, xs: LoanPosition[] | null): RowInput => {
    const style = { fontStyle: "bold" as const, fillColor: C.band };
    if (!xs) return [{ content: label, colSpan: 12, styles: style }];
    return [{ content: label, colSpan: 6, styles: style }, ...money6(xs).map((v) => ({ content: v, styles: style }))];
  };
  const body: RowInput[] = [];
  for (const y of years) {
    const xs = paid.filter((x) => String(x.loan.paidInFullOn).startsWith(y));
    if (years.length > 1) body.push(band(`Repaid in full in ${y}`, null));
    for (const x of xs) {
      const on = x.loan.paidInFullOn as string;
      const late = on > x.loan.maturityDate ? differenceInCalendarDays(parseDay(on), parseDay(x.loan.maturityDate)) : 0;
      body.push([
        x.loan.loanNo,
        x.loan.memberName,
        r.d(x.loan.date),
        r.d(x.loan.maturityDate),
        r.d(on),
        { content: late ? `${late} days late` : "On time", styles: { textColor: late ? C.bad : C.good } },
        ...money6([x]),
      ]);
    }
    if (years.length > 1) body.push(band(`Total for ${y} (${loansWord(xs.length)})`, xs));
  }
  r.table({
    head: ["Loan no.", "Borrower", "Disbursed", "Due date", "Repaid in full", "Timing", "Principal", "Interest", "Bank charge", "Penalties", "Total repaid", "Payments"],
    align: ["l", "l", "l", "l", "l", "l", "r", "r", "r", "r", "r", "r"],
    widths: [16, "auto", 18, 18, 20, 21, 23, 21, 19, 20, 24, 15],
    fontSize: 7.2,
    body,
    foot: [[{ content: `Grand total (${loansWord(paid.length)})`, colSpan: 6 }, ...money6(paid)]],
    empty: "No loans were repaid in full in the selected period.",
  });
  r.note(
    `Total repaid = principal + interest + bank charge + penalties. Interest and late penalties are collected when a loan is repaid in full, so they count in the profit of the year the loan was repaid in full, shared at the following July AGM. ${INTEREST_RULE_NOTE}`,
  );
}

function loanStatement(r: Report, books: Books, p: ReportPeriod, loanId: string) {
  const cur = r.ctx.currency;
  const loan = books.loanById.get(loanId);
  if (!loan) throw new Error("Loan not found");
  const asAt = p.to < loan.date ? loan.date : p.to;
  const pos = books.loanPositionAt(loan, asAt)!;
  const docFee = books.entries.find((e) => e.kind === "documentation_fee" && e.loanId === loan.dbId);
  r.infoGrid([
    ["Loan no.", loan.loanNo],
    ["Borrower", loan.memberName],
    ["Disbursement date", `${r.d(loan.date)} (${loan.disbursementVoucher})`],
    ["Principal", amt(cur, loan.principal)],
    ["Interest (flat, charged at issue)", `${loan.interestRate}% = ${amt(cur, loan.interest)}`],
    ["Total payable", amt(cur, loan.totalPayable)],
    ...(loan.bankCharge > EPS ? [["Bank charge on the withdrawal", `${amt(cur, loan.bankCharge)}, repaid with the loan (no interest on it)`] as [string, string]] : []),
    ...(docFee ? [["Documentation fees", `${amt(cur, docFee.amount)} (to the reserve fund)`] as [string, string]] : []),
    ["Duration", `${loan.termMonths} month${loan.termMonths === 1 ? "" : "s"}`],
    ["Due date", `${r.d(loan.maturityDate)}${pos.state === "active" && pos.daysPastDue === 0 ? ` (${dueIn(loan.maturityDate, asAt).text})` : ""}`],
    ["Repayment", "In any amounts, by the due date"],
    ["Late penalty", loan.penaltyPerMonth > EPS ? `${loan.registersOverdueFrom ? `${amt(cur, loan.penaltyPerMonth)} per full month unpaid after the cut-over date, ${r.d(loan.registersOverdueFrom)} (already past due when brought in from the paper registers)` : `${amt(cur, loan.penaltyPerMonth)} per full month unpaid after the due date`}${pos.state === "defaulted" && loan.defaultedOn ? `; stopped ${r.d(loan.defaultedOn)}, when marked defaulted` : ""}` : "None"],
    ["Status", `${loanStatus(pos)}${pos.daysPastDue > 0 ? ` - ${pos.daysPastDue} days past due` : ""}`],
  ], 2);
  const owedInAll = r2(loan.totalPayable + loan.bankCharge + pos.penaltiesCharged);
  const paidInFull = loan.paidInFullOn !== null && loan.paidInFullOn <= asAt;
  r.kpis([
    { label: "Repaid to date", value: amt(cur, pos.repaid), sub: `of ${plain(owedInAll)} owed in all`, tone: "good" },
    { label: "Outstanding", value: amt(cur, pos.outstanding), sub: pos.penaltiesCharged > EPS ? `total payable + ${plain(pos.penaltiesCharged)} penalties, less repayments` : "total payable less repayments" },
    paidInFull
      ? { label: "Interest & penalties", value: amt(cur, r2(pos.interestReceived + pos.penaltyReceived)), sub: `collected ${r.d(loan.paidInFullOn!)}, when repaid in full`, tone: "good" }
      : { label: "Interest & penalties", value: amt(cur, r2(pos.interestOutstanding + pos.penaltyOutstanding)), sub: "part of the outstanding balance; collected when repaid in full" },
    { label: "Overdue", value: pos.daysPastDue > 0 ? `${pos.daysPastDue} days` : "-", sub: pos.daysPastDue > 0 ? `past due ${r.d(loan.maturityDate)}` : "not past due date", tone: pos.daysPastDue > 0 ? "bad" : undefined },
  ]);

  // The balance built up line by line: interest and penalties are part of it, never extra.
  r.heading("How the balance is made up");
  const collected = paidInFull ? `collected ${r.d(loan.paidInFullOn!)}, when the loan was repaid in full` : "collected when the loan is repaid in full";
  const interestBasis = loan.interest <= EPS ? "No interest charged" : `${loan.interestRate}% flat, charged ${r.d(loan.date)}; ${collected}`;
  // A loan already past due when brought in from the paper registers is counted from the cut-over, not
  // from its due date (utils/loanPenalty.ts).
  const penaltyRun = loan.registersOverdueFrom
    ? `each full month unpaid after the cut-over date, ${r.d(loan.registersOverdueFrom)} (penalties before then are the registers' figure)`
    : `each full month unpaid after ${r.d(loan.maturityDate)}`;
  const penaltyBasis =
    loan.penaltyPerMonth <= EPS
      ? "No late penalty on this loan"
      : pos.state === "defaulted" && loan.defaultedOn
        ? `${amt(cur, loan.penaltyPerMonth)} added ${penaltyRun} until the loan was marked defaulted on ${r.d(loan.defaultedOn)}; ${collected}`
      : pos.penaltiesCharged > EPS
        ? `${amt(cur, loan.penaltyPerMonth)} added ${penaltyRun}; ${collected}`
        : `${amt(cur, loan.penaltyPerMonth)} will be added ${penaltyRun}`;
  r.table({
    head: ["", `Amount (${cur})`, "Basis"],
    align: ["l", "r", "l"],
    widths: [34, 30, "auto"],
    fontSize: 7.4,
    body: [
      ["Amount lent", money(loan.principal), `Disbursed ${r.d(loan.date)}`],
      ["Add: interest", money(loan.interest), interestBasis],
      ...(loan.bankCharge > EPS ? [["Add: bank charge", money(loan.bankCharge), "The bank's charge on the cheque withdrawal; no interest on it"]] : []),
      ["Add: late penalties", money(pos.penaltiesCharged), penaltyBasis],
      ["Less: repaid", money(-pos.repaid), `Repayments up to ${r.d(asAt)}`],
    ],
    foot: [["Outstanding", money(pos.outstanding), pos.outstanding > EPS ? "Interest and penalties are part of this balance, not owed on top of it" : "Repaid in full"]],
  });

  r.heading("Loan account transactions");
  const receipts = loan.receipts.filter((rc) => rc.date <= asAt);
  const charges = loan.penalties.filter((pen) => pen.date <= asAt);
  const withPenalty = charges.length > 0;
  // Penalties charged and receipts in date order; a charge sorts before a receipt on the same day.
  const moves = [
    ...charges.map((pen) => ({ date: pen.date, order: 0, dr: pen.amount, cr: 0, cells: (bal: number) => [r.d(pen.date), loan.loanNo, `Late payment penalty added - month ${pen.month} past due`, money(pen.amount), "-", money(bal)] })),
    ...receipts.map((rc) => ({ date: rc.date, order: 1, dr: 0, cr: rc.amount, cells: (bal: number) => [r.d(rc.date), rc.voucher, rc.itemised ? "Repayment received" : "Repayment b/f (not itemised)", "-", money(rc.amount), money(bal)] })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  const body: RowInput[] = [[r.d(loan.date), loan.disbursementVoucher, "Principal disbursed", money(loan.principal), "-", money(loan.principal)]];
  if (loan.interest > EPS) body.push([r.d(loan.date), loan.loanNo, `Interest charged once @ ${loan.interestRate}% flat on the amount lent`, money(loan.interest), "-", money(loan.totalPayable)]);
  if (loan.bankCharge > EPS) {
    const chargeVoucher = books.entries.find((e) => e.kind === "bank_charge" && e.loanId === loan.dbId)?.voucher ?? "";
    body.push([r.d(loan.date), chargeVoucher, "Bank charge on the cheque withdrawal, owed with the loan", money(loan.bankCharge), "-", money(r2(loan.totalPayable + loan.bankCharge))]);
  }
  let bal = r2(loan.totalPayable + loan.bankCharge);
  for (const mvmt of moves) {
    bal = r2(bal + mvmt.dr - mvmt.cr);
    body.push(mvmt.cells(bal));
  }
  r.table({
    head: ["Date", "Voucher", "Particulars", `Debit (${cur})`, `Credit (${cur})`, `Balance (${cur})`],
    align: ["l", "l", "l", "r", "r", "r"],
    widths: [18, 19, "auto", 26, 26, 28],
    fontSize: 7.3,
    body,
    foot: [["", "", "Totals / balance outstanding", money(owedInAll), money(pos.repaid), money(pos.outstanding)]],
  });
  const interestNote = loan.interest > EPS
    ? `Interest of ${amt(cur, loan.interest)} (${loan.interestRate}% flat) was charged once, when the loan was issued, making a total payable of ${amt(cur, loan.totalPayable)}.`
    : "No interest was charged on this loan.";
  r.note(
    `Position as at ${r.d(asAt)}. ${interestNote}${withPenalty ? " Each late penalty was added to the balance owed when charged." : ""} Repayments reduce the balance owed; they are not split between the amount lent, interest and penalties.`,
  );
  if (receipts.some((rc) => !rc.itemised)) {
    r.note("\"Repayment b/f (not itemised)\" is the amount the loan record shows as repaid but for which no individual payments were entered (loans recorded before each repayment was entered). It is dated at disbursement.");
  }
}

// ── Yearly registers: members down the side, the year's meetings across, one page per year.

type YearPart = { year: number; from: string; to: string; whole: boolean };

/** The calendar years a period covers, each clipped to it. From inception, it starts with the year of `first`. */
function periodYears(p: ReportPeriod, first: string | null): YearPart[] {
  const start = p.from ?? (first ? `${first.slice(0, 4)}-01-01` : p.to);
  const out: YearPart[] = [];
  for (let y = Number(start.slice(0, 4)); y <= Number(p.to.slice(0, 4)); y++) {
    const from = start > `${y}-01-01` ? start : `${y}-01-01`;
    const to = p.to < `${y}-12-31` ? p.to : `${y}-12-31`;
    out.push({ year: y, from, to, whole: from === `${y}-01-01` && to === `${y}-12-31` });
  }
  return out;
}

const yearTitle = (r: Report, label: string, y: YearPart) => `${label} ${y.year}${y.whole ? "" : ` (${r.d(y.from)} to ${r.d(y.to)})`}`;

/** At most this many meeting columns side by side; a year with more is split into parts. */
const MAX_GRID_COLS = 13;

function splitColumns<T>(items: T[]): T[][] {
  if (items.length <= MAX_GRID_COLS) return [items];
  const size = Math.ceil(items.length / Math.ceil(items.length / MAX_GRID_COLS));
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

const gridDay = (key: string) => format(parseDay(key), "d MMM");

/** Whole rupees without decimals, so a year's meetings fit across the page. */
const whole = (n: number) => (Math.abs(n) < EPS ? "-" : Math.abs(n - Math.round(n)) < EPS ? Math.round(n).toLocaleString("en-US") : money(n));

function contributionRegister(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const es = entriesInPeriod(books, p).filter((e) => e.kind === "contribution");
  const total = sumOf(es, (e) => e.amount);
  const contributors = new Set(es.map((e) => e.memberId)).size;
  r.kpis([
    { label: "Contributions received", value: amt(cur, total), tone: "good" },
    { label: "Receipts", value: String(es.length) },
    { label: "Contributing members", value: `${contributors} of ${books.members.filter((m) => m.joinDate <= p.to).length}` },
  ]);

  // Each member's attendance mark where it explains a cell: "L" on leave (asked the committee
  // beforehand), "O" out of station, "A" absent; keyed memberId|meetingId.
  const away = new Map<string, "L" | "O" | "A">();
  for (const mr of books.members) {
    for (const a of mr.source.attendance) if (a.meetingId && !a.present) away.set(`${mr.dbId}|${a.meetingId}`, a.outOfStation ? "O" : a.onLeave ? "L" : "A");
  }

  const first = [es[0]?.date, books.meetings[0]?.date].filter((d): d is string => !!d).sort()[0] ?? null;
  let shown = 0;
  for (const y of periodYears(p, first)) {
    const held = books.meetings.filter((m) => m.date >= y.from && m.date <= y.to);
    const received = es.filter((e) => e.date >= y.from && e.date <= y.to);
    if (!held.length && !received.length) continue;
    // Each receipt goes under the meeting it was received at; any other receipt goes under "Other".
    const atMeeting = new Set(held.map((m) => m.dbId));
    const cells = new Map<string, number>();
    let other = false;
    for (const e of received) {
      const col = e.meetingId && atMeeting.has(e.meetingId) ? e.meetingId : "other";
      if (col === "other") other = true;
      const k = `${e.memberId}|${col}`;
      cells.set(k, r2((cells.get(k) ?? 0) + e.amount));
    }
    const columns = [
      ...held.map((m) => ({ id: m.dbId, label: gridDay(m.date), date: m.date })),
      ...(other ? [{ id: "other", label: "Other", date: y.from }] : []),
    ];
    // books.members is in the order members are listed in (date of admission, then name).
    const members = books.members.filter((m) => m.joinDate <= y.to || received.some((e) => e.memberId === m.dbId));
    const cell = (memberId: string, col: string) => cells.get(`${memberId}|${col}`) ?? 0;
    const memberTotal = (memberId: string) => sumOf(received.filter((e) => e.memberId === memberId), (e) => e.amount);
    const columnTotal = (col: string) => sumOf(members, (m) => cell(m.dbId, col));

    if (shown++ > 0) r.newPage();
    r.heading(yearTitle(r, "Contributions", y));
    const parts = splitColumns(columns);
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      if (parts.length > 1) r.subheading(`Part ${i + 1} of ${parts.length}`);
      const colW = Math.min(22, (r.cw - 46 - 26) / Math.max(1, part.length));
      r.table({
        head: ["Member", ...part.map((c) => c.label), ...(last ? [`Total (${cur})`] : [])],
        align: ["l", ...part.map((): Align => "r"), ...(last ? (["r"] as Align[]) : [])],
        widths: ["auto", ...part.map(() => colW), ...(last ? [26] : [])],
        fontSize: 7,
        compact: true,
        body: members.map((m) => [
          m.name,
          ...part.map((c) => {
            const v = cell(m.dbId, c.id);
            // "(L)" on leave, "(O)" out of station or "(A)" absent at that meeting, after the amount or alone.
            const mark = away.get(`${m.dbId}|${c.id}`);
            if (mark) return v > EPS ? `${whole(v)} (${mark})` : `(${mark})`;
            // Blank: not yet a member at that meeting; "-": a member who paid nothing there.
            return v > EPS ? whole(v) : c.id !== "other" && c.date < m.joinDate ? "" : "-";
          }),
          ...(last ? [{ content: whole(memberTotal(m.dbId)), styles: { fontStyle: "bold" as const } }] : []),
        ]),
        foot: [["Total", ...part.map((c) => whole(columnTotal(c.id))), ...(last ? [whole(sumOf(received, (e) => e.amount))] : [])]],
        empty: "No members recorded.",
      });
    });
  }
  if (!shown) {
    r.table({ head: ["Member", `Amount (${cur})`], align: ["l", "r"], body: [], empty: "No contributions were received in the selected period." });
  }

  // Over several years, each member's total for the whole period.
  if (shown > 1) {
    r.newPage();
    r.heading("Summary by member for the period");
    const rows = books.members
      .filter((m) => m.joinDate <= p.to)
      .map((m) => {
        const mine = es.filter((e) => e.memberId === m.dbId);
        return { m, count: mine.length, amount: sumOf(mine, (e) => e.amount) };
      });
    r.table({
      head: ["Member", "Receipts", `Amount (${cur})`, "% of total"],
      align: ["l", "r", "r", "r"],
      widths: ["auto", 24, 36, 26],
      body: rows.map((x) => [x.m.name, x.count ? String(x.count) : "-", money(x.amount), pct(total > 0 ? x.amount / total : null, 1)]),
      foot: [["Total", String(es.length), money(total), total > 0 ? "100.0%" : "-"]],
      empty: "No members recorded.",
    });
  }
  r.note("Each column is a meeting and shows what each member paid at it. (L) means the member was on leave at that meeting: they asked the committee beforehand, so they are excused, and any amount beside it is savings they sent. (O) means the member was out of station: never counted as an absence, and any amount beside it is savings they sent. (A) means the member was absent, which carries an absence charge. \"-\" means a member paid nothing at that meeting; a blank cell means they had not yet joined. \"Other\" is money received outside a meeting. Every receipt, with its voucher number, is listed in the Cash Book.");
}

function reserveLedger(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const open = openingDate(p);
  const opening = books.balancesAt(open).reserve;
  const es = entriesInPeriod(books, p).filter((e) => e.kind === "donation" || e.kind === "registration_fee" || e.kind === "documentation_fee" || e.kind === "membership_charge" || e.kind === "expense" || e.kind === "profit_reserve");
  const category = (e: LedgerEntry) =>
    e.kind === "donation" ? "Donation" : e.kind === "registration_fee" ? "Registration fee" : e.kind === "documentation_fee" ? "Documentation fee" : e.kind === "membership_charge" ? "Leaving charge" : e.kind === "expense" ? "Expense" : "Profit share";
  const particulars = (e: LedgerEntry) =>
    e.kind === "profit_reserve"
      ? e.particulars
      : e.kind === "registration_fee"
        ? `Registration fee - ${e.memberName ?? "a member"}`
        : e.kind === "documentation_fee"
        ? `${e.particulars} - ${e.memberName ?? "a member"}`
        : e.kind === "membership_charge"
          ? `Leaving charge - ${e.memberName ?? "a member"}${e.detail ? ` (${e.detail})` : ""}`
          : e.detail || KIND_LABELS[e.kind];
  let bal = opening;
  const body: RowInput[] = [bfRow(7, open ? "Balance brought forward" : "Opening balance (inception)", r.d(p.from ?? es[0]?.date ?? p.to), opening, 6)];
  for (const e of es) {
    const add = e.kind === "expense" ? 0 : e.amount;
    const ded = e.kind === "expense" ? e.amount : 0;
    bal = r2(bal + add - ded);
    body.push([r.d(e.date), e.voucher, particulars(e), category(e), money(add), money(ded), money(bal)]);
  }
  const donations = sumOf(es.filter((e) => e.kind === "donation"), (e) => e.amount);
  const fees = sumOf(es.filter((e) => e.kind === "registration_fee"), (e) => e.amount);
  const leaving = sumOf(es.filter((e) => e.kind === "membership_charge"), (e) => e.amount);
  const documentation = sumOf(es.filter((e) => e.kind === "documentation_fee"), (e) => e.amount);
  const fromMembers = r2(fees + documentation + leaving);
  const allocations = sumOf(es.filter((e) => e.kind === "profit_reserve"), (e) => e.amount);
  const expenses = sumOf(es.filter((e) => e.kind === "expense"), (e) => e.amount);
  r.kpis([
    { label: "Opening balance", value: amt(cur, opening) },
    // Five tiles fit their figures across the page, so members' fees and leaving charges share
    // the donations tile.
    fromMembers > EPS
      ? { label: "Donations & fees", value: amt(cur, r2(donations + fromMembers)), sub: `incl. fees ${amt(cur, fromMembers)}`, tone: "good" as const }
      : { label: "Donations", value: amt(cur, donations), tone: "good" as const },
    { label: "Profit share", value: amt(cur, allocations), tone: "good" },
    { label: "Expenses", value: amt(cur, expenses), tone: "bad" },
    { label: "Closing balance", value: amt(cur, bal) },
  ]);
  r.table({
    head: ["Date", "Voucher", "Particulars", "Category", "Additions", "Deductions", "Balance"],
    align: ["l", "l", "l", "l", "r", "r", "r"],
    widths: [18, 19, "auto", 22, 23, 23, 25],
    fontSize: 7.5,
    body,
    foot: [["", "", "Totals / balance carried forward", "", money(r2(donations + fromMembers + allocations)), money(expenses), money(bal)]],
  });
  r.heading("Fund movement summary");
  r.statement(
    [
      { t: "item", label: open ? `Balance as at ${r.d(open)}` : "Balance at inception", v: [opening] },
      { t: "item", label: "Add: donations received", v: [donations] },
      ...(fees > EPS ? [{ t: "item" as const, label: "Add: registration fees from new members", v: [fees] }] : []),
      ...(documentation > EPS ? [{ t: "item" as const, label: "Add: documentation fees on loans issued", v: [documentation] }] : []),
      ...(leaving > EPS ? [{ t: "item" as const, label: "Add: leaving charges from members who left", v: [leaving] }] : []),
      { t: "item", label: "Add: share of bank profit", v: [allocations] },
      { t: "item", label: "Less: expenses charged to the fund", v: [-expenses] },
      { t: "total", label: `Balance as at ${r.d(p.to)}`, v: [bal] },
    ],
    [cur],
  );
  r.ensure(52);
  r.note("The reserve fund is a restricted fund. Donations, the registration fees new members pay on joining, the documentation fees borrowers pay when a loan is issued, the leaving charges taken from the savings of members who leave, and profit allocations are credited to it; expenses may be charged only with the approval of the Executive Committee. The reserve's share of each year's profit is credited by journal voucher (JV) when the profit is distributed at the AGM.");
  r.signatures(["Prepared by - Treasurer", "Approved by - President"]);
}

function profitDistribution(r: Report, books: Books, distributionId?: string) {
  const cur = r.ctx.currency;
  const dists = books.distributions;
  if (!dists.length) throw new Error("No profit distributions have been recorded yet");
  const d = (distributionId && dists.find((x) => x.id === distributionId)) || dists[dists.length - 1];
  if (d.profitYear) return yearEndStatement(r, books, d);
  const bankProfit = r2(Number(d.totalProfit) || 0);
  const reserveShare = r2(Number(d.reserveAllocation) || 0);
  const membersShare = r2(bankProfit - reserveShare);
  const credited = sumOf(d.memberAllocations, (a) => a.amount);
  const leftOver = r2(membersShare - credited);
  const basis = books.distributionBasis(d.id);

  const rows = d.memberAllocations
    .map((a) => {
      const mr = books.memberById.get(a.memberId);
      const contributed = basis ? basis.byMember.get(a.memberId) ?? 0 : null;
      const share = basis ? (contributed ?? 0) / basis.total : credited > 0 ? a.amount / credited : 0;
      return { memberId: a.memberId, name: mr?.name ?? a.memberName, contributed, share, amount: r2(Number(a.amount) || 0) };
    })
    .sort((x, y) => books.memberOrder(x.memberId, y.memberId));

  r.infoGrid([
    ["Source of profit", "Annual bank profit"],
    ["Date of distribution", r.d(d.date.slice(0, 10))],
    ["Reference no.", d.voucher],
  ]);
  r.kpis([
    { label: "Bank profit received", value: amt(cur, bankProfit) },
    { label: `To reserve fund (${pctText(shareOf(d))})`, value: amt(cur, reserveShare) },
    { label: `Shared among members (${pctText(100 - shareOf(d))})`, value: amt(cur, membersShare), sub: `${rows.length} members`, tone: "good" },
  ]);

  r.heading("How each member's share is worked out");
  r.paragraph(
    `The members' share of ${amt(cur, membersShare)} is divided in proportion to each member's total contributions${basis ? ` (${amt(cur, basis.total)} contributed by all members)` : ""}. The more a member has contributed, the larger their share.`,
    { size: 8.6 },
  );
  
  r.heading("Share of each member");
  r.table({
    head: basis
      ? ["Member", `Total contributions (${cur})`, "Share", `Profit share (${cur})`]
      : ["Member", "Share", `Profit share (${cur})`],
    align: basis ? ["l", "r", "r", "r"] : ["l", "r", "r"],
    widths: basis ? ["auto", 44, 24, 40] : ["auto", 26, 40],
    fontSize: 8.4,
    body: rows.map((x) => (basis ? [x.name, money(x.contributed ?? 0), pct(x.share), money(x.amount)] : [x.name, pct(x.share), money(x.amount)])),
    foot: [
      basis
        ? [`Total (${rows.length} members)`, money(basis.total), "100.00%", money(credited)]
        : [`Total (${rows.length} members)`, "100.00%", money(credited)],
    ],
    empty: "No member shares were recorded for this distribution.",
  });
  if (!basis && rows.length) {
    r.note("The contribution totals used for this distribution no longer match the current records (contributions may have been changed since), so only each member's share is shown.");
  }

  if (Math.abs(leftOver) >= EPS) {
    r.note(
      leftOver > 0
        ? `Shares are rounded to the nearest paisa, so ${amt(cur, leftOver)} of the members' share is left over and stays with the organisation.`
        : `Shares are rounded to the nearest paisa, so members received ${amt(cur, -leftOver)} more than the members' share in total.`,
    );
  }

  r.signatures(["Prepared by - Treasurer", "Approved by - President"], "Approved for distribution by the Executive Committee.");
}

/** Statement of an annual (AGM) distribution: how the year's profit is made up and each member's dividend. */
function yearEndStatement(r: Report, books: Books, d: Books["distributions"][number]) {
  const cur = r.ctx.currency;
  const year = d.profitYear as number;
  const bank = r2(Number(d.bankProfit) || 0);
  const interest = r2(Number(d.loanInterest) || 0);
  const penalties = r2(Number(d.loanPenalties) || 0);
  const total = r2(Number(d.totalProfit) || 0);
  const reserve = r2(Number(d.reserveAllocation) || 0);
  const pool = r2(total - reserve);
  const absence = r2(Number(d.absencePenalties) || 0);
  const leaverCharges = r2(Number(d.leaverCharges) || 0);
  // The bank's SMS alert and cheque-book charges for the year, taken off before the split; a total below
  // 0 (charges beyond the rest of the profit) is paid by the reserve fund.
  const bankCharges = r2(Number(d.bankCharges) || 0);
  const shortfall = total < -EPS;
  const chargeEntries = books.entries.filter((e) => e.kind === "account_charge" && e.particulars.endsWith(`off the ${year} profit`));
  const leavers = books.entries.filter((e) => e.kind === "leaving_charge" && e.date.startsWith(`${year}-`));
  const reservePct = total > 0 ? Math.round((reserve / total) * 1000) / 10 : 0;
  const fine = r2(Number(d.absenceFine ?? r.ctx.absenceFine) || 0);
  const rows = d.memberAllocations
    .map((a) => {
      const mr = books.memberById.get(a.memberId);
      const taken = r2(Number(a.absencePenalty) || 0);
      const absences = Number(a.absences) || 0;
      return {
        memberId: a.memberId,
        name: mr?.name ?? a.memberName,
        savings: r2(Number(a.savingsBasis) || 0),
        ratio: Number(a.ratio) || 0,
        dividend: dividendOf(a),
        absences,
        taken,
        // Only distributions saved before 07/12/2026, when a charge was never more than the share.
        waived: r2(Math.max(0, absences * fine - taken)),
      };
    })
    .sort((x, y) => books.memberOrder(x.memberId, y.memberId));
  const dividends = sumOf(rows, (x) => x.dividend);
  const charged = rows.filter((x) => x.taken > EPS).length;
  const totalSavings = sumOf(rows, (x) => x.savings);
  const waived = sumOf(rows, (x) => x.waived);

  r.infoGrid([
    ["Profit for the year", String(year)],
    ["Date of distribution", r.d(String(d.date).slice(0, 10))],
    ["Reference no.", d.voucher],
  ]);
  r.kpis([
    { label: "Total profit", value: amt(cur, total) },
    shortfall
      ? { label: "Paid by the reserve fund", value: amt(cur, -reserve), tone: "bad" as const }
      : { label: `To reserve fund (${pctText(reservePct)})`, value: amt(cur, reserve) },
    { label: "Dividends to members", value: amt(cur, dividends), sub: `${rows.length} members`, tone: "good" },
  ]);

  r.heading("How the year's profit is made up");
  r.statement(
    [
      { t: "item", label: `Bank profit for ${year}`, v: [bank] },
      ...(bankCharges > EPS ? [{ t: "item" as const, label: `Less: bank charges for ${year} (SMS alerts, cheque books, other)`, v: [-bankCharges] }] : []),
      { t: "item", label: `Loan interest collected in ${year} (loans repaid in full)`, v: [interest] },
      { t: "item", label: `Late penalties collected in ${year}`, v: [penalties] },
      { t: "item", label: `Absence charges for ${year} (taken from members' savings)`, v: [absence] },
      ...(leaverCharges > EPS ? [{ t: "item" as const, label: `Absence charges of members who left in ${year} (taken when they left)`, v: [leaverCharges] }] : []),
      { t: "sub", label: "Total profit", v: [total] },
      shortfall
        ? { t: "item" as const, label: "Add: bank charges beyond the profit, paid by the reserve fund", v: [-reserve] }
        : { t: "item" as const, label: `Less: reserve fund (${pctText(reservePct)})`, v: [-reserve] },
      { t: "total", label: shortfall ? "Dividends credited to members' savings" : `Dividends credited to members' savings (${pctText(100 - reservePct)})`, v: [dividends] },
    ],
    [cur],
  );
  if (bankCharges > EPS) {
    r.note(
      `The bank's charges on the account for ${year} come off its profit before it is shared${chargeEntries.length ? `: ${chargeEntries.map((e) => `${e.particulars.replace(/ - taken by the bank, off the \d+ profit$/, "").replace(/^[CM](?=[a-z])/, (x) => x.toLowerCase())} ${amt(cur, e.amount)} taken on ${r.d(e.date)}`).join("; ")}` : ""}.${shortfall ? ` They were more than the rest of the ${year} profit, so the reserve fund paid the difference and there are no dividends.` : ""}`,
    );
  }
  if (leaverCharges > EPS) {
    // Leaving on 31 December completes the year, so those members share in it (user, 14/12/2026).
    const completed = leavers.filter((e) => e.date === `${year}-12-31`).map((e) => e.memberName);
    const share = !completed.length
      ? `They have no share in the ${year} profit.`
      : completed.length === leavers.length
        ? `Having left on 31 December, they completed the year and share in its profit, on their savings that day before they were paid out.`
        : `${completed.join(", ")} left on 31 December, completed the year and ${completed.length === 1 ? "shares" : "share"} in its profit; the others have no share in it.`;
    r.note(`Members who left MSO in ${year} were charged for their absences that year when they left: ${leavers.map((e) => `${e.memberName} ${amt(cur, e.amount)} on ${r.d(e.date)}`).join("; ")}. ${share}`);
  }
  if (absence > EPS) {
    r.note(`On the same day, ${amt(cur, absence)} of absence charges was taken from the savings of the ${charged} member${charged === 1 ? "" : "s"} marked absent in ${year}. The charges come out of the members' own savings, not out of their dividends.`);
  }

  r.heading("How each member's dividend is worked out");
  r.paragraph(
    `The members' ${amt(cur, pool)} is divided in proportion to each member's savings on 31/12/${year} (${amt(cur, totalSavings)} in all), and each member's dividend is credited to their savings in full. An absence charge of ${amt(cur, fine)} for each meeting a member was marked absent at during ${year} is taken from their savings at the same time. The charges are part of the year's total profit above.`,
    { size: 8.6 },
  );
  r.table({
    head: ["Member", `Savings 31/12/${year} (${cur})`, "Share", `Dividend (${cur})`, "Absences", `Absence charge from savings (${cur})`],
    align: ["l", "r", "r", "r", "r", "r"],
    widths: ["auto", 31, 16, 28, 18, 34],
    fontSize: 7.8,
    body: rows.map((x) => [x.name, money(x.savings), pct(x.ratio), money(x.dividend), x.absences ? String(x.absences) : "-", money(x.taken)]),
    foot: [[`Total (${rows.length} members)`, money(totalSavings), "100.00%", money(dividends), String(rows.reduce((s, x) => s + x.absences, 0)), money(absence)]],
    empty: "No member shares were recorded for this distribution.",
  });
  if (waived > EPS) {
    r.note(`${amt(cur, waived)} of absence charges was waived: when this distribution was made, a charge was never more than the member's share.`);
  }
  r.signatures(["Prepared by - Treasurer", "Approved by - President"], "Approved for distribution at the Annual General Meeting.");
}

function meetingsRegister(r: Report, books: Books, p: ReportPeriod) {
  const cur = r.ctx.currency;
  const inP = (d: string) => (p.from === null || d >= p.from) && d <= p.to;
  const meetings = books.meetings.filter((m) => inP(m.date));
  const recorded = meetings.filter((m) => m.recorded);
  const totPresent = recorded.reduce((s, m) => s + m.present, 0);
  const totMarked = recorded.reduce((s, m) => s + m.present + m.absent, 0);
  r.kpis([
    { label: "Meetings held", value: String(meetings.length), sub: `${recorded.length} with attendance recorded` },
    { label: "Average attendance", value: pct(totMarked ? totPresent / totMarked : null, 0) },
    { label: "Collected at meetings", value: amt(cur, sumOf(meetings, (m) => m.collections)), tone: "good" },
  ]);

  // Each member's mark at each meeting: P present, A absent, L on leave, O out of station.
  const marks = new Map<string, Map<string, Mark>>();
  for (const mr of books.members) {
    const mine = new Map<string, Mark>();
    for (const a of mr.source.attendance) if (a.meetingId) mine.set(a.meetingId, a.present ? "P" : a.outOfStation ? "O" : a.onLeave ? "L" : "A");
    marks.set(mr.dbId, mine);
  }
  const markCell = (m: Mark | undefined): CellDef | string =>
    m === "A" ? { content: "A", styles: { textColor: C.bad, fontStyle: "bold" } }
      : m === "L" ? { content: "L", styles: { textColor: C.goldInk, fontStyle: "bold" } }
      : m === "O" ? { content: "O", styles: { textColor: C.navy, fontStyle: "bold" } }
      : m ?? "–";

  let shown = 0;
  for (const y of periodYears(p, meetings[0]?.date ?? null)) {
    const held = meetings.filter((m) => m.date >= y.from && m.date <= y.to);
    if (!held.length) continue;
    const marked = held.filter((m) => m.recorded);
    const yearTot = (pick: (m: (typeof held)[number]) => number) => marked.reduce((s, m) => s + pick(m), 0);

    if (shown++ > 0) r.newPage();
    r.heading(yearTitle(r, "Meetings", y));
    r.table({
      head: ["No.", "Date", "Agenda", "Decisions / resolutions", "Present", "Absent", "On leave", "Out", `Collections (${cur})`],
      align: ["r", "l", "l", "l", "r", "r", "r", "r", "r"],
      widths: [9, 20, 58, "auto", 15, 15, 15, 12, 28],
      fontSize: 7.4,
      body: held.map((m, i) => [
        String(i + 1),
        r.d(m.date),
        m.agenda || "-",
        m.decisions || "-",
        m.recorded ? String(m.present) : "n/r",
        m.recorded ? String(m.absent) : "n/r",
        m.recorded ? String(m.leave) : "n/r",
        m.recorded ? String(m.out) : "n/r",
        money(m.collections),
      ]),
      foot: [["", "", `${held.length} meetings`, "", String(yearTot((m) => m.present)), String(yearTot((m) => m.absent)), String(yearTot((m) => m.leave)), String(yearTot((m) => m.out)), money(sumOf(held, (m) => m.collections))]],
    });

    r.heading(yearTitle(r, "Attendance", y), 40);
    if (!marked.length) {
      r.note("Attendance was not recorded at this year's meetings.");
      continue;
    }
    const members = books.members.filter((m) => m.joinDate <= y.to && (!m.leftOn || m.leftOn >= y.from));
    const count = (memberId: string, mark: Mark) => marked.filter((mt) => marks.get(memberId)?.get(mt.dbId) === mark).length;
    const parts = splitColumns(marked);
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      if (parts.length > 1) r.subheading(`Part ${i + 1} of ${parts.length}`);
      const colW = Math.min(16, (r.cw - 46 - (last ? 54 : 0)) / Math.max(1, part.length));
      const yearRate = yearTot((m) => m.present + m.absent) ? yearTot((m) => m.present) / yearTot((m) => m.present + m.absent) : null;
      r.table({
        head: ["Member", ...part.map((mt) => gridDay(mt.date)), ...(last ? ["P", "A", "L", "O", "Attendance"] : [])],
        align: ["l", ...part.map((): Align => "c"), ...(last ? (["r", "r", "r", "r", "r"] as Align[]) : [])],
        widths: ["auto", ...part.map(() => colW), ...(last ? [9, 9, 9, 9, 18] : [])],
        fontSize: 7,
        compact: true,
        body: members.map((mr) => {
          const present = count(mr.dbId, "P");
          const absent = count(mr.dbId, "A");
          const rate = present + absent ? present / (present + absent) : null;
          return [
            mr.name,
            // Blank: not yet a member at that meeting; "–": a member not marked at it.
            ...part.map((mt) => (mt.date < mr.joinDate || (mr.leftOn && mt.date > mr.leftOn) ? "" : markCell(marks.get(mr.dbId)?.get(mt.dbId)))),
            ...(last
              ? [String(present), String(absent), String(count(mr.dbId, "L")), String(count(mr.dbId, "O")), { content: pct(rate, 0), styles: { fontStyle: "bold" as const, textColor: (rate ?? 1) < 0.5 ? C.bad : C.ink } }]
              : []),
          ];
        }),
        foot: [[
          "Present",
          ...part.map((mt) => String(mt.present)),
          ...(last ? [String(yearTot((m) => m.present)), String(yearTot((m) => m.absent)), String(yearTot((m) => m.leave)), String(yearTot((m) => m.out)), pct(yearRate, 0)] : []),
        ]],
        doubleRule: false,
        empty: "No members recorded.",
      });
    });
  }
  if (!shown) {
    r.table({ head: ["Date", "Agenda"], align: ["l", "l"], body: [], empty: "No meetings were held in the selected period." });
  }

  // Over several years, each member's attendance for the whole period.
  if (shown > 1) {
    r.newPage();
    r.heading("Attendance by member for the period");
    r.table({
      head: ["Member", "Eligible", "Present", "Absent", "On leave", "Out", "Attendance"],
      align: ["l", "r", "r", "r", "r", "r", "r"],
      widths: ["auto", 28, 22, 22, 22, 22, 26],
      body: books
        .attendanceSummary(p)
        .filter((s) => s.eligible > 0)
        .sort((a, b) => books.memberOrder(a.member.dbId, b.member.dbId))
        .map((s) => [
          s.member.name,
          String(s.eligible),
          String(s.present),
          String(s.absent),
          String(s.leave),
          String(s.out),
          { content: pct(s.rate, 0), styles: { fontStyle: "bold", textColor: (s.rate ?? 1) < 0.5 ? C.bad : C.ink } },
        ]),
      doubleRule: false,
      empty: "No attendance was recorded in the selected period.",
    });
  }
  r.note("P present, A absent, L on leave, O out of station. A member on leave asked the committee beforehand and is excused; a member out of station was away from the city and is never counted as absent. In both cases there is no absence charge and those meetings are left out of their attendance. \"–\" means a member was not marked at that meeting; a blank cell means they had not yet joined. n/r = attendance not recorded; such meetings are left out of the attendance grid. Collections are contributions linked to the meeting at which they were received. A member who left MSO has blank cells after the day they left.");
}

type Mark = "P" | "A" | "L" | "O";

// ───────────────────────── Public API ─────────────────────────

const META: Record<ReportKind, { code: string; title: string; stem: string; landscape?: boolean; confidential?: boolean; asAt?: boolean }> = {
  "financial-statements": { code: "FS", title: "Financial Statements", stem: "Financial_Statements" },
  "trial-balance": { code: "TB", title: "Trial Balance", stem: "Trial_Balance", asAt: true },
  "cash-book": { code: "CB", title: "Cash Book", stem: "Cash_Book", landscape: true },
  "member-statement": { code: "MS", title: "Member Account Statement", stem: "Member_Statement", confidential: true },
  "member-register": { code: "RM", title: "Register of Members", stem: "Register_of_Members", landscape: true, confidential: true, asAt: true },
  "loan-portfolio": { code: "LP", title: "Loan Portfolio Report", stem: "Loan_Portfolio", landscape: true, asAt: true },
  "loan-statement": { code: "LS", title: "Loan Account Statement", stem: "Loan_Statement", confidential: true, asAt: true },
  "active-loans": { code: "AL", title: "Active Loans Report", stem: "Active_Loans", landscape: true, asAt: true },
  "paid-loans": { code: "PL", title: "Paid Loans Report", stem: "Paid_Loans", landscape: true },
  "contribution-register": { code: "CR", title: "Contribution Register", stem: "Contribution_Register", landscape: true },
  "reserve-ledger": { code: "RF", title: "Reserve Fund Ledger", stem: "Reserve_Fund_Ledger" },
  "profit-distribution": { code: "PD", title: "Profit Distribution Statement", stem: "Profit_Distribution" },
  "meetings-register": { code: "MR", title: "Meetings and Attendance Register", stem: "Meetings_Register", landscape: true },
};

export const reportTitle = (kind: ReportKind) => META[kind].title;

/** Builds a report without saving it (used by the download action and for previews/tests). */
export async function buildReport(books: Books, req: ReportRequest, settings: ReportSettings, now = new Date()): Promise<{ doc: jsPDF; filename: string; subtitle: string }> {
  const meta = META[req.kind];
  if (!meta) throw new Error("Invalid report type");
  const ctx: ReportContext = {
    orgName: resolveOrgName(settings.organizationName),
    dateFormat: settings.dateFormat || "dd/MM/yyyy",
    timeFormat: settings.timeFormat || "12",
    absenceFine: settings.absencePenaltyPerMeeting ?? 250,
    registersAbsenceFine:
      books.openingProfit && Object.keys(books.openingProfit.absences ?? {}).length > 0
        ? { year: books.openingProfit.year, fine: registersAbsenceFine(books.openingProfit) }
        : null,
    currency: settings.currency || "PKR",
    logo: await loadLogo(),
    generatedAt: now,
  };
  const p = req.period;
  const d: Fmt = (k) => fmtDay(k, ctx.dateFormat);

  let subtitle = meta.asAt ? `As at ${d(p.to)}` : periodSubtitle(d, p);
  let tag = meta.asAt ? `as_at_${p.to}` : p.from ? `${p.from}_to_${p.to}` : `to_${p.to}`;
  if (req.kind === "trial-balance") subtitle = `As at ${d(p.to)}  |  Income and expenses: ${rangeText(d, p)}`;
  if (req.kind === "member-statement") {
    const m = req.memberId ? books.memberById.get(req.memberId) : undefined;
    if (!m) throw new Error("Please select a member");
    subtitle = `${m.name}  |  ${subtitle}`;
    tag = `${slug(m.name)}_${tag}`;
  }
  if (req.kind === "loan-statement") {
    const l = req.loanId ? books.loanById.get(req.loanId) : undefined;
    if (!l) throw new Error("Please select a loan");
    subtitle = `${l.loanNo}  |  ${l.memberName}  |  As at ${d(p.to < l.date ? l.date : p.to)}`;
    tag = `${l.loanNo}_${slug(l.memberName)}_as_at_${p.to}`;
  }
  if (req.kind === "profit-distribution") {
    const dist = (req.distributionId && books.distributions.find((x) => x.id === req.distributionId)) || books.distributions[books.distributions.length - 1];
    if (!dist) throw new Error("No profit distributions have been recorded yet");
    subtitle = dist.profitYear
      ? `Profit for ${dist.profitYear}, distributed at the AGM on ${d(dist.date.slice(0, 10))}  |  Ref. ${dist.voucher}`
      : `Bank profit distributed on ${d(dist.date.slice(0, 10))}  |  Ref. ${dist.voucher}`;
    tag = dist.profitYear ? `${dist.profitYear}_${dist.voucher}` : `${dist.date.slice(0, 4)}_${dist.voucher}`;
  }

  const r = new Report({ code: meta.code, title: meta.title, subtitle, landscape: meta.landscape, confidential: meta.confidential }, ctx);
  switch (req.kind) {
    case "financial-statements":
      financialStatements(r, books, p);
      break;
    case "trial-balance":
      trialBalance(r, books, p);
      break;
    case "cash-book":
      cashBook(r, books, p);
      break;
    case "member-statement":
      memberStatement(r, books, p, req.memberId!);
      break;
    case "member-register":
      memberRegister(r, books, p);
      break;
    case "loan-portfolio":
      loanPortfolio(r, books, p);
      break;
    case "loan-statement":
      loanStatement(r, books, p, req.loanId!);
      break;
    case "active-loans":
      activeLoans(r, books, p);
      break;
    case "paid-loans":
      paidLoans(r, books, p);
      break;
    case "contribution-register":
      contributionRegister(r, books, p);
      break;
    case "reserve-ledger":
      reserveLedger(r, books, p);
      break;
    case "profit-distribution":
      profitDistribution(r, books, req.distributionId);
      break;
    case "meetings-register":
      meetingsRegister(r, books, p);
      break;
  }
  return { doc: r.finalize(), filename: `MSO_${meta.stem}_${tag}.pdf`, subtitle };
}
