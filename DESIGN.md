---
name: MSO
description: The offline savings and loan register of Mogh Students Organization, redesigned on 2026-12-08 as "MSO Ledger, a modern Bahi-Khata": flat, crisp ledger sheets with hairline rules on a cool slate ground, in the MSO seal's navy and sun gold. On 2026-12-10 the user asked for more colour: each area of the app now has its own colour, and every card has its own tinted background.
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
  tone-navy: "#27487C"
  tone-navy-soft: "#EDF3FC"
  tone-sky: "#0D6FA0"
  tone-sky-soft: "#E9F8FE"
  tone-teal: "#11746F"
  tone-teal-soft: "#E7F9F6"
  tone-emerald: "#167445"
  tone-emerald-soft: "#E7F9EE"
  tone-gold: "#A56609"
  tone-gold-soft: "#FEF5DD"
  tone-violet: "#6D39C6"
  tone-violet-soft: "#F3EEFE"
  tone-plum: "#9E2E7C"
  tone-plum-soft: "#FCEEF8"
  tone-indigo: "#3140C4"
  tone-indigo-soft: "#EEF1FE"
  tone-cyan: "#09738B"
  tone-cyan-soft: "#E5F8FB"
  tone-rose: "#BC153F"
  tone-rose-soft: "#FFEDF0"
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

- **Seal navy** (#244272, `primary`, `seal`): the main action colour. Every primary button stays navy on every page, as do links and focus rings. In dark mode, text and buttons use the light seal blue #ABC7FF with dark text on it.
- **Colours by area** (2026-12-10, at the user's request: "colour per area, plus other related colours, a different background for every card"). There are ten tones, each with seven values: strong, `-ink`, `-sub`, `-soft`, `-wash`, `-zebra` and `-fill`. They live in `src/index.css` (`--tone-<name>-…`), with `-fill` the same in light and dark. The tones are navy, sky, teal, emerald, gold, violet, plum, indigo, cyan and rose.
  - Each page has its own tone (`areaTone` in `src/lib/tones.ts`; `Layout` sets `data-tone` on `<html>`, so dialogs and menus follow it too): Dashboard navy, Meetings violet, Loans teal, Members sky, Reserve Fund gold, Profit Distribution plum, Savings emerald, Reports indigo, Audit Log cyan, Settings navy.
  - The tone in force is exposed as `--t`, `--t-ink`, `--t-sub`, `--t-soft`, `--t-wash`, `--t-zebra` and `--t-fill` (Tailwind `tone`, `tone-ink`, `tone-sub`, `tone-soft`, `tone-wash`, `tone-fill`, `tone-line`). A `.tone-<name>` class sets it for one element, and `muted`, `ledger-wash`, `ledger-zebra` and `binding` follow it.
  - **Tinted cards**: `<Card tone="…">`, `<StatCard color="…">` and `tinted(tone)` give a card the tone's soft background, a matching border and, with `ledger-sheet`, a 3px binding in the tone. Neighbouring cards take different tones. Each card is chosen by what it holds: savings emerald, loans teal, reserve gold, meetings violet, members sky, profit plum, history and records indigo or cyan, owing and loss rose. Member cards are plain sheets (2026-12-29); the member's colour (`memberTone`) is on their initials only, and the card's foot shows savings, what they owe and Overdue / Defaulted.
  - Inside a tinted card, boxes use the wash, table heads and totals the wash with `-ink` text, and table rows stay on white (`bg-card` on `tbody`) with the zebra in the tone.
  - The ink and sub of every tone pass 7:1 on its soft and wash, and white on `-fill` passes 4.5:1. In dark mode the warm tones' zebra is a navy lift, not brown.
  - The other parts that take the tone in force are: icons in outline and ghost buttons (unless a colour is set), the sidebar icons (each in its page's tone), the open nav row (`bg-tone-fill`), the underline of the open tab, the chosen segment, the switch, spinners and the "Amounts in PKR" note.
- **Seal gold** (#E79B28, `accent`, `seal-gold`): attention only, as a border or wash: the backup reminder strip, the unsaved-changes save bar. Never small text.
- **Money meaning** (kept inside every card, whatever its tone): **green** `success` for money in, paid, present, dividends; **amber** `warning` for pending, on leave, "in 5 days", previews; **rose** `destructive` for overdue, defaulted, absent, charges, loss and destructive actions. Each has a `-soft` tint and `-soft-foreground` ink for chips and tinted rows. `secondary` is kept as an alias of green for older markup.
- **Neutrals**: `background` (slate ground), `card` (white sheet), `muted` / `ledger-wash` (the wash of the tone in force; navy #DBE5F8 outside any card), `field` (inside inputs), `border` (hairline #C4C6D0), `ledger-rule` (row rules), `ledger-zebra` (every other row), `foreground` (navy-black ink) and `muted-foreground`.

## Typography

Bundled from `@fontsource` (imported in `src/main.tsx`) so the app looks the same offline; no web-font links.
- **Hanken Grotesk** (600, 700): every `h1`–`h3`, panel and dialog titles, and headline figures (`font-headline`).
- **Encode Sans** (400–700): everything else; body text is 13px.
- **Source Code Pro** (500, `font-mono`): CNIC, phone and cheque numbers, the signed-in username, template fields.

The mockups' named sizes are Tailwind font sizes that carry their weight: `text-display-lg` (the Total Savings figure), `text-headline-lg` (page titles, slip figures), `text-headline-md` (panel and dialog titles), `text-title-md`, `text-body-md`, `text-body-sm`, `text-label-lg` (buttons, names in tables), `text-label-sm` (11px: field labels, uppercase column heads and slip captions, chips) and `text-mono-sm`. `cn()` (`src/lib/utils.ts`) is taught these names so tailwind-merge doesn't drop them as colours. Every amount, count and date-as-number uses tabular figures (`.figure` or `tabular-nums`).

## Layout

A 228px sidebar (collapsible) and a sticky 52px header over a page padded 24px, content up to 1360px wide, blocks 16px apart.
- **Sidebar** (`src/components/Layout.tsx`): white, with a hairline. The brand row (the 32px seal, "MSO", "Mogh Students Organisation") on the header's line; three labelled groups (Home; Record entries, set in a tinted bordered box with semibold names; Reports & settings in regular weight). Every icon is in its page's tone, and the open page is a solid row in that tone's fill with white text; a footer line "Local ledger · Est. 2005".
- **Header**: the sidebar toggle and the member search on the left; the theme switch, the seal with the signed-in name and username, the Login details key and Logout on the right, all as 32px hairline buttons.
- **Page head**: the title (`text-headline-lg`), a description line ending in "· Amounts in PKR" (`AmountsNote`, small label text in the page's tone), actions on the right (outline buttons, then the one primary), closed by a 2px hairline (`.ledger-head`).

## Elevation

Flat: tonal layers and 1px hairlines, no light and shade. Only what floats over the page (menus, popovers, the member search results, dialogs, toasts) casts one crisp shadow, `0 8px 24px -4px rgb(11 28 48 / 0.14)`. Behind a dialog the page is dimmed with the ink at 55% (no blur). The old soft-UI shadow utilities (`shadow-xs`, `shadow-sm`, `shadow-inner`, `shadow-press`, `shadow-bar`) still exist so older markup compiles, but they draw nothing.

## Shapes

4px corners on controls (buttons, inputs, chips, segmented controls: `rounded-sm`, `rounded-md`), 6px on sheets, tables and dialogs (`rounded`, `rounded-lg`), 12px only for a rare large surface; full rounding only for the round seal and status dots. The binding: a 3px top edge (`.ledger-sheet`) in the card's tone on the cards, and in the page's tone on every dialog.

## Components

- **Buttons** (`ui/button.tsx`): `default` navy fill; `outline` white with a hairline (most page actions, PDF buttons, Cancel); `danger` rose outline (destructive actions inside a page: Leaves MSO, Clear all, Mark as Defaulted); `destructive` rose fill (the confirm in a destructive dialog); `secondary` green fill; `ghost`; `link`. 32px tall (`sm` 28px). WhatsApp actions are outline buttons with green text.
- **Chips** (`ui/badge.tsx`): 4px tinted chips in sentence case, 11px semibold: `default` in the tone in force, `success`, `warning`, `destructive`, `muted`, and the dashed `outline` for provisional states ("Preview, not saved"). Attendance marks: Present green, Absent rose, On leave amber, Out of station grey (`AwayTag`). In Meeting Details the four counts are tinted slips: Present emerald, Absent rose, On leave gold, Out of station sky.
- **Summary slip** (`StatCard`): a tinted sheet in its `color`, with the binding in that colour, 6px corners and the caption in 11px uppercase `-ink`. Its 16px icon sits in a 28px tile of the tone at 15%; the figure is in Hanken Grotesk 24px, with an optional note. `tone="danger"` makes the slip rose (overdue).
- **Ledger table** (`ui/table.tsx`, `.ledger-table` in index.css): the head on the wash with 11px uppercase column heads in the tone's ink and a 2px line in the tone under it; rows on white; hairline row rules; every other row in the tone's zebra; money columns (`num`) right-aligned tabular figures with a hairline on their left; totals (`TableFooter` or `.ledger-total`) on the wash in semibold with an ink rule above and a 2px ink rule below; overdue rows tinted rose.
- **Page heads**: the title on the left, the actions on the right (`ml-auto`), the main button last; the text wraps before the buttons drop below.
- **Wide tables**: the action column takes `ledger-stick`, which keeps it in view while the rest scrolls.
- **Year groups** (`YearGroups`): each year a bar on the wash, "2026 (Open year)" with its figures on the right; closed (distributed) years folded, open years expanded; a click flips either.
- **Fields**: 32px, 4px corners, a hairline on the `field` fill, the label above in 11px semibold; focus turns the hairline navy with a 1px navy ring. Optional groups of fields sit in a tinted bordered box.
- **Tabs** (`ui/tabs.tsx`): underline tabs; the open one has a 2px underline and its text in the tone in force.
- **Segmented control**: a hairline box of 4px segments; the chosen one filled (attendance marks in their meaning colours, with Out of station in sky; any other choice in the tone's fill via `ui/toggle.tsx`).
- **Dialogs**: white, with the binding in the page's tone; 32px bordered close button; a header (title and one-line description), a scrolling body padded 20px, and a footer on the wash with a note on the left and Cancel / the action on the right. Large dialogs (Add New Meeting, Member Details, Meeting Details, Loan Account) are up to 1024px wide.
- **Attention strip** (`BackupReminder`): a seal-gold hairline on a pale amber wash, the reason in semibold, Back up now and Reminder settings.
- **Login** (2026-12-11, `src/pages/Login.tsx`): both halves centred. On the left the register's navy cover, a dark surface in either theme (it carries the `dark` class, so the area colours are the bright ones that read on navy), with a soft radial light: six ribbon bookmarks hang from its top edge in the colours of Members (sky), Savings (emerald), Meetings (violet), Loans (teal), Reserve Fund (gold) and Profit Distribution (plum); below, the 112px seal in its gold ring, the organisation's name as the heading, the register line, a short gold rule and the description; at the foot the same six parts as chips with their icons in those colours. On the right, on the slate ground, a ledger sheet bound in seal navy and laid out like a dialog: the title and line centred, the fields with their labels above, the navy Sign in, and a footer on the wash (offline note, Switch theme).

## Motion

On 2026-12-24 the user asked for animations on every page and for the numbers to count up on first load. The idea: a page opens like a page of the register being written up. Exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`), nothing loops or bounces, and every entrance fills `backwards` only, so nothing is left applied once it ends.

- **Page entrance** (`src/index.css` "Motion"; `PageTurn` in `Layout.tsx` keys `.page-turn` by the page and marks it `data-entering` for 1.4s). The page head stays put and fades up while its 2px rule is drawn from the left (the rule is painted under a transparent border so it can grow). The page's blocks (the children of its root) rise 12px into place in reading order, 65ms apart, 460ms each. A block marked `stagger` isn't animated itself; its children (slips, report sections, member cards, settings panels) follow one another 60ms apart. Table rows fade in top to bottom under rules already printed (opacity only, so a row never parts from its rule). Anything that appears after the opening moments (a strip, the next page of a table, a year opened) comes in at once, without the reading-order delays.
- **Figures count up** (`src/components/CountUp.tsx`): summary slips (`StatCard`, Loans' interest slips, Meeting Details' marks, Member Details' summary tiles, the Loan Account boxes), the Dashboard's Total Savings and last-meeting figures, Profit Distribution's breakdown and split, and the counts beside list titles. It takes the figure as the page formats it, counts every number in it from zero, keeps its commas and decimals, and ends on the page's own text; the finished width is held, and a lone number counts from its right edge, units fixed. It counts once, the first time a figure has a value other than zero; later changes show at once. Choosing another year on Profit Distribution counts that year's figures afresh. Dates and times are never counted, and table cells don't count.
- **Charts** draw in: the bars on the Dashboard (the bank balance's too, which stays a bar chart: user, 2026-12-29) and Savings (about 0.7s); `chartMotion()` in `src/lib/motion.ts`.
- **Feedback**: buttons give slightly under a press (scale 0.97, 100ms); the open tab's underline grows from the middle (200ms); a year bar's chevron turns as it opens (200ms); hovers and focus in 100ms; dialogs enter in about 200ms.
- **Once only**: after signing in, the sidebar's pages are listed in, group by group; on Login the ribbons drop in (760ms, a little apart), then the cover's words, the gold rule drawn out from its middle, and the sign-in sheet.
- **The seal in the sidebar header** turns slowly all the time, once in 24s (user, 2026-12-29); the off switches below stop it.
- **Off switches**: Settings → Animations off stops all of it (spinners keep turning). Reduced motion (Windows: Accessibility → Visual effects → Animation effects off) keeps the same order of fades with nothing moving or being drawn, and shows figures at once. Script-driven motion asks `useMotionAllowed()` (`src/lib/motion.ts`).

## Do's and Don'ts

- **Do** keep every money column right-aligned in tabular figures with its hairline, and close summed tables with the ruled total.
- **Do** give each card its own tone, chosen by what it holds, and keep green, amber and rose figures and chips for money meaning inside any card. Gold attention strips stay as they are (never small gold text).
- **Do** keep the primary button seal navy on every page; the page's tone goes on icons, the nav, tabs, table heads and tinted cards, not on the main action.
- **Do** use the MSO seal (`MsoMark`) as the only mark: sidebar, header, Login. Never redraw or replace it.
- **Do** label the Dashboard's big figure as Total Savings (bank balance), the money in the bank account.
- **Don't** bring back neumorphic shadows, blur or glass, or give primary buttons a page's tone.
- **Don't** put two cards of the same tone side by side, or use a grey caption on a tinted card (use the tone's `-ink` or `-sub`).
- **Don't** show member registration or member numbers anywhere. Members have none.
- **Don't** add web-font links or an icon font; icons are lucide-react.
