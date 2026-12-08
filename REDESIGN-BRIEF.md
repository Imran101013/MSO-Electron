# MSO: overview of the app, for a UI redesign

## 1. What MSO is

MSO is a desktop app that keeps the books of **Mogh Students Organisation**, a small savings-and-loan circle in Pakistan. It kept its records in paper registers from 2008 and now keeps them in this app. A few dozen members save money every month. The pooled money sits in one bank account and is lent to members. Each year's profit is shared out at an Annual General Meeting (AGM).

The app replaces the paper registers. It records members, monthly meetings with attendance and contributions, loans and repayments, a reserve fund and the yearly profit distribution. It produces PDF reports on the MSO letterhead.

## 2. Who uses it and how

- **One user:** the treasurer or secretary. There is one shared login and no roles. Anyone who signs in can do everything.
- **Short, focused sessions:** after each monthly meeting they open the app, enter that meeting (who came, what each member paid, any loan repayments), check balances, maybe print or share a report, and close it. It is not left open all day.
- **The core moments:**
  1. Before a meeting: schedule it and send the meeting notice ("circular") to the members' WhatsApp group.
  2. After a meeting: record attendance and contributions for every member, then record loan repayments. Issue new loans.
  3. Answer a member's question ("what are my savings?", "how much do I still owe?"), often on the spot, and share a WhatsApp summary.
  4. Once a year (July AGM): work out last year's profit and distribute it.
  5. Occasionally: print reports for the committee, take a backup, undo a mistake.
- The user is not an accountant and is not very technical. Clear words beat accounting jargon. Every number has to be trustworthy and easy to check against the bank statement and the paper registers.

## 3. Platform and technical limits for the design

- **Windows desktop app** (Electron). The window opens at 1280 × 800 and can be resized smaller. It is not a website and has no mobile use, but layouts should hold up in a narrower window (around 900px).
- **Fully offline.** No web fonts, no CDNs, no online images or maps, nothing that suggests syncing, other users online, or a network status. Fonts must be ones that can be bundled with the app.
- **Built with** React 18, TypeScript, Tailwind CSS 3 and shadcn/ui (Radix primitives), lucide-react icons and Recharts for charts. Colours, radii and shadows are CSS custom properties with light and dark values. A design that maps onto Tailwind tokens and shadcn components is the easiest to build.
- **Themes:** light, dark and "follow the system" (in Settings), plus a light/dark switch in the header. Design both.
- **Animations can be turned off** in Settings, and reduced-motion is respected.
- **English only.** Currency is PKR (Pakistani rupees), shown without decimals in most places, with thousands separators (e.g. 1,245,000). Dates are dd/MM/yyyy by default (e.g. 08/12/2026); times are 12-hour by default. Both are user settings.
- Reports are generated as PDFs and shown in an in-app viewer. The PDF layout is not part of this redesign, but the reports use the same seal colours.

## 4. Ideas you need to know (the domain)

- **Member:** name, father's name, joining date, phone, optional CNIC (national ID number, format 12345-1234567-1), optional date of birth, address, optional photo. Two members can share a name (e.g. two "Muhammad Ali"), and the father's name tells them apart. **Members have no membership or registration number. Don't show one anywhere.**
- **Savings:** each member's running balance of everything they have contributed, plus dividends, less charges.
- **Total Budget:** the money in MSO's bank account (every receipt less every payment). It is the headline figure. It is not the same as members' savings, so don't label savings as "budget".
- **Meeting:** held monthly. For each member the treasurer records an **attendance mark** and the amount they paid. The four marks:
  - **Present**: came and paid.
  - **Absent**: missed it without notice. They are charged an **absence charge** (Rs 250 per meeting by default), and no contribution is accepted from them that day.
  - **On leave**: asked to be excused beforehand. Not an absence.
  - **Out of station**: away from the area. Never an absence; they may still send their payment.
- **Scheduled (upcoming) meeting:** a date, time and venue set in advance. A **circular** (the meeting notice) is built from it and shared to WhatsApp.
- **Loan:** a member borrows from the pool. Each loan has an amount, a flat interest rate charged once (e.g. 10%), a duration in months and a due date. It is repaid in any amounts at any time. After the due date a **late penalty** (Rs 500 per full month by default) is added until it is paid. The committee can mark a loan **defaulted**, which stops the penalties. Loans above Rs 50,000 are paid by cheque, and the bank's **bank charge** on that cheque is added to what the member owes. Loan states: active, overdue (an active loan past its due date), paid, defaulted.
- **Reserve fund:** a separate pot. It receives 30% of each year's profit plus donations, and pays expenses.
- **Profit and the AGM:** a year's profit (January to December) is bank profit + loan interest collected + late penalties collected + absence charges. At the AGM in July it is split: 30% to the reserve fund and 70% to members as dividends in proportion to their savings on 31 December. Absence charges are taken out of the absent members' savings the same day. A year can be distributed only once.
- **Open and closed years:** a year that has been distributed at an AGM is "closed". Later years are "open". Long lists show open years in full and fold each closed year into a one-line summary that can be expanded.
- **Leaving MSO:** members are never deleted once they have records. When someone leaves, they are **settled**: savings are paid out by cheque, less the year's absence charges so far, less any loans still owed and less the bank charge. If the loans are more than the savings, the committee decides: paid now, stays owing, or defaulted. Leavers move to a "Left MSO" list.
- **Cut-over:** the date the paper registers stop and the app starts. The opening balances (savings, open loans, reserve) are imported once from an Excel file.
- **Audit Log:** every change to a financial record is logged in plain words and most can be undone.

## 5. App shell and navigation

**Sidebar** (left, can be collapsed). At the top: the MSO seal, "MSO" and the organisation's name (spelled "Organization" here but "Organisation" on the Login screen; "Organisation" is the official spelling). Then the navigation in three groups:

1. **Home:** Dashboard
2. **Record entries** (used most, made to stand out): Meetings, Loans, Members, Reserve Fund
3. **Reports and settings:** Profit Distribution, Budget, Reports, Audit Log, Settings

**Header bar** (top of the page area, sticky): sidebar toggle; a **member search** box (type a name, get up to 5 matches, pick one to open that member's details; hidden on the Members page, which has its own search); light/dark switch; the seal with the signed-in name and username; a key button for **Login details**; a **Logout** button.

**Page content:** each page starts with a page head (title, an optional one-line description, an "Amounts in PKR" note, and the page's main actions on the right), then its sections.

There are 12 screens (11 behind the login) and a lot of dialogs. Most entry happens in dialogs, not separate pages.

## 6. The screens

### 6.1 Login
- The only screen seen before signing in. Currently split in two: a navy cover panel (the seal, "Mogh Students Organisation", "Savings & Loan Register", "Manage members, finances, and meetings, all in one place", and the four words Members, Budget, Loans, Meetings) and a sign-in form ("Welcome back" / "Sign in to your MSO account", Username, Password, Sign in, an error message on failure).
- There is no sign-up and no forgotten-password flow.

### 6.2 Dashboard (home)
- **Headline:** Total Budget (the money in the bank), as one big figure, with today's date ("Tuesday, 08 December 2026").
- **Backup reminder** (only when the last backup is older than the reminder setting, 7 days by default): "Every record is stored only on this computer. A backup saves it all to a file you choose." Actions: Back up now, Reminder settings.
- **Four summary figures:** Total Members, Loans Outstanding (amount), Reserve Fund (balance), Overdue Loans ("2 loans · 45,000").
- **Active Loans** (wide panel): a table of Member, Issued, Due by, Outstanding, with overdue loans first and marked "Overdue". Small sub-lines show the interest, the bank charge and any penalty included. A total outstanding row closes it, and "View all" goes to Loans. Empty state: "No active loans", with a link to issue one.
- **Meetings** (narrow panel): the **upcoming meeting** (date, "Today" / "Tomorrow" / "In 5 days", time, venue) and the **last meeting** (date, venue, counts of Present / On leave / Out of station / Absent, savings collected, loans collected, total). Empty states link to Meetings.
- **Two charts:** Monthly Contributions (bars per month) and Monthly Loans (issued vs recovered per month, two series with a legend).

### 6.3 Meetings ("Meeting Records")
- **Page actions:** Meetings & Attendance Register (PDF), Share Latest Meeting (opens WhatsApp with the meeting's record typed in), Schedule Meeting, Add New Meeting.
- **Schedule Meeting dialog:** date, time, venue.
- **Add New Meeting dialog** (the most-used and largest form in the app):
  - Meeting information: date, venue, agenda, decisions made.
  - Bank profit (optional, only when the bank has credited profit since the last meeting): amount, the date the bank credited it, the year it is profit for.
  - **Attendance & contributions:** one row per current member (20 to 30 rows) with an attendance mark (Present / Absent / On leave / Out of station) and an amount field. "Mark all Present / Absent" shortcuts. A running count: "18 present · 2 absent · 1 on leave · 1 out of station". Absent members can't have an amount.
- **Upcoming Meetings:** the scheduled meetings (date, time, venue), each with a cancel action.
- **All Meetings:** grouped by year (e.g. "2026: 11 meetings · 712,000 collected"). Each row: date, agenda, View.
- **Meeting Details dialog:** date and venue; agenda; decisions; **attendance** (the four lists, editable with Save; members who have since left MSO show the mark they were settled with); savings collected (member / amount list with a total); loans collected; total collected (savings + loans); new loans issued; reserve fund entries; bank profit; next meeting. Delete meeting (with confirmation).

### 6.4 Loans ("Loan Management")
- **Page actions:** Active Loans, Paid Loans and Loan Portfolio (PDFs), Record Payment, Issue Loan.
- **Issue New Loan dialog:** member, amount, interest rate (%), duration (months), the bank charge on the cheque (shown for loans above Rs 50,000; can be added later), issue date. A **live summary** of the terms: total payable (+ bank charge), due date, "Repaid in any amounts, at any time", and the late-penalty rule.
- **Record Loan Payment dialog:** member (only those who owe), their loan (with remaining balance), amount, date.
- **Active Loans table:** Member, Lent, Interest, Penalties, Repaid, Outstanding, Due By, and a View button for the account. A bank-charge note on loans that have one; overdue loans highlighted.
- **Defaulted Loans table** (when any exist): the same plus Still owed and Defaulted On, with a note explaining what defaulted means.
- **Interest & Penalties summary:** Collected, Still to collect, On defaulted loans, with a link to each year's loans on Profit Distribution.
- **Loan Account dialog:** the terms (rate, duration, total payable, due date); a repayments table (Date, Amount, Balance after); a late-penalties table (Month late, Charged on, Amount, total); actions: Loan Account Statement (PDF), Bank charge (enter/edit), Mark as Defaulted (confirmation with the date the committee decided).

### 6.5 Members
- **Page actions:** Register of Members (PDF), Add Member.
- **Summary figures:** Total Members, New This Month, Members' Savings (the one place members' savings total is shown).
- **Member list:** a search box and two tabs, Members (n) and Left MSO (n). Members are shown as tiles in a grid (2 to 4 per row): photo or initials, name, "Joined 16/03/2008" (or a "Left" tag and date), and icon buttons for View, Edit and Delete. Paged (the page size is a setting). Delete only works for a member with no records; otherwise a dialog explains that members who leave are settled instead and offers to open their details.
- **Add / Edit Member dialog:** Personal information (full name, father's name, date of birth (optional), joining date); identity & contact (CNIC (optional), phone in Pakistani format); profile picture (upload; cropped to a square).
- **Member Details dialog** (opened from here, from the header search and elsewhere; the second most important view in the app):
  - Header: photo, name, "Left MSO" tag if they left. Actions: Member Account Statement (PDF), WhatsApp summary, Update photo, Leaves MSO.
  - Four figures: Savings balance, Loan outstanding, Attendance, Last dividend.
  - Personal details: father's name, date of birth, member since, phone, CNIC, address.
  - Tab **Savings account:** a running ledger grouped by year (Date, Particulars, Attendance mark, Amount, Balance), with contributions, dividends and charges.
  - Tab **Loans:** one block per loan: amount, issue and due dates, interest; repaid vs remaining with a % repaid; overdue days and penalty; "How the balance is made up" (amount lent, interest, bank charge, late penalties, repaid, outstanding); its repayments.
  - For a member who has left: "Left MSO on …" and a **Settle balance** action if a later dividend is still to be paid out.
- **Leaves MSO (settlement) dialog:** the date they leave; a worked-out payout (savings, this year's absence charges so far, loans set off oldest first, the bank charge on the cheque); when the loans are more than the savings, a choice of what the committee decided (paid now / stays owing / defaulted); cheque no. and notes (optional); the result ("pays MSO …" or the payout amount); confirm. It can be undone from the Audit Log.

### 6.6 Reserve Fund
- **Page actions:** Reserve Fund Ledger (PDF), Add Transaction.
- **Add Transaction dialog:** type (Deposit / Donation, or Expense), amount, bank charge (for expenses above Rs 50,000), date, source (for a deposit) or what it was spent on (for an expense), notes.
- **Summary figures:** Current Balance, Total Deposits, Total Expenses.
- **Transactions table,** grouped by year: #, Type, Source / Spent At, Notes, Date, Amount, with a balance row. The reserve's share of each year's profit is added here at the AGM.
- Empty state: "No transactions yet" with an Add Transaction button.

### 6.7 Budget ("Monthly Budget")
- **Page action:** Contribution Register (PDF).
- **Summary figures:** Total Budget, the latest meeting's collection, Loans Collected.
- **Members Contributions:** each member's contribution at the latest meeting, with a total.
- **Monthly Contributions chart,** with an Open years / All years switch.

### 6.8 Profit Distribution
- Explains the rule in one line: each year's profit, January to December, is shared at the AGM in July, 30% to the reserve fund and the rest to members.
- **Year picker** and **AGM date.** A status for the chosen year: "Distributed" (figures saved at the AGM) or "Preview, not saved" (still to distribute, or the year isn't over yet).
- **Bank profit for the year:** the bank's profit entries (amount, credited date, the meeting it was recorded at), each removable.
- **Profit for the year breakdown:** bank profit, loan interest collected, late penalties collected, absence charges, absence charges of members who left, **total profit**, then the split: reserve fund (30%) and members (70%), dividends credited to savings, absence charges taken from savings. An expandable "Details: loans repaid in full in 2025".
- **Members' dividends table:** Member, Share (%), Savings before, Dividend, Absence charge, Savings after, with a totals row (20 to 30 rows).
- **Distribute** button, then a confirmation dialog that restates the figures ("A year can be distributed only once").
- After distributing: **Save the 2025 reports**, which saves the year's main PDFs into a folder.
- **Distribution History table:** Year · AGM date, Bank profit, Loan interest, Penalties, Absence charges, Total, Reserve, Dividends.
- Notes for special cases: the cut-over year (part of it is in the paper registers) and the current year (figures to date).

### 6.9 Reports
- **Reporting period:** a preset (Open years (default), Since inception, This year to date, Last financial year, This month to date, Last month, Custom period with From/To dates), with a short explanation.
- **13 reports in five groups,** one row each (icon, name, a "Period" or "As at" scope tag, a description, any picker it needs, and a **View** button):
  - Financial Statements: Financial Statements, Trial Balance, Cash Book
  - Member Accounts: Member Account Statement (pick a member), Register of Members
  - Loans: Loan Portfolio, Active Loans, Paid Loans, Loan Account Statement (pick a loan)
  - Funds & Collections: Contribution Register, Reserve Fund Ledger, Profit Distribution Statement (pick a year)
  - Governance: Meetings & Attendance Register
- View opens the **PDF viewer** (a large dialog showing the PDF, with "Download PDF"). The same viewer opens from the PDF buttons on the other pages.

### 6.10 Audit Log
- Filters: search by member name, year, and **Clear all** (with confirmation).
- **Change History table:** When, What happened (a description in plain words, not field names), Changed By, Actions (View, Undo, Delete). Paged.
- **View dialog:** when, changed by, area, and a detail table of the values; Undo from here as well.
- Undo reverses a whole action (e.g. a whole meeting, or a settlement).

### 6.11 Settings
A long page of sections, each a panel of setting rows (label and help on the left, field on the right), with a **sticky save bar** at the bottom ("Unsaved changes in Money rules" with Discard and Save changes, or "All settings saved"), and Reset to defaults at the top.
- **Money rules:** late penalty on loans (per month), absence penalty (per meeting), reserve fund share of profit (%), bank charge applies to withdrawals above (amount). An "In force now" line, and a note that existing loans keep their terms.
- **Display & lists:** theme (system / light / dark), animations on/off, date format (with a "Today reads …" preview), time format, currency, members per page, rows per page elsewhere.
- **Meeting circular:** an editable message template with fields in braces filled from the next scheduled meeting (date, day, time, venue…), clickable field chips that insert a field at the cursor, and **Share circular**, which opens a dialog to check the filled-in text, flags fields still to fill, then Copy or Share on WhatsApp.
- **Moving from paper registers** (shown until the move is finished): the cut-over date; opening balances (download an Excel template, import it, a check dialog comparing totals with the registers and listing problems or warnings before importing); "Finished moving" to hide the section; remove opening balances.
- **Data safety:** Back up now, last backup date and a "Backed up" tag, remind me every N days, **Restore from a backup** (destructive, with confirmation), **Clear all records** (destructive; type CLEAR to confirm; a backup is taken first).

### 6.12 Login details
- "One shared login": MSO has no administrator, and anyone with these details can change every record.
- Fields: name shown in the app, username, new password, confirm new password, and the current password (needed to save any change).

(There is also a plain "page not found" screen with a link home.)

## 7. Recurring components and patterns

- **Page head:** title, optional description, "Amounts in PKR" note, actions on the right.
- **Summary figures** ("slips"): a label, an icon and one large figure, in a row of 3 or 4.
- **Ledger tables:** the main component. Money columns are right-aligned with tabular figures. Totals rows, zebra-striped rows, status tags (Overdue, Defaulted, Left, Today, Distributed, Preview).
- **Year groups:** long lists split by year, newest first, each year with a summary line; open years expanded, closed years folded, each year paged on its own.
- **Pager:** Previous / Page 2 of 5 / Next.
- **Dialogs for every entry form,** some large (Add New Meeting, Member Details, Loan Account, Meeting Details).
- **Confirmation dialogs** for destructive actions, written in plain words that say exactly what will happen.
- **PDF buttons** on most pages, all opening the shared PDF viewer.
- **WhatsApp sharing** (meeting record, member summary, circular): opens WhatsApp Desktop with the text filled in, or copies it with a toast saying "Press Ctrl+V in WhatsApp".
- **Toasts** for success and errors.
- **Empty states** on every list and chart, usually with a link to where the data is entered.
- **Loading states:** figures show "—" while loading; panels say "Loading…".
- **Member photos:** a square photo or initials.

## 8. Realistic content for mock-ups

- 20 to 30 current members, a few who left (the figures in this section come from the app's dummy sample data). Names like Abdul Rehman, Muhammad Ali (s/o Noor Ahmed), Khalid Mehmood, Usman Ghani, Imran Haider, Bilal Ahmed. Phones like 0300 1234567 or +92 345 1234567. Villages around Ayun / Chitral.
- Monthly contributions: 1,000 to 10,000 per member, roughly 100,000 to 120,000 collected per meeting.
- Member savings: from 0 for a new member up to about 250,000 for founding members (2008).
- Loans: 20,000 to 200,000, 10% flat interest, 12-month term; 3 to 8 active at a time, 1 or 2 overdue, occasionally 1 defaulted.
- Total Budget (bank): a few million rupees. Reserve fund: a few hundred thousand.
- Meetings: monthly, with one or two scheduled ahead.

## 9. Fixed constraints (keep these)

- **All functionality and data stay exactly as they are.** This is a visual and UX redesign: no features added or removed, the same information on each screen (layout, grouping and navigation can change).
- **The MSO seal is the only logo** (a round seal in navy, sun-gold and steel grey). Use it as it is; don't redraw it or design a new mark. Keep the names "MSO" and "Mogh Students Organisation".
- **Offline only, bundled fonts,** no network-dependent features or imagery.
- **No member or registration numbers** anywhere.
- **"Total Budget" means the money in the bank.** Members' savings are a separate figure.
- **Money must be easy to read and check:** tabular (aligned) figures, right-aligned money columns, clear totals. Colour carries meaning for money (money in or paid vs overdue, loss or destructive) and shouldn't be used only for decoration.
- **Light and dark themes** both needed.

## 10. The current look (for reference)

The current design is called "the Bahi-Khata" (a South Asian account book):
- Colours taken from the seal: navy (#244272) for actions, links and icons; sun-gold (#E79B28) only for things that need attention (the backup reminder, unsaved changes); steel blue-greys for the background, panels and rules; green for money in, paid or present; rose for overdue, loss and destructive actions.
- Fonts: Zilla Slab (a slab serif) for headings, Public Sans for everything else, with tabular figures.
- Ledger styling: a double rule under page titles and table heads, a thin rule beside money columns, a single rule above and a double rule below totals, zebra-striped rows, and a 3px navy "binding" line along the top of some panels.
- Soft UI (neumorphism) at a moderate strength: panels raised out of a grey background, fields pressed in, tables kept flat. Very tight 3px corners. The Login screen is flat, without the soft UI.
- Compact: 13px body text and tight table rows.

Preferences the owner has shown so far: they like the seal's colours, the zebra-striped tables, compact type and tight corners. They have rejected new logo designs. Treat these as a starting point to respect or argue against, not as fixed rules.

## 11. What to deliver

- A visual direction: colour, type, spacing, elevation and components, as tokens that map onto Tailwind and shadcn/ui, in light and dark.
- The app shell (sidebar and header) and every screen above, the most important first: **Dashboard, the Add New Meeting dialog, Member Details, Meetings, Loans**, then Members, Profit Distribution, Reports, Reserve Fund, Budget, Audit Log, Settings, Login details and Login.
- Key states: empty lists, loading, overdue and defaulted loans, a member who has left, unsaved settings, destructive confirmations, a distributed year vs a preview.
