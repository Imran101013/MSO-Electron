# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm run dev` — start the Vite dev server only (http://localhost:8080), browser-only, no Electron/DB access (`window.electronAPI` is undefined, so `dbQuery` calls resolve to `[]` and login is disabled).
- `npm run electron:dev` — runs Vite and Electron together (`concurrently` + `wait-on`); this is the real way to run the app locally since all data access requires the Electron main process.
- `npm run build` — `vite build` (renderer bundle only, into `dist/`).
- `npm run build:dev` — same build in development mode.
- `npm run electron:build` — builds the renderer then packages the desktop app via `electron-builder` into `release/` (NSIS installer on Windows, code signing disabled).
- `npm run lint` — ESLint over the whole repo (flat config in `eslint.config.js`).
- `npm run preview` — preview the built `dist/` output via Vite.
- `npm run seed:sample` — fills an *empty* database (Settings → Clear all records first; it refuses otherwise) with dummy records that exercise every feature: cut-over 31/12/2024 via the real Excel import, 23 meetings Jan 2025–Nov 2026 (all four attendance marks) and the next two scheduled, loans in every state, reserve entries, two members who leave MSO (Shahid in March 2026 with a bank charge on his cheque, Rizwan in November 2026 with part of his loan left owing), the 2024 AGM distributed and 2025 left to distribute. It runs the app hidden on its own Vite server and enters everything through the app's own hooks (`scripts/sample-data/seed.cjs`; records in `data.cjs`), using the money rules saved in the dev app's Settings (read from a copy of its `%APPDATA%/Mso-connect` profile, since settings live in localStorage, not the database).
- There is no test runner configured in this repo (no test script, no test files).

## Architecture

This is an **Electron desktop app** (product name "MSO", formerly "Hilal Connect": the localStorage keys `hc_settings_v1` and `Mso_connect_token` and the package name `Mso-connect` keep the old naming, and renaming the keys would lose saved settings and sessions) wrapping a Vite + React 18 + TypeScript SPA. It manages a savings/microfinance organization's members, budgets, loans, reserve fund, meetings, and profit distribution.

### Two-process split and the data layer

All application data lives in a **local PostgreSQL database** (`mso-db`), accessed *only* from the Electron main process via `pg.Pool` — never directly from the renderer. The renderer talks to it through a generic IPC bridge:

- `electron/main.cjs` — main process: owns the `pg.Pool`, registers `ipcMain.handle('db-query', ...)` (runs arbitrary parameterized SQL) plus auth handlers (`auth-login`, `auth-verify`, `auth-update-account`), backup/restore, WhatsApp text sharing, the cut-over import (`electron/openingBalances.cjs`), and saving a year's report PDFs (`reports-pick-folder`, `reports-save`, `reports-open-folder`: the renderer may only write `.pdf` files into a subfolder of the folder the user picked).
- First start on a new PC (`ensureDatabase()` in `main.cjs`, before `ensureSchema()`): PostgreSQL must already be installed (localhost:5432, user/password `postgres`). If `mso-db` is missing it is created; if it has no tables, `electron/schema.sql` (a cleaned `pg_dump --schema-only` of mso-db, no records) is run; if `users` is empty, the starting login `admin` / `admin123` is added. Each step is skipped when its target exists. A clear error box explains a missing server or refused password. `MSO_DB_NAME` points the app at a throwaway database for testing.
- `electron/preload.cjs` — exposes `window.electronAPI` (`dbQuery`, `login`, `verifyToken`, `updateAccount`, backup/restore, `shareWhatsApp`, the opening-balance calls, `clearRecords`, `pickReportsFolder` / `saveReports` / `openReportsFolder`) via `contextBridge`, with `contextIsolation: true` / `nodeIntegration: false`. Each entry here has a matching `ipcMain.handle` in `main.cjs`; add and remove them in pairs.
- `src/lib/db.ts` — renderer-side `dbQuery(sql, params)` helper that calls `window.electronAPI.dbQuery` and throws on `{error}`.
- Feature hooks in `src/hooks/` (`useMembers`, `useLoans`, `useContributions`, `useAttendance`, `useMeetings`, `useReserveTransactions`, `useMemberPayouts`) each own one table's CRUD by writing raw SQL through `dbQuery`, plus local `useState` + toast notifications. There is no ORM and no query-caching layer for this data (React Query is installed and provided at the app root, but these hooks manage their own state directly).
- `src/contexts/OrganizationContext.tsx` composes all of the above hooks into one provider (member budgets, loans, contributions, attendance, meetings, reserve transactions, profit distribution) and is the primary state surface most pages consume.
- A member who leaves MSO is settled, never deleted (a member with any records can't be deleted). `src/utils/settlement.ts` (`planSettlement`) works out the payout: the year's absence charges so far, loans set off against savings oldest first, the bank charge on the cheque, and the committee's choice when the loans are more than the savings (paid now / stays owing / defaulted). `recordSettlement` in `src/hooks/useMemberPayouts.ts` saves it in one guarded statement: a `member_payouts` row, set-off rows in `loan_installments` (`payout_id`, `from_savings`), the loans, and `members.total_budget` / `left_on`. A dividend credited after leaving (kind `balance`) is settled the same way. The ledger (`utils/accounting.ts`) turns these into the `leaving_charge`, `loan_offset` and `payout` entries; the leavers' charges count in that year's profit (`profit_distributions.leaver_charges`). Undo is from the Audit Log (`payoutUndo` in `src/lib/auditUndo.ts`).
- Long records stay short by **open years**: a year up to the last `profit_distributions.profit_year` has been shared out at an AGM (closed); later years are open (all years are open before the first AGM). `src/lib/openYears.ts` (`useSettledYear`, `settledYearOf`, `groupByYear`) and `src/components/YearGroups.tsx` show a list by year, newest first, each year with a summary line: open years in full, closed years folded into their line (a click flips either), each year paged on its own. Used for All Meetings, the Reserve transactions, the member savings tab and the Budget chart (open years, with an All years switch). Reports open on the period "Open years" (`resolvePeriod` in `src/pages/Reports.tsx`); the Audit Log filters by year and member name in its SQL (`useAuditLog`). Profit Distribution's "Save the … reports" writes a distributed year's main PDFs into a folder "MSO <year> reports" (`saveReports` in `src/contexts/ReportViewerContext.tsx`, which refreshes the data before building them).

### Auth model

Auth is custom, not Supabase Auth. MSO has **one shared login and no roles or administrator**: anyone with the username and password signs in with full access. `auth-login` looks up `public.users` by username (stored in `users.email`; it may or may not be an email address, matched case-insensitively) and checks the password with bcrypt; `public.user_roles` is no longer consulted. `AuthContext`'s `isAdmin` is simply "signed in", kept for the edit controls that check it. The login details (name shown in the app, username, password) are changed on the Login details page (`src/pages/ChangePassword.tsx`, route `/change-password`, the key button in the header) through `auth-update-account`, which requires the current password and returns a fresh token. A JWT is issued (`JWT_SECRET` hardcoded in `main.cjs` — placeholder, meant to be changed for production) and cached in `localStorage` (`Mso_connect_token`); `auth-verify` validates it on app load. There is no signup or password-reset screen.

### History: Lovable / Supabase

This project began as a Lovable-generated Supabase app and has since moved entirely to the local Postgres/Electron-IPC model above. All Supabase code, migrations and keys have been removed (they are in git history before the clean-up commit); `electron/schema.sql` is now the source of the database structure. Member photos are kept in `members.profile_picture` as a small JPEG data URL (`src/lib/memberPhoto.ts`: centre-cropped to 256×256), so they work offline and are in every backup. The `profiles` and `user_roles` tables are leftovers from that era that nothing reads (`user_roles` is still carried in backups).

### Frontend structure

- `src/App.tsx` — provider stack (`QueryClientProvider` → `TooltipProvider` → `AuthProvider` → `SettingsProvider` → `ThemeApplier` → `OrganizationProvider`) and `HashRouter` routes (hash routing because this is a packaged file:// Electron app, not served from a domain). Authenticated routes are wrapped in `Layout` + `ProtectedRoute`; unauthenticated users only ever see `/login`.
- `src/components/Layout.tsx` — sidebar shell and top header, shown whenever someone is signed in.
- `src/pages/*` — one page per route/nav item; most are large (10-30KB) single-file feature screens that call into the `OrganizationContext` hooks directly rather than sub-composing many components.
- `src/components/ui/` — shadcn/ui primitives (Radix-based), configured via `components.json`; treat as generated/vendored, prefer composing them over editing them directly. Only the ones in use are kept; add another with the shadcn CLI (`npx shadcn@latest add <name>`), which also installs its Radix package.
- Fonts: Public Sans (text and tabular figures) and Zilla Slab (headings) are bundled from `@fontsource` (imported in `src/main.tsx`), so the app looks the same offline. Don't add web-font links.
- `src/config/organization.ts` — static organization-wide constants (loan interest rate, pagination sizes, PK phone-number regex patterns, date/currency formats). `src/contexts/SettingsContext.tsx` seeds its runtime `Settings` (persisted to `localStorage` under `hc_settings_v1`) from these defaults and lets the UI override them (e.g. theme, items-per-page) — check `SettingsContext` for the value actually in effect, not just the static config.
- `src/utils/pdfReports.ts` — PDF generation (via `jspdf` and `jspdf-autotable`) backing the Reports page. The Cash Book prints each meeting's contributions as one line (the run of RV vouchers, the number of members and the total banked); the Member Account Statement opens with a year-by-year savings table.
- Path alias `@` → `src/` (configured in both `vite.config.ts` and `tsconfig`).

### Build/packaging notes

- `vite.config.ts` sets `base: './'` in production so the built `index.html` in `dist/` resolves assets correctly when loaded via `loadFile` from Electron's `file://` context (dev mode instead loads `http://localhost:8080`).
- `electron-builder` config lives inline in `package.json` (`"build"` key): Windows NSIS target, output to `release/` (gitignored), icon at `build/icon.ico` (made from the seal by `npm run generate-icon`), code signing disabled. The installer is `release/MSO Setup <version>.exe`.
