---
name: MSO
description: The offline savings and loan register of Mogh Students Organization, redesigned on 2026-12-08 as "MSO Ledger, a modern Bahi-Khata": flat, crisp ledger sheets with hairline rules on a cool slate ground, in the MSO seal's navy and sun gold.
colors:
  seal-navy: "#244272"
  seal-navy-dark-text: "#ABC7FF"
  seal-gold: "#E79B28"
  background: "#F4F6FA"
  background-dark: "#031427"
  sheet: "#FFFFFF"
  sheet-dark: "#0B1C30"
  wash: "#EFF4FF"
  wash-dark: "#102034"
  field: "#F8F9FF"
  field-dark: "#031427"
  ink: "#0B1C30"
  ink-dark: "#D3E4FE"
  muted-ink: "#43474F"
  muted-ink-dark: "#C4C6D0"
  hairline: "#C4C6D0"
  hairline-dark: "#2D3B4E"
  success: "#15803D"
  success-soft: "#DCFCE7"
  success-soft-ink: "#14532D"
  warning: "#B45309"
  warning-soft: "#FEF3C7"
  warning-soft-ink: "#78350F"
  danger: "#BE123C"
  danger-soft: "#FFE4E6"
  danger-soft-ink: "#881337"
typography:
  display-lg: { fontFamily: "Hanken Grotesk", fontSize: "36px", fontWeight: 700, lineHeight: "42px", letterSpacing: "-0.5px" }
  headline-lg: { fontFamily: "Hanken Grotesk", fontSize: "24px", fontWeight: 700, lineHeight: "30px", letterSpacing: "-0.25px" }
  headline-md: { fontFamily: "Hanken Grotesk", fontSize: "18px", fontWeight: 600, lineHeight: "24px" }
  title-md: { fontFamily: "Hanken Grotesk", fontSize: "15px", fontWeight: 600, lineHeight: "20px" }
  body-md: { fontFamily: "Encode Sans", fontSize: "13px", fontWeight: 400, lineHeight: "19px" }
  body-sm: { fontFamily: "Encode Sans", fontSize: "12px", fontWeight: 400, lineHeight: "16px" }
  label-lg: { fontFamily: "Encode Sans", fontSize: "13px", fontWeight: 600, lineHeight: "18px", letterSpacing: "0.1px" }
  label-sm: { fontFamily: "Encode Sans", fontSize: "11px", fontWeight: 600, lineHeight: "15px", letterSpacing: "0.2px" }
  mono-sm: { fontFamily: "Source Code Pro", fontSize: "12px", fontWeight: 500, lineHeight: "16px" }
rounded:
  control: "4px"
  sheet: "6px"
  large: "12px"
spacing:
  page: "24px"
  gap: "16px"
  sidebar: "228px"
  header: "52px"
---

# Design System: MSO Ledger

## Overview

On 2026-12-08 the user supplied a set of Google Stitch mockups ("MSO Ledger — Modern Bahi-Khata", 13 screens and 2 dialogs, with their own design-system note) and asked for the whole app, including the screens and dialogs the mockups don't show, to be redesigned to match. It replaced the soft-UI (neumorphism) Bahi-Khata of 2026-11-30.

MSO Ledger is still the treasurer's account book, but plain and modern: pure white sheets on a cool slate ground (deep navy-slate sheets on a near-black navy ground in dark mode), 1px hairline rules, tabular figures in ruled money columns, and a 3px seal-navy "binding" along the top edge of the main ledger panels. The personality is dependable, plain-spoken and transparent: every rupee lines up so it can be checked against the bank statement and the paper registers.

What it turns down: neumorphic light and shade, glass and backdrop blur, gradient hero numbers, parchment or handwriting costume.

## Colours

All colours are CSS custom properties in `src/index.css` with light and dark values, exposed as Tailwind colours in `tailwind.config.ts`.

- **Seal navy** (#244272, `primary`, `seal`, `binding`): the one action colour (primary buttons, links, focus rings, icons), the open nav row (a solid navy fill with white text, `bg-seal`), the selected segment of a segmented control and the 3px binding. In dark mode text and buttons use the light seal blue #ABC7FF with dark text on it; the binding and the open nav row stay seal navy.
- **Seal gold** (#E79B28, `accent`, `seal-gold`): attention only, as a border or wash: the backup reminder strip, the unsaved-changes save bar. Never small text.
- **Money meaning** (never decoration): **green** `success` for money in, paid, present, dividends; **amber** `warning` for pending, on leave, "in 5 days", previews; **rose** `destructive` for overdue, defaulted, absent, charges, loss and destructive actions. Each has a `-soft` tint and `-soft-foreground` ink for chips and tinted rows. `secondary` is kept as an alias of green for older markup.
- **Neutrals**: `background` (slate ground), `card` (white sheet), `muted` / `ledger-wash` (#EFF4FF: table heads, year bars, dialog footers, tinted boxes), `field` (inside inputs), `border` (hairline #C4C6D0), `ledger-rule` (row rules), `ledger-zebra` (every other row), `foreground` (navy-black ink) and `muted-foreground`.

## Typography

Bundled from `@fontsource` (imported in `src/main.tsx`) so the app looks the same offline; no web-font links.
- **Hanken Grotesk** (600, 700): every `h1`–`h3`, panel and dialog titles, and headline figures (`font-headline`).
- **Encode Sans** (400–700): everything else; body text is 13px.
- **Source Code Pro** (500, `font-mono`): CNIC, phone and cheque numbers, the signed-in username, template fields.

The mockups' named sizes are Tailwind font sizes that carry their weight: `text-display-lg` (the Total Budget figure), `text-headline-lg` (page titles, slip figures), `text-headline-md` (panel and dialog titles), `text-title-md`, `text-body-md`, `text-body-sm`, `text-label-lg` (buttons, names in tables), `text-label-sm` (11px: field labels, uppercase column heads and slip captions, chips) and `text-mono-sm`. `cn()` (`src/lib/utils.ts`) is taught these names so tailwind-merge doesn't drop them as colours. Every amount, count and date-as-number uses tabular figures (`.figure` or `tabular-nums`).

## Layout

A 228px sidebar (collapsible) and a sticky 52px header over a page padded 24px, content up to 1360px wide, blocks 16px apart.
- **Sidebar** (`src/components/Layout.tsx`): white, with a hairline. The brand row (the 32px seal, "MSO", "Mogh Students Organisation") on the header's line; three labelled groups (Home; Record entries, set in a tinted bordered box with navy icons and semibold names; Reports & settings in regular weight with grey icons); the open page as a solid seal-navy row; a footer line "Local ledger · Est. 2008".
- **Header**: the sidebar toggle and the member search on the left; the theme switch, the seal with the signed-in name and username, the Login details key and Logout on the right, all as 32px hairline buttons.
- **Page head**: the title (`text-headline-lg`), a description line ending in "· Amounts in PKR" (`AmountsNote`, small navy label text), actions on the right (outline buttons, then the one primary), closed by a 2px hairline (`.ledger-head`).

## Elevation

Flat: tonal layers and 1px hairlines, no light and shade. Only what floats over the page (menus, popovers, the member search results, dialogs, toasts) casts one crisp shadow, `0 8px 24px -4px rgb(11 28 48 / 0.14)`. Behind a dialog the page is dimmed with the ink at 55% (no blur). The old soft-UI shadow utilities (`shadow-xs`, `shadow-sm`, `shadow-inner`, `shadow-press`, `shadow-bar`) still exist so older markup compiles, but they draw nothing.

## Shapes

4px corners on controls (buttons, inputs, chips, segmented controls: `rounded-sm`, `rounded-md`), 6px on sheets, tables and dialogs (`rounded`, `rounded-lg`), 12px only for a rare large surface; full rounding only for the round seal and status dots. The binding: a 3px seal-navy top edge (`.ledger-sheet`) on the main ledger panels and on every dialog.

## Components

- **Buttons** (`ui/button.tsx`): `default` navy fill; `outline` white with a hairline (most page actions, PDF buttons, Cancel); `danger` rose outline (destructive actions inside a page: Leaves MSO, Clear all, Mark as Defaulted); `destructive` rose fill (the confirm in a destructive dialog); `secondary` green fill; `ghost`; `link`. 32px tall (`sm` 28px). WhatsApp actions are outline buttons with green text.
- **Chips** (`ui/badge.tsx`): 4px tinted chips in sentence case, 11px semibold: `default` navy, `success`, `warning`, `destructive`, `muted`, and the dashed `outline` for provisional states ("Preview, not saved"). Attendance marks: Present green, Absent rose, On leave amber, Out of station grey (`AwayTag`).
- **Summary slip** (`StatCard`): white, hairline, 6px; an 11px uppercase caption with its 18px icon on the right, the figure in Hanken Grotesk 24px, an optional note. `tone="danger"` tints the whole slip rose (overdue); `tone="binding"` adds the navy edge.
- **Ledger table** (`ui/table.tsx`, `.ledger-table` in index.css): the head on the wash with 11px uppercase muted column heads and a 2px hairline under it; hairline row rules; every other row tinted; money columns (`num`) right-aligned tabular figures with a hairline on their left; totals (`TableFooter` or `.ledger-total`) on the wash in semibold with an ink rule above and a 2px ink rule below; overdue rows tinted rose.
- **Year groups** (`YearGroups`): each year a bar on the wash, "2026 (Open year)" with its figures on the right; closed (distributed) years folded, open years expanded; a click flips either.
- **Fields**: 32px, 4px corners, a hairline on the `field` fill, the label above in 11px semibold; focus turns the hairline navy with a 1px navy ring. Optional groups of fields sit in a tinted bordered box.
- **Tabs** (`ui/tabs.tsx`): underline tabs; the open one has a 2px navy underline and navy text.
- **Segmented control**: a hairline box of 4px segments; the chosen one filled (attendance marks in their meaning colours, Open years / All years in seal navy via `ui/toggle.tsx`).
- **Dialogs**: white, navy binding, 32px bordered close button; a header (title and one-line description), a scrolling body padded 20px, and a footer on the wash with a note on the left and Cancel / the action on the right. Large dialogs (Add New Meeting, Member Details, Meeting Details, Loan Account) are up to 1024px wide.
- **Attention strip** (`BackupReminder`): a seal-gold hairline on a pale amber wash, the reason in semibold, Back up now and Reminder settings.

## Motion

Restrained: hover and focus changes in 100ms; a page fades in over 180ms as it opens (`.page-turn`); dialogs enter in about 180ms. Nothing loops or bounces. Everything stops under reduced motion and when Settings turns animations off (spinners keep turning).

## Do's and Don'ts

- **Do** keep every money column right-aligned in tabular figures with its hairline, and close summed tables with the ruled total.
- **Do** keep green, amber and rose for money meaning only, and gold for attention only (never small gold text).
- **Do** use the MSO seal (`MsoMark`) as the only mark: sidebar, header, Login. Never redraw or replace it.
- **Do** label the Dashboard's big figure as Total Budget, the money in the bank account.
- **Don't** bring back neumorphic shadows, blur or glass, or add a second action colour.
- **Don't** show member registration or member numbers anywhere. Members have none.
- **Don't** add web-font links or an icon font; icons are lucide-react.
