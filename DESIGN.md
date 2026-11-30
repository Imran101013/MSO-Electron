---
name: MSO
description: The offline savings and loan register of Mogh Students Organization, kept as the organisation's bahi-khata (account book), in the colours of its seal (navy and sun gold on steel grey), finished in soft UI (neumorphism).
colors:
  seal-navy: "hsl(217, 52%, 29%)"
  seal-navy-dark: "hsl(217, 60%, 72%)"
  teller-green: "hsl(152, 66%, 28%)"
  teller-green-dark: "hsl(150, 50%, 52%)"
  rose: "hsl(352, 72%, 46%)"
  rose-dark: "hsl(352, 85%, 68%)"
  seal-gold: "hsl(36, 80%, 53%)"
  seal-gold-dark: "hsl(36, 82%, 58%)"
  binding-navy: "hsl(217, 52%, 29%)"
  binding-navy-dark: "hsl(217, 52%, 24%)"
  binding-text: "hsl(0, 0%, 100%)"
  sidebar-grey: "hsl(217, 26%, 94%)"
  sidebar-dark: "hsl(217, 28%, 12.5%)"
  nav-pill: "hsl(218, 40%, 89%)"
  nav-pill-dark: "hsl(217, 40%, 19%)"
  sidebar-thread: "hsl(216, 21%, 72%)"
  ledger-margin: "hsl(216, 21%, 72%)"
  ledger-rule: "hsl(217, 20%, 87%)"
  ledger-wash: "hsl(217, 26%, 91.5%)"
  ledger-zebra: "hsl(217, 26%, 92.6%)"
  desk-ground: "hsl(217, 26%, 94%)"
  desk-ground-dark: "hsl(217, 28%, 12.5%)"
  sheet: "hsl(217, 26%, 94%)"
  sheet-dark: "hsl(217, 28%, 12.5%)"
  neu-light: "hsl(0, 0%, 100%)"
  neu-light-dark: "hsl(217, 20%, 23%)"
  neu-shadow: "hsl(217, 26%, 68%)"
  neu-shadow-dark: "hsl(217, 50%, 3%)"
  ink: "hsl(217, 40%, 12%)"
  ink-dark: "hsl(216, 25%, 92%)"
  muted-ink: "hsl(217, 14%, 40%)"
  border: "hsl(217, 20%, 84%)"
  input-border: "hsl(217, 18%, 78%)"
  chart-issued: "hsl(217, 52%, 36%)"
  chart-recovered: "hsl(150, 47%, 45%)"
typography:
  display:
    fontFamily: "Zilla Slab, Georgia, serif"
    fontSize: "2.125rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  headline:
    fontFamily: "Zilla Slab, Georgia, serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.33
    letterSpacing: "-0.005em"
  title:
    fontFamily: "Zilla Slab, Georgia, serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.5
  balance:
    fontFamily: "Public Sans, system-ui, -apple-system, sans-serif"
    fontSize: "31px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.025em"
    fontFeature: "\"tnum\" 1, \"lnum\" 1"
  figure:
    fontFamily: "Public Sans, system-ui, -apple-system, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "0"
    fontFeature: "\"tnum\" 1, \"lnum\" 1"
  body:
    fontFamily: "Public Sans, system-ui, -apple-system, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.43
  slip-label:
    fontFamily: "Public Sans, system-ui, -apple-system, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.25
  column-head:
    fontFamily: "Public Sans, system-ui, -apple-system, sans-serif"
    fontSize: "10.5px"
    fontWeight: 600
    letterSpacing: "0.07em"
  tag:
    fontFamily: "Public Sans, system-ui, -apple-system, sans-serif"
    fontSize: "10px"
    fontWeight: 600
    letterSpacing: "0.06em"
rounded:
  sm: "3px"
  md: "4.5px"
  lg: "6px"
spacing:
  page: "24px"
  section-gap: "16px"
  sheet-inset: "20px"
  cell-x: "12px"
  cell-y: "6px"
  header-height: "56px"
components:
  button-primary:
    backgroundColor: "{colors.seal-navy}"
    textColor: "{colors.binding-text}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "36px"
  button-outline-hover:
    textColor: "{colors.seal-navy}"
  button-destructive:
    backgroundColor: "{colors.rose}"
    textColor: "{colors.binding-text}"
    rounded: "{rounded.sm}"
  table-head:
    backgroundColor: "{colors.ledger-wash}"
    textColor: "{colors.muted-ink}"
    typography: "{typography.column-head}"
    height: "40px"
  table-total:
    backgroundColor: "{colors.ledger-wash}"
    textColor: "{colors.ink}"
  balance-slip:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "16px"
  amounts-note:
    backgroundColor: "{colors.ledger-wash}"
    textColor: "{colors.seal-navy}"
    typography: "{typography.column-head}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  nav-item:
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "0 12px"
  nav-item-active:
    backgroundColor: "{colors.nav-pill}"
    textColor: "{colors.seal-navy}"
  input:
    backgroundColor: "{colors.desk-ground}"
    rounded: "{rounded.sm}"
    height: "32px"
    padding: "4px 12px"
---

# Design System: MSO

## Overview

**Creative North Star: "The Bahi-Khata"**

MSO is the organisation's account book: the ledger a South Asian treasurer keeps and brings to the monthly meeting. Its colours are the MSO seal's (applied 2026-11-30): the navy of its ring, the gold of its sun, and the steel blue-greys of its book. The sidebar is the desk's steel grey with grey rules, and one thread line runs down its inner edge. The login panel is the seal's navy. The pages are sheets of the same grey as the desk, pressed up out of it in soft UI (neumorphism, added 2026-11-30): lit from the top left, each raised surface throws a white highlight up-left and a blue-grey shadow down-right, and every field is pressed in. They are ruled like an account book: grey row lines, a double grey rule closing every page title and every table head, and a thin grey rule before each money column. Actions, links and icons are in the seal navy. Gold marks anything that needs attention. Green and rose keep their banking meanings.

The story the screens tell is the treasurer's: open the khata, see the balance and what needs attention, post the entries, close it. The Dashboard leads with one large figure in its page head, the money in the bank (Total Budget), and summary slips sit in a row beneath it. Below them are ruled tables with tinted alternate rows and a ruled total line. Density is a working register's: compact rows, tabular figures, almost no decoration beyond the rules themselves.

The system turns down two things. It takes the seal's colours, not a SaaS card grid with gradient hero numbers, and it is not a cream "old ledger" costume with parchment textures and handwriting fonts. The pages are clean, modern sheets. The book shows in the ruling, the bound top edges and the slab headings.

**Key Characteristics:**
- A steel-grey sidebar with one thread line, and a pale navy pill pressed in, with navy text, on the open page.
- Soft UI: sheets, slips and buttons raised out of the grey desk; fields, tracks and the open nav row pressed into it. Corners stay at 3px.
- Each sheet that stands for a page of the book is bound at its top edge by a 3px navy line.
- A double grey rule under every page title and every table head.
- Money columns are right-aligned tabular figures, each with a thin grey rule on its left.
- Totals are ruled the way an account book rules them: a single line above, a double line below.
- Zilla Slab for headings, Public Sans with tabular lining figures for everything else.
- Turning the page: each page settles in as it opens, and its title rule draws across.

## Colors

The palette is the MSO seal's (`src/assets/mso-logo.png`, measured from its pixels on 2026-11-30), applied by role. It replaced the reference dashboard's vivid blue and orange of 2026-11-21. The seal's navy ring (#244272) does the acting, its sun gold (#E79B28) marks attention, and its book's steel blue-greys (#A9B5C7, #D6DBE4, #E5E8EC) are the desk, the sheets and the rules; the ink is a navy-black. The seal has no green or red, so green and rose keep their money meanings unchanged. Every colour is a CSS custom property in `src/index.css` with its own light and dark value. The PDF reports (`src/utils/pdfReports.ts`, the `C` palette) use the same colours: `navy` (36, 66, 114) and `gold` (231, 155, 40), with `goldInk` (158, 101, 18) for the one gold letter (the register's "L"), since the seal gold is too light for text on paper. Green and rose there keep their first, slightly brighter values (31% and 50% lightness), because paper is white.

### Primary
- **Seal Navy** (seal-navy): buttons, links, focus rings, the caret, icons, the open nav row's text, the "Amounts in" note and small tags. White on it is 10:1; as text on the desk it is 8.8:1. In dark mode it becomes a light seal blue (seal-navy-dark) with dark text on fills.

### Secondary
- **Teller Green** (teller-green): money coming in, paid, present. Used for dividends credited, repaid status, recovered amounts and the "All settings saved" tick. Never decorative.

### Tertiary
- **Seal Gold** (seal-gold): attention. It is used as a wash or a fill: the backup reminder strip at 10% with a 50% border, the "On leave" toggle, the reserve and savings icon chips, attention icon wells, and the Settings save bar's top border when there are unsaved changes. Text on gold is always ink (7.4:1).
- **Rose** (rose): overdue, loss, absence charges, negative figures, destructive buttons and the logout icon.

### Neutral
- **Desk Ground** (desk-ground): the cool grey everything is made of. It is also the field colour inside inputs.
- **Sheet** (sheet): cards, dialogs, popovers and the header bar (at 95% with a backdrop blur). The same grey as the desk; a sheet is told apart only by its light and shade.
- **Neu Light / Neu Shadow** (neu-light, neu-shadow): the soft-UI pair. White highlight and blue-grey shadow in light mode; a lighter slate and near-black in dark mode.
- **Ink** (ink): body text and figures. **Muted Ink** (muted-ink): table column heads, slip labels, descriptions, notes and dates.
- **Border** (border) and **Input Border** (input-border): card edges, dividers and field strokes.
- **Ledger Rule** (ledger-rule): the horizontal row lines in tables and the rule under a slip's figure.
- **Ledger Margin** (ledger-margin): the grey double rule under page titles (85%) and table heads (90%), and the money-column rule (28%).
- **Ledger Wash** (ledger-wash): the pale grey under table heads, total rows, and the Amounts note.
- **Ledger Zebra** (ledger-zebra): the tint on every other table row.
- **Sidebar Grey** (sidebar-grey), **Nav Pill** (nav-pill), **Sidebar Thread** (sidebar-thread): the sidebar, the open nav row, and the thread line (at 35% down the inner edge, 25% between nav groups).
- **Binding Navy** (binding-navy) and **Binding Text** (binding-text): the Login cover panel (the seal sits on its own navy) and the 3px top edge of a bound sheet, with white text on the panel.
- **Chart Issued / Chart Recovered**: the two Dashboard loan series, navy against green, set apart in both hue and lightness so they stay distinct under colour-blind vision.

### Named Rules
**The Money Meaning Rule.** Green means money in, paid or present. Rose means loss, overdue or destructive. Neither is ever used for decoration, section colour or emphasis.

**The Gold Is Attention Rule.** Gold marks things that need attention, and it appears only as a fill, wash or border. Gold is never used for small text on a sheet.

**The One Navy Rule.** Every action is the one seal navy. A second accent colour for buttons does not exist.

## Typography

**Display Font:** Zilla Slab (with Georgia, serif), bundled at 500, 600 and 700.
**Body Font:** Public Sans (with system-ui, -apple-system, sans-serif), bundled at 400, 500, 600 and 700.

**Character:** The slab is the printed heading of an account book: sturdy, a little old-fashioned, never ornamental. Public Sans is the clerk's hand, plain and legible, and its tabular lining figures keep every column of money aligned.

Both faces are bundled from `@fontsource` so the app looks the same offline. Every `h1`, `h2` and `h3` is set in the slab at 700 with -0.005em tracking, so card titles (which are `h3`) are slab as well. Headings from `h4` down use Public Sans at 600.

### Hierarchy
On 2026-11-30 the user asked for slightly smaller type throughout, so the Tailwind scale in `tailwind.config.ts` sits a step below its defaults (`text-xs` 11.5px, `text-sm` 13px, `text-base` 15px, `text-lg` 17px, `text-xl` 19px, `text-2xl` 22px, `text-3xl` 28px, `text-4xl` 34px), the body is 15px, and the few literal sizes went down with it.
- **Display** (Zilla Slab 700, 34px): the cover title on the Login binding panel only.
- **Headline** (Zilla Slab 700, 22px): the page title in every page head, sitting on the double grey rule. The Login form's heading uses 28px.
- **Title** (Zilla Slab 700, 15px): card and section titles ("Active Loans", "Money rules", "Members' dividends for 2026").
- **Balance** (Public Sans 600, 31px, line-height 1, tabular): the one large balance figure in the Dashboard page head. There is one per screen at most.
- **Figure** (Public Sans 600, 22px, tabular): the amount on a balance slip.
- **Body** (Public Sans 400, 13px): table cells, form text and descriptions. Help text and notes use 11.5px in muted ink.
- **Slip label** (Public Sans 500, 12px, sentence case, muted ink): the caption above a slip's figure and above the Dashboard balance.
- **Column head** (Public Sans 600, 10.5px, uppercase, 0.07em tracking): table heads in muted ink, and the "Amounts in PKR" note in seal navy.
- **Tag** (Public Sans 600, 10px, uppercase, 0.06em tracking): badges.
- **Form group label** (Public Sans 600, 11.5px, uppercase, wider tracking, muted ink): the heading of a group of fields inside a dialog or detail panel ("Personal Information", "Repayments"). It names the group itself; it is not a line placed above another heading.

### Named Rules
**The Tabular Figures Rule.** Every money amount, count and numeric date has tabular lining figures (the `.figure` utility, or the `num` cell class in tables). Proportional figures in a column of money are a defect.

**The Slab Is for Headings Rule.** Zilla Slab sets headings only. Figures, labels and body text are always Public Sans.

## Layout

The app shell is a fixed binding sidebar on the left and a page area on the right. The page area has a sticky 56px header bar (the sheet grey at 95% with a backdrop blur, a lit bottom rim and a soft shadow below) holding the sidebar toggle, the member search, the theme switch, the seal with the signed-in name, and the login-details and logout buttons. Page content is padded 24px and stacks its blocks with a 16px gap.

Every page opens with a page head: the slab title, a one-line muted description where it helps, and the Amounts note, closed by the double grey rule with 12 to 16px of padding above it. Actions sit at the right of the head. On the Dashboard the right side of the head carries the bank balance instead: a 13px label, the 34px figure, and today's date.

Summary slips run in a grid: one column on narrow windows, two from 768px, four from 1024px. Detail areas pair a wide sheet with a narrow one (2fr to 1fr) from 1024px. Inside sheets, horizontal padding is 20px. Table cells are 12px by 6px (tightened at the user's request on 2026-11-30), with 10px between the narrower columns of the Dashboard, Meetings, Profit Distribution and Member dialog tables. Where a table's first and last columns sit under a sheet header, they keep the sheet's 20px inset so the column names line up with the header. Wide tables scroll inside their own sheet rather than widening the page.

The Settings and Reports sheets lay out by their own width (container queries), not by the window. Setting rows go to two columns from 54rem of sheet width. Report rows stack when narrow, put actions on the right from 36rem, and read across in four columns from 54rem.

## Elevation & Depth

Soft UI (neumorphism), added on 2026-11-30 at the user's request at "balanced" strength. The sheets are the same grey as the desk, so depth comes only from light and shade, with one light source at the top left. A raised surface throws a white highlight up-left and a blue-grey shadow down-right; a pressed surface has the same pair inside it, inverted. Every sheet has a 1px lit rim (`border-edge`, white at 65%; a lighter slate in dark mode). Tables stay flat and ruled inside their sheet, so the figures read cleanly. All values are tokens in `src/index.css`, exposed as Tailwind `shadow-*` utilities. The Login screen is the one exception and stays flat (see Login).

### Shadow Vocabulary
- **Raised xs** (`shadow-xs`, 2px offset, 5px blur): buttons, the selected segment of a toggle group or tab list, the switch thumb, the Member dialog's summary tiles, a ghost button or nav row under the pointer.
- **Resting** (`shadow-sm`, 6px offset, 14px blur): every sheet and slip, and the sidebar's cover label.
- **Lifted** (`shadow-md`, 8px, 18px): a balance slip on hover, select menus, popovers and tooltips.
- **High** (`shadow-lg`, 12 to 14px, 28 to 32px): the member search dropdowns, dialogs and toasts.
- **Pressed** (`shadow-inner`, inset 2px, 5px): inputs, textareas, select triggers and the date picker; tab and toggle-group tracks; the unchecked switch track; the open nav row.
- **Held** (`shadow-press` on the grey, `shadow-press-fill` on a navy, green or rose button): a button while it is held down.
- **Bar** (`shadow-bar`): the header bar, a soft shadow below only.

Behind a dialog the desk is frosted (`bg-scrim`: the desk grey at 62% with a 3px blur; dark grey at 70% in dark mode), so the dialog stands raised on the same material rather than floating over black.

### Named Rules
**The One Light Rule.** Light always comes from the top left: highlight up-left, shadow down-right, and the inverse for anything pressed in. No coloured glows, no zero-offset halos.

**The Raised Acts, the Pressed Holds Rule.** Things you press (buttons, segments, sheets you read) are raised; things that hold a value (fields, tracks, the open page in the nav) are pressed in.

**The Tables Stay Flat Rule.** Rows, heads, totals and badges are never raised or pressed. A ledger table is ruled print on its sheet.

## Shapes

Corners are tight, like trimmed paper: 3px is the working radius (`rounded-sm`) on sheets, slips, buttons, inputs, badges, nav rows and dialogs. The base radius token is 6px, and the shadcn default of 6px is left on the few primitives that keep it.

The recurring forms are rules rather than shapes:
- **The bound top edge:** a 3px navy line across the top of a sheet that stands for a page of the book: settings sheets, form sheets, the member and meeting dialogs, the member search dropdown and the Login form.
- **The double grey rule:** two 1px lines 4px apart in margin grey, under page titles; and a 3px double border under table heads.
- **The total rule:** a 1px line above and a 3px double line below, in ink at 45%.
- **The money-column rule:** a 1px margin-grey line at 28% on the left of each money column.
- **The thread line:** one solid 1px grey line, 7px in from the sidebar's inner edge, plus short thread lines between nav groups.

Icon wells (the next-meeting date tile, report row icons, the backup reminder icon) are small 3px-radius squares with a 2px tinted border and a matching 5 to 15% fill.

## Components

### Buttons
Plain and ink-coloured, like a stamped instruction, standing raised off the grey (`shadow-xs`) and pressed in while held down.
- **Shape:** 3px corners on page buttons (the shadcn default is 6px, and pages set 3px).
- **Primary:** seal navy fill with white text, 36px tall, 16px side padding, 13px medium weight, raised xs. Hover goes to 90% navy. Held down, it presses in (`shadow-press-fill`).
- **Outline:** the sheet grey, raised xs, with the lit rim and ink text. Hover turns the text seal navy; held down it presses in. Reports uses outline "View" buttons in every row.
- **Ghost:** flat, no fill. Under the pointer it rises to raised xs and the text turns seal navy; held down it presses in. Used for header icon buttons, "Discard" and "Reminder settings".
- **Destructive:** rose fill with white text. A destructive action inside a page uses an outline button with a rose border at 50% and rose text.
- **Focus:** a 2px seal-navy ring with a 2px offset.
- **Sizes:** small is 32px with 11.5px text; large is 44px with 15px text (the Login submit).

### Badges and the Amounts note
- **Badge:** 3px corners, a 1px tinted border, a 7 to 8% fill of the same colour, 10px uppercase semibold text. Variants: seal navy (default), teller green, rose, and a dashed outline in ink at 30% for provisional states ("Preview, not saved").
- **Amounts note:** "Amounts in PKR" in seal navy column-head type on the ledger wash with a light ink border. It sits under the page title or in a section head, so the figures below can be shown without the currency.

### Sheets (cards)
- **Corner style:** 3px.
- **Background:** the sheet grey (sheet-dark in dark mode) with the 1px lit rim.
- **Shadow:** resting (raised out of the desk).
- **Bound top edge:** the 3px navy line on sheets that stand for a page of the book.
- **Header:** a slab title at 15px with an optional muted count or description, 20px by 12px, divided from the body by a border. "View all" links sit on the right.

### Balance slip
The Dashboard's summary slip. A 3px sheet with 16px padding: a 12px sentence-case label in muted ink beside a 24px icon chip in its meaning colour (a 3px square with a tinted border, a 10 to 15% wash and the 14px icon: navy for counts and the bank, rose for loans out and overdue, green for money in, gold with an ink icon for the reserve and savings), then the figure in 22px semibold tabular type. A note or trend, when there is one, is ruled off below by a grey ledger rule. On hover it lifts to the raised shadow. The Member dialog uses the same slip labels.

### Ledger table
The signature component, and the one every list in the app uses.
- **Head:** the ledger wash, 36px tall, 10.5px uppercase muted-ink column heads, closed by a 3px double margin-grey border.
- **Rows:** a 1px grey ledger rule between rows. Every other row is tinted ledger zebra (the user asked for these stripes). Hover tints a row with seal navy at 5%. A row's own highlight always wins over the stripe.
- **Money columns:** right-aligned tabular figures that do not wrap, each with the thin grey rule on its left. Applies to the head cell as well as the body cells.
- **Totals:** a footer row (or a total row inside the body) on the ledger wash in semibold, with a single rule above and a double rule below. It is used for Total outstanding, the dividends footer, Budget and Reserve totals and balances, and the meeting dialog's Total savings.
- **Figures in meaning colours:** dividends in green, charges and overdue dates in rose, everything else in ink.

### Inputs / Fields
- **Style:** 32px tall, 3px corners, no stroke, pressed into the sheet (`shadow-inner`) so a field reads as a space to write in. Select triggers and the date picker are pressed in the same way. Login fields are 44px and keep a plain 1px input-border stroke (see Login).
- **Focus:** a 2px seal-navy ring with a 2px offset. The caret is seal navy.
- **Error / disabled:** the stroke turns rose and a rose message sits below. Disabled fields drop to 50% opacity.
- **Units:** money settings show a suffix such as "/ month" inside the field.

### Navigation (the binding)
- **Cover label:** at the top of the sidebar, a 3px box with a navy border at 30% on a pale navy wash, raised off the sidebar (resting). It holds the 56px seal, "MSO" in 28px Zilla Slab and "Mogh Students Organization" in 10.5px ink at 75%.
- **Groups:** three blocks split by short thread lines: Dashboard; the entry pages (Meetings, Loans, Members, Reserve Fund) in semibold ink with navy icons; then the viewing and occasional pages (Profit Distribution, Budget, Reports, Audit Log, Settings) in medium ink at 70% with dimmer icons.
- **Rows:** 40px, 3px corners, 13px text, 16px icon. Under the pointer a row rises (raised xs) and its text darkens.
- **Active:** the nav pill, pressed in: a pale navy fill with an inset shadow, navy text and icon, semibold.

### Page head
The slab title on the double grey rule, which draws across from the left in 420ms when the page opens. The whole page settles in over 260ms, rising 6px from 40% opacity. Both animations stop under reduced motion and when Settings turns animations off. Spinners keep turning.

### Settings patterns
- **Setting row:** the label and its help text on the left; the field, its hint and any error on the right. Rows are divided by borders inside a bound sheet.
- **Sticky save bar:** fixed to the bottom of the page, the sheet grey, with a 2px top border that turns gold when there are unsaved changes. It says what is unsaved and in which sections ("Unsaved changes in Money rules") or shows a green tick for "All settings saved", with Discard (ghost) and Save changes (primary) on the right.
- **Destructive footer strip:** at the foot of the data sheet, a strip on rose at 4% above a border, explaining the action, with a rose-outline button (Restore from backup, Clear all records) that opens a confirmation dialog.

### Reports index
One report per row inside a section sheet: a 32px icon well, the report name in 13px semibold, a scope line in seal-navy uppercase tracked type, a muted description, and the period picker with an outline View button on the right.

### Login
The one screen without the soft UI: the user asked on 2026-11-30 to remove it here. The page carries `.flat-ui` (`src/index.css`), which puts back the plain look inside it: a white sheet on the old light grey desk (97%), plain drop shadows, fields with a 1px stroke and nothing pressed in (dark mode gets the old dark values). The left half is the binding: a navy panel (binding navy) with a thin white border at 25% inset 16px, white text, and a cover label (a white wash at 8% with a white border at 30% and an inner navy ring) holding the 128px seal, the title in 34px slab and a tagline, over four flat labels. The right half is the desk with one bound white form sheet (a plain floating shadow, 32px padding). On narrow windows the binding panel is hidden and the seal sits above the form.

### Attention strip
The backup reminder: a full-width strip in a gold wash (10%) with a gold border at 50%, an icon well, a semibold reason, a muted explanation, and a ghost link with a small primary action on the right.

## Do's and Don'ts

### Do:
- **Do** put the double grey rule under every page title, and the 3px double margin-grey border under every table head.
- **Do** give every money column the `num` treatment: right-aligned tabular figures with the thin grey rule on the left.
- **Do** close summed tables with a total row on the ledger wash, with a single rule above and a double rule below.
- **Do** keep the alternate-row stripes on every ledger table. The user chose them.
- **Do** use the MSO seal as the only mark: on the cover label, in the header beside the signed-in name and on the Login cover. Never redraw or replace it.
- **Do** label the Dashboard's large figure as Total Budget, the money in the bank account.
- **Do** use the 3px navy top edge on a sheet that stands for a page of the book, and 3px corners on everything you build.
- **Do** write labels in sentence case at 12px for slip captions, and keep uppercase for column heads, badges, the Amounts note and form group labels.

### Don't:
- **Don't** use green or rose for anything except money meaning (in, paid and present; loss, overdue and destructive).
- **Don't** set small text in gold on a sheet. Gold is a fill, wash or border.
- **Don't** add a second action colour. Actions are seal navy, and destructive actions are rose.
- **Don't** put the large balance figure on more than one place per screen, or turn slips into gradient hero numbers.
- **Don't** add parchment textures, stitching, weave patterns or handwriting fonts. The sidebar is the plain desk grey with one solid thread line.
- **Don't** round corners past 3px to make the soft UI more pillowy (the user chose to keep 3px), raise or press table rows, or light anything from a second direction.
- **Don't** show member registration or member numbers anywhere. Members have none.
- **Don't** use proportional figures in columns of money.
- **Don't** add web-font links. Fonts are bundled.
