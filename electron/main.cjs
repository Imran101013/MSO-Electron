const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { Pool, Client, types } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const JWT_SECRET = 'Mso-connect-secret-key-change-in-production';

// Return DATE/TIMESTAMP columns as the raw string Postgres sends instead of a JS Date.
// pg's default parsing converts them to local-time Date objects, which both breaks any
// code expecting a string (e.g. `.split('T')`) and silently shifts calendar dates by a
// day when reformatted through UTC (Date object at local midnight -> toISOString()).
types.setTypeParser(1082, (val) => val); // date
types.setTypeParser(1114, (val) => val); // timestamp without time zone
types.setTypeParser(1184, (val) => val); // timestamp with time zone

// pg returns NUMERIC/DECIMAL columns (every money amount in this schema) as strings by
// default, to avoid float precision loss on values too large for a JS number. This app
// treats amounts as plain JS numbers everywhere once fetched (Math.round(...*100)/100
// arithmetic, .toLocaleString() formatting, reduce() sums), so leaving them as strings
// makes `sum + row.amount`-style reductions silently do string concatenation instead of
// addition as soon as more than one row is summed. Amounts here stay well within safe
// float precision (PKR figures at 2 decimal places), so parsing eagerly is safe.
types.setTypeParser(1700, (val) => parseFloat(val)); // numeric/decimal

// The local PostgreSQL server. MSO_DB_NAME only exists so a test can point the app at a
// throwaway database; installs always use mso-db.
const DB_CONFIG = {
  host: 'localhost',
  port: 5432,
  user: 'postgres',       // change to your pgAdmin username
  password: 'postgres',   // change to your pgAdmin password
};
const DB_NAME = process.env.MSO_DB_NAME || 'mso-db';

const pool = new Pool({ ...DB_CONFIG, database: DB_NAME });

pool.on('error', (err) => console.error('Idle pool client error:', err));

// The database stopped while MSO was open: said in words, as no save or load can work until it is back.
const DB_DOWN = new Set(['ECONNREFUSED', 'ECONNRESET', '57P01', '57P03']);
const queryProblem = (err) =>
  DB_DOWN.has(err.code) ? 'The database is not running, so this was not done. Restart the computer, then open MSO again.' : err.message;

// Generic DB query handler
ipcMain.handle('db-query', async (_, { sql, params, actor }) => {
  let client;
  try {
    client = await pool.connect();
    // Pooled clients are reused across requests, so this session variable is set
    // unconditionally on every call (never skipped when actor is missing) — otherwise
    // a later request without an actor would inherit a previous caller's identity.
    await client.query("SELECT set_config('app.current_user', $1, false)", [actor || 'unknown']);
    const result = await client.query(sql, params);
    return { rows: result.rows };
  } catch (err) {
    return { error: queryProblem(err) };
  } finally {
    client?.release();
  }
});

// Tables that participate in JSON backup/restore, in FK-safe (parent-first) order.
const BACKUP_TABLES = [
  'users', 'user_roles', 'members', 'meetings', 'upcoming_meetings', 'bank_profits', 'account_charges',
  'loans', 'loan_schedule', 'member_payouts', 'loan_installments', 'loan_penalties', 'monthly_contributions',
  'attendance', 'reserve_transactions', 'profit_distributions', 'profit_allocations',
  'audit_log', 'app_config',
];

// Saves every table to one JSON file. Written beside it and renamed once complete, so a full disk or a
// USB drive pulled out never leaves half a backup, or destroys the one being replaced.
async function writeBackup(filePath) {
  const partFile = `${filePath}.part`;
  let client;
  try {
    client = await pool.connect();
    // Every table as it was at one moment.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tables = {};
    for (const table of BACKUP_TABLES) {
      const result = await client.query(`SELECT * FROM public.${table}`);
      tables[table] = result.rows;
    }
    await client.query('COMMIT');
    const payload = { version: 1, exportedAt: new Date().toISOString(), tables };
    fs.writeFileSync(partFile, JSON.stringify(payload, null, 2), { encoding: 'utf-8', flush: true });
    fs.renameSync(partFile, filePath);
  } catch (err) {
    await client?.query('ROLLBACK').catch(() => {});
    fs.rmSync(partFile, { force: true });
    throw err;
  } finally {
    client?.release();
  }
}

// Back up now: to a file the user picks.
ipcMain.handle('db-backup', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Backup Database',
    defaultPath: `mso-backup-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'MSO Backup', extensions: ['json'] }],
  });
  if (canceled || !filePath) return { canceled: true };
  try {
    await writeBackup(filePath);
    return { success: true, path: filePath };
  } catch (err) {
    return { error: queryProblem(err) };
  }
});

// The day's automatic backup.
const autoBackup = require('./autoBackup.cjs').createAutoBackup({ app, ipcMain, dialog, shell, pool, writeBackup });

// Restore: truncate all known tables and re-insert rows from a chosen JSON backup file.
ipcMain.handle('db-restore', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Restore Database',
    properties: ['openFile'],
    filters: [{ name: 'MSO Backup', extensions: ['json'] }],
  });
  if (canceled || !filePaths[0]) return { canceled: true };

  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(filePaths[0], 'utf-8'));
  } catch {
    return { error: 'Could not read or parse the selected backup file.' };
  }
  if (!payload || typeof payload.tables !== 'object') {
    return { error: 'Selected file is not a valid MSO backup.' };
  }
  const usersInBackup = payload.tables['users'];
  if (!Array.isArray(usersInBackup) || usersInBackup.length === 0) {
    return { error: 'Backup contains no users — restore aborted to prevent lockout.' };
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(`TRUNCATE TABLE ${BACKUP_TABLES.map((t) => `public.${t}`).join(', ')} CASCADE`);
    for (const table of BACKUP_TABLES) {
      let rows = payload.tables[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      // Backups made while members had a registration number: a member with one was brought in
      // by the opening-balances import, which is what is_opening records now.
      if (table === 'members' && 'register_no' in rows[0]) {
        rows = rows.map(({ register_no, ...m }) => ({ ...m, is_opening: m.is_opening ?? (register_no !== null && register_no !== undefined) }));
      }
      const columns = Object.keys(rows[0]);
      const columnList = columns.map((c) => `"${c}"`).join(', ');
      const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
      const insertSql = `INSERT INTO public.${table} (${columnList}) VALUES (${placeholders})`;
      for (const row of rows) {
        await client.query(insertSql, columns.map((c) => row[c]));
      }
    }
    await settleOldLoanTerms(client);
    await client.query('COMMIT');
    return { success: true };
  } catch (err) {
    await client?.query('ROLLBACK').catch(() => {});
    return { error: queryProblem(err) };
  } finally {
    client?.release();
  }
});

// Cut-over from the paper registers: opening-balances template, import, removal, and clearing
// all records (for test data).
require('./openingBalances.cjs').register({ ipcMain, dialog, pool });

// Longest raw message that is typed into WhatsApp via the URI. encodeURIComponent triples the
// size of backticks (used in monospace blocks) and other characters, so we check the raw length
// rather than the encoded length — the WhatsApp desktop app decodes the URI itself and handles
// much longer strings than the encoded form would suggest.
const MAX_LINK_TEXT = 2500;

// Share text through WhatsApp: the desktop app if one is registered for whatsapp:// links,
// otherwise WhatsApp Web. With a phone number the chat with that number opens; without one
// the user picks the recipient. The renderer supplies only the message and number; the URL
// is built here so this can't be used to open arbitrary links.
async function openWhatsApp(text, phone) {
  let number = '';
  if (phone) {
    // Accept 03001234567, +92 300 1234567 or 923001234567; WhatsApp wants 923001234567.
    const digits = String(phone).replace(/\D/g, '');
    number = digits.startsWith('0') && digits.length === 11 ? `92${digits.slice(1)}` : digits;
    if (number.length < 10 || number.length > 15) return { error: 'The phone number is not valid for WhatsApp.' };
  }
  // A long message (a meeting record with every member's figures) can be cut off or refused when
  // Windows hands the link to WhatsApp, so it goes on the clipboard instead and WhatsApp opens on
  // the chat, ready for Ctrl+V. Check raw length: backticks in monospace blocks encode to %60,
  // tripling their size and pushing encoded length over the limit even for short messages.
  const copied = text.length > MAX_LINK_TEXT;
  if (copied) clipboard.writeText(text);
  const encoded = copied ? '' : encodeURIComponent(text);
  const query = `${number ? `phone=${number}&` : ''}text=${encoded}`;
  try {
    if (app.getApplicationNameForProtocol('whatsapp://')) {
      await shell.openExternal(`whatsapp://send?${query}`);
      return { opened: 'app', copied };
    }
    await shell.openExternal(`https://web.whatsapp.com/send?${query}`);
    return { opened: 'web', copied };
  } catch (err) {
    return { error: err.message };
  }
}

ipcMain.handle('share-whatsapp', async (_, { text, phone }) => {
  if (typeof text !== 'string' || !text.trim()) return { error: 'There is nothing to share.' };
  return openWhatsApp(text, phone);
});

// A distributed year's reports, saved as PDFs for the committee's file (Profit Distribution page).
// The folder is the one picked here: the page can write only into a folder the user chose.
let reportsFolder = null;
let reportsSavedIn = null;
const safeName = (name) => String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim();

ipcMain.handle('reports-pick-folder', async (_, { title }) => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: typeof title === 'string' && title ? title : 'Choose a folder for the reports',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths[0]) return { canceled: true };
  reportsFolder = filePaths[0];
  return { folder: reportsFolder };
});

ipcMain.handle('reports-save', async (_, { subfolder, files }) => {
  if (!reportsFolder) return { error: 'Choose a folder first.' };
  if (!Array.isArray(files) || files.length === 0) return { error: 'There are no reports to save.' };
  try {
    const dir = subfolder ? path.join(reportsFolder, safeName(subfolder) || 'Reports') : reportsFolder;
    fs.mkdirSync(dir, { recursive: true });
    for (const f of files) {
      const name = safeName(path.basename(String(f.name)));
      if (!name.toLowerCase().endsWith('.pdf')) return { error: `Not a PDF: ${name}` };
      fs.writeFileSync(path.join(dir, name), Buffer.from(f.data));
    }
    reportsSavedIn = dir;
    return { folder: dir };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('reports-open-folder', async () => {
  if (!reportsSavedIn) return { error: 'No reports have been saved yet.' };
  const problem = await shell.openPath(reportsSavedIn);
  return problem ? { error: problem } : { success: true };
});

// Members' account statements (Send statements, on the Members page), sent one at a time to each
// member's WhatsApp. Nothing is kept: a statement can be made again at any time from the records.
// The PDF is written to a temporary folder only because the clipboard can hold a file, not bytes;
// statements left there from an hour ago or more are removed when the next one is made. The page
// gives only the file name; the folder is fixed here, and only a statement made here can be sent.
const statementsDir = () => path.join(app.getPath('temp'), 'MSO statements');
const statementFiles = new Set();
const STATEMENT_KEEP_MS = 60 * 60 * 1000;

function clearOldStatements() {
  let names = [];
  try {
    names = fs.readdirSync(statementsDir());
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(statementsDir(), name);
    try {
      if (Date.now() - fs.statSync(file).mtimeMs >= STATEMENT_KEEP_MS) {
        fs.rmSync(file, { force: true });
        statementFiles.delete(file);
      }
    } catch {
      // In use or already gone: left for next time.
    }
  }
}

ipcMain.handle('statement-prepare', async (_, { file: f }) => {
  if (!f || !f.data) return { error: 'There is no statement to send.' };
  try {
    clearOldStatements();
    const name = safeName(path.basename(String(f.name)));
    if (!name.toLowerCase().endsWith('.pdf')) return { error: `Not a PDF: ${name}` };
    fs.mkdirSync(statementsDir(), { recursive: true });
    const file = path.join(statementsDir(), name);
    fs.writeFileSync(file, Buffer.from(f.data));
    statementFiles.add(file);
    return { path: file };
  } catch (err) {
    return { error: err.message };
  }
});

// Puts a file on the clipboard the way File Explorer's Copy does, so Ctrl+V in a WhatsApp chat
// attaches it. Electron's clipboard can't hold a file on Windows, so PowerShell's Set-Clipboard
// does it; the path goes in through an environment variable, never into the command itself.
function copyFileToClipboard(file) {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:MSO_CLIPBOARD_FILE'],
      { env: { ...process.env, MSO_CLIPBOARD_FILE: file }, windowsHide: true, timeout: 15000 },
      (err) => resolve(!err),
    );
  });
}

// A member's statement to their WhatsApp: the file goes on the clipboard and their chat opens with
// the covering message typed in, so Ctrl+V attaches the statement. If the clipboard can't take it,
// File Explorer shows the file, to drag into the chat.
ipcMain.handle('share-whatsapp-file', async (_, { text, phone, file }) => {
  if (typeof text !== 'string' || !text.trim()) return { error: 'There is nothing to share.' };
  // A longer message would go on the clipboard in place of the file (see openWhatsApp).
  if (text.length > MAX_LINK_TEXT) return { error: 'The message is too long to send with a file.' };
  if (typeof file !== 'string' || !statementFiles.has(file) || !fs.existsSync(file)) {
    return { error: 'The statement was not found. Send it again.' };
  }
  const attached = await copyFileToClipboard(file);
  if (!attached) shell.showItemInFolder(file);
  const res = await openWhatsApp(text, phone);
  return res.error ? res : { ...res, attached };
});

// Each loan has its own duration (term_months), entered when it is issued. Before that, every loan
// ran for one year whatever term_months held (the column began with a default of 1 and was not
// read). The first time a database is opened by this version, and when a backup made before it is
// restored, those loans are set to 12 months. The app_config marker records that this is done, so
// loans issued afterwards for other durations are left alone.
const LOAN_TERMS_SETTLED = 'loan_terms_settled';
async function settleOldLoanTerms(client) {
  const { rowCount } = await client.query('SELECT 1 FROM public.app_config WHERE key = $1', [LOAN_TERMS_SETTLED]);
  if (rowCount) return;
  await client.query('UPDATE public.loans SET term_months = 12 WHERE term_months <> 12');
  await client.query('INSERT INTO public.app_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [LOAN_TERMS_SETTLED, 'true']);
}

// First start on a new computer: PostgreSQL is installed, but MSO's database, tables and login
// are not there yet. Creates whichever of them is missing and leaves anything that exists alone,
// so it does nothing on a computer that already has them.
const FIRST_LOGIN = { username: 'admin', password: 'admin123', fullName: 'MSO' };

async function ensureDatabase() {
  // The database itself (3D000: it does not exist). Created from the server's own "postgres" database.
  try {
    const probe = await pool.connect();
    probe.release();
  } catch (err) {
    if (err.code !== '3D000') throw err;
    const admin = new Client({ ...DB_CONFIG, database: 'postgres' });
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE "${DB_NAME.replace(/"/g, '""')}"`);
    } catch (createErr) {
      if (createErr.code !== '42P04') throw createErr; // created meanwhile
    } finally {
      await admin.end();
    }
  }

  // The tables, from electron/schema.sql, on a client of its own (the file is plain SQL, run whole,
  // in one transaction: either every table is made or none is).
  const check = await pool.query("SELECT to_regclass('public.users') IS NOT NULL AS ready");
  if (!check.rows[0].ready) {
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    const setup = new Client({ ...DB_CONFIG, database: DB_NAME });
    await setup.connect();
    try {
      await setup.query('BEGIN');
      await setup.query(sql);
      await setup.query('COMMIT');
    } catch (setupErr) {
      await setup.query('ROLLBACK').catch(() => {});
      throw setupErr;
    } finally {
      await setup.end();
    }
  }

  // A login to open the app with, only when there is none at all; it is changed on the
  // Login details page after the first sign-in.
  const users = await pool.query('SELECT count(*)::int AS n FROM public.users');
  if (users.rows[0].n === 0) {
    await pool.query(
      'INSERT INTO public.users (email, password_hash, full_name) VALUES ($1, $2, $3)',
      [FIRST_LOGIN.username, await bcrypt.hash(FIRST_LOGIN.password, 10), FIRST_LOGIN.fullName]
    );
  }
}

// Idempotently create/alter tables this app owns on its local Postgres instance.
// There is no separate migration runner wired to this database, so schema changes
// for newer app versions are applied here on every startup.
async function ensureSchema() {
  const client = await pool.connect();
  try {
    await client.query(`
      ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS term_months INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE public.loans ALTER COLUMN term_months SET DEFAULT 12;
      ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS interest_rate DECIMAL(5,2) NOT NULL DEFAULT 0;
      ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS total_payable DECIMAL(12,2);
      UPDATE public.loans SET total_payable = amount WHERE total_payable IS NULL;
      ALTER TABLE public.loans ALTER COLUMN total_payable SET NOT NULL;
      ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS penalty_per_month DECIMAL(12,2) NOT NULL DEFAULT 500;

      -- A member not at a meeting is either absent or on leave (excused: their contribution was
      -- sent, and the absence charge and attendance figures don't count it). present stays false.
      ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS on_leave BOOLEAN NOT NULL DEFAULT false;
      -- Or out of station (away from the city): never an absence either, with or without a
      -- contribution sent, and no need to ask beforehand. One mark only, so never also present or on leave.
      ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS out_of_station BOOLEAN NOT NULL DEFAULT false;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_out_of_station_alone') THEN
          ALTER TABLE public.attendance ADD CONSTRAINT attendance_out_of_station_alone CHECK (NOT (out_of_station AND (present OR on_leave)));
        END IF;
      END $$;

      -- Late penalties charged after a loan's due date; remaining_amount includes them.
      CREATE TABLE IF NOT EXISTS public.loan_penalties (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        loan_id UUID REFERENCES public.loans(id) ON DELETE CASCADE NOT NULL,
        penalty_month INTEGER NOT NULL,
        charge_date DATE NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
        UNIQUE (loan_id, penalty_month)
      );

      ALTER TABLE public.monthly_contributions ADD COLUMN IF NOT EXISTS notes TEXT;

      -- Where a meeting was held, recorded with it and shared in the WhatsApp meeting record.
      -- Meetings recorded before this have none; the record falls back to the venue it was
      -- scheduled with, if that is still there.
      ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS venue TEXT;

      -- Settings that belong to the books rather than to one computer (e.g. the cut-over date
      -- from the paper registers), so backups and restores carry them.
      CREATE TABLE IF NOT EXISTS public.app_config (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
      );
      -- Opening balances brought forward from the paper registers at the cut-over date
      -- (electron/openingBalances.cjs): members flagged as brought in by the import, a flagged
      -- opening savings row, and loans that were already open at the cut-over.
      ALTER TABLE public.members ADD COLUMN IF NOT EXISTS is_opening BOOLEAN NOT NULL DEFAULT false;
      -- Members no longer have a registration number. Those that had one were brought in by the
      -- import, so they keep that as the flag before the column goes.
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'members' AND column_name = 'register_no') THEN
          UPDATE public.members SET is_opening = true WHERE register_no IS NOT NULL AND NOT is_opening;
          DROP INDEX IF EXISTS public.members_register_no_key;
          ALTER TABLE public.members DROP COLUMN register_no;
        END IF;
      END $$;
      -- A member's CNIC number (optional), kept as 12345-1234567-1. Members no longer take an email
      -- address; any already saved stays in the column.
      ALTER TABLE public.members ADD COLUMN IF NOT EXISTS cnic TEXT;
      ALTER TABLE public.monthly_contributions ADD COLUMN IF NOT EXISTS is_opening BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS opening_as_at DATE;
      -- The day the committee marked a loan defaulted: late penalties stop then (utils/loanPenalty.ts)
      -- and the accounts provide for it from then. Loans marked before the date was kept get the
      -- cut-over date if they came from the registers, otherwise the day this first runs, so no
      -- penalty already charged is removed and none is added.
      ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS defaulted_on DATE;
      -- The bank's charge on the cheque withdrawal for a loan above the limit in Settings: taken from
      -- the account on the loan date and repaid by the member with the loan (no interest on it).
      ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS bank_charge DECIMAL(12,2) NOT NULL DEFAULT 0;
      UPDATE public.loans SET defaulted_on = COALESCE(opening_as_at, CURRENT_DATE) WHERE status = 'defaulted' AND defaulted_on IS NULL;
      -- Year-end profit distribution (utils/yearEndProfit.ts): the year it is for and how its
      -- total is made up; per member, the savings it was shared on and the absence penalty taken.
      -- Rows without profit_year are earlier bank-profit-only distributions.
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS profit_year INTEGER;
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS bank_profit DECIMAL(12,2);
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS loan_interest DECIMAL(12,2) NOT NULL DEFAULT 0;
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS loan_penalties DECIMAL(12,2) NOT NULL DEFAULT 0;
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS absence_penalties DECIMAL(12,2) NOT NULL DEFAULT 0;
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS absence_fine DECIMAL(12,2);
      ALTER TABLE public.profit_allocations ADD COLUMN IF NOT EXISTS gross_amount DECIMAL(12,2);
      ALTER TABLE public.profit_allocations ADD COLUMN IF NOT EXISTS absences INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE public.profit_allocations ADD COLUMN IF NOT EXISTS absence_penalty DECIMAL(12,2) NOT NULL DEFAULT 0;
      ALTER TABLE public.profit_allocations ADD COLUMN IF NOT EXISTS savings_basis DECIMAL(12,2);
      CREATE UNIQUE INDEX IF NOT EXISTS profit_distributions_year_key ON public.profit_distributions (profit_year) WHERE profit_year IS NOT NULL;

      -- The bank's profit on the account, recorded with the meeting at which it is reported, dated
      -- the day the bank credited it, and shared out at the next July AGM (profit_year). An opening
      -- row (is_opening) is the paper registers' bank profit for the year not yet shared at the
      -- cut-over. A distribution whose bank profit came from these rows has bank_profit_recorded set,
      -- so the books don't count that money a second time on the AGM date.
      CREATE TABLE IF NOT EXISTS public.bank_profits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        meeting_id UUID REFERENCES public.meetings(id) ON DELETE SET NULL,
        amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
        credited_on DATE NOT NULL,
        profit_year INTEGER NOT NULL,
        is_opening BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS bank_profits_year_idx ON public.bank_profits (profit_year);
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS bank_profit_recorded BOOLEAN NOT NULL DEFAULT false;

      -- The bank's own charges on the account that belong to no member and no cheque
      -- (src/hooks/useAccountCharges.ts): the SMS alert charge, taken once a year, and the charge
      -- for each cheque book MSO orders. Recorded like bank profit, with the meeting at which they
      -- are reported and dated the day the bank took them; they come off the profit of their
      -- profit_year before it is shared at the AGM (user, 2026-12-17). Not the charge on a cheque
      -- withdrawal above the limit in Settings (loans.bank_charge, member_payouts.bank_charge and the
      -- reserve fund's "Bank" expense rows), which the borrower, leaver or reserve fund pays.
      CREATE TABLE IF NOT EXISTS public.account_charges (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        meeting_id UUID REFERENCES public.meetings(id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('sms', 'cheque_book', 'other')),
        amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
        charged_on DATE NOT NULL,
        profit_year INTEGER NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS account_charges_year_idx ON public.account_charges (profit_year);
      -- Any other charge the bank takes ('other'), with a description of what it was for (user, 2026-12-31).
      ALTER TABLE public.account_charges ADD COLUMN IF NOT EXISTS description TEXT;
      ALTER TABLE public.account_charges DROP CONSTRAINT IF EXISTS account_charges_kind_check;
      ALTER TABLE public.account_charges ADD CONSTRAINT account_charges_kind_check CHECK (kind IN ('sms', 'cheque_book', 'other'));
      -- The year's bank charges, taken off its profit before the split (part of total_profit).
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS bank_charges DECIMAL(12,2) NOT NULL DEFAULT 0;

      -- A member who leaves MSO is settled, not deleted (src/hooks/useMemberPayouts.ts): left_on is
      -- the day they left. Each settlement is a member_payouts row: on leaving ('leaving': the year's
      -- absence charges so far, loans set off against their savings, the bank charge on the cheque
      -- and the cheque itself), or later ('balance': a dividend credited at the AGM after they left,
      -- paid out). A negative cheque_amount is money received from the member. Loan repayments made
      -- by the settlement carry its payout_id; from_savings marks a loan set off against savings
      -- (no money moved), the others are the rest of a loan the member paid in cash.
      ALTER TABLE public.members ADD COLUMN IF NOT EXISTS left_on DATE;
      CREATE TABLE IF NOT EXISTS public.member_payouts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
        payout_date DATE NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('leaving', 'balance')),
        savings_before DECIMAL(12,2) NOT NULL DEFAULT 0,
        absence_year INTEGER,
        absences INTEGER NOT NULL DEFAULT 0,
        absence_fine DECIMAL(12,2) NOT NULL DEFAULT 0,
        absence_charge DECIMAL(12,2) NOT NULL DEFAULT 0,
        loans_owed DECIMAL(12,2) NOT NULL DEFAULT 0,
        loan_offset DECIMAL(12,2) NOT NULL DEFAULT 0,
        loan_paid_cash DECIMAL(12,2) NOT NULL DEFAULT 0,
        loans_left DECIMAL(12,2) NOT NULL DEFAULT 0,
        shortfall_choice TEXT CHECK (shortfall_choice IN ('paid', 'owing', 'defaulted')),
        bank_charge DECIMAL(12,2) NOT NULL DEFAULT 0,
        cheque_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        cheque_no TEXT,
        notes TEXT,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS member_payouts_member_idx ON public.member_payouts (member_id);
      ALTER TABLE public.loan_installments ADD COLUMN IF NOT EXISTS payout_id UUID REFERENCES public.member_payouts(id);
      ALTER TABLE public.loan_installments ADD COLUMN IF NOT EXISTS from_savings BOOLEAN NOT NULL DEFAULT false;
      -- The absence charges taken from members who left during the profit year, part of its total.
      ALTER TABLE public.profit_distributions ADD COLUMN IF NOT EXISTS leaver_charges DECIMAL(12,2) NOT NULL DEFAULT 0;

      ALTER TABLE public.reserve_transactions DROP CONSTRAINT IF EXISTS reserve_transactions_transaction_type_check;
      ALTER TABLE public.reserve_transactions ADD CONSTRAINT reserve_transactions_transaction_type_check
        CHECK (transaction_type IN ('donation', 'expense', 'profit_allocation', 'opening', 'registration_fee', 'membership_charge', 'documentation_fee'));
      -- The registration fee a new member pays in full on joining (the amount in Settings), which goes
      -- to the reserve fund (src/hooks/useMembers.ts). It belongs to the member: one fee per member
      -- record (a former member who joins again is a new record and pays again), and it goes with a
      -- member deleted as added by mistake.
      ALTER TABLE public.reserve_transactions ADD COLUMN IF NOT EXISTS member_id UUID REFERENCES public.members(id) ON DELETE CASCADE;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reserve_transactions_registration_fee_member') THEN
          ALTER TABLE public.reserve_transactions ADD CONSTRAINT reserve_transactions_registration_fee_member
            CHECK (transaction_type <> 'registration_fee' OR member_id IS NOT NULL);
        END IF;
      END $$;
      CREATE UNIQUE INDEX IF NOT EXISTS reserve_transactions_registration_fee_key ON public.reserve_transactions (member_id)
        WHERE transaction_type = 'registration_fee';
      -- The leaving charge (src/utils/settlement.ts): a member who leaves MSO pays one fixed amount, set
      -- in Settings, taken from their savings into the reserve fund. membership_years and _rate are
      -- filled only on settlements made when it was a rate for each year in MSO (before 31/12/2026).
      -- The reserve fund's 'membership_charge' row belongs to the settlement and goes when it is undone.
      ALTER TABLE public.member_payouts ADD COLUMN IF NOT EXISTS membership_years INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE public.member_payouts ADD COLUMN IF NOT EXISTS membership_rate DECIMAL(12,2) NOT NULL DEFAULT 0;
      ALTER TABLE public.member_payouts ADD COLUMN IF NOT EXISTS membership_charge DECIMAL(12,2) NOT NULL DEFAULT 0;
      ALTER TABLE public.reserve_transactions ADD COLUMN IF NOT EXISTS payout_id UUID REFERENCES public.member_payouts(id) ON DELETE CASCADE;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reserve_transactions_membership_charge_payout') THEN
          ALTER TABLE public.reserve_transactions ADD CONSTRAINT reserve_transactions_membership_charge_payout
            CHECK (transaction_type <> 'membership_charge' OR (member_id IS NOT NULL AND payout_id IS NOT NULL));
        END IF;
      END $$;
      CREATE UNIQUE INDEX IF NOT EXISTS reserve_transactions_membership_charge_key ON public.reserve_transactions (payout_id)
        WHERE transaction_type = 'membership_charge';
      -- The documentation fee a borrower pays when a loan is issued (user, 2026-12-30; src/hooks/useLoans.ts):
      -- into the reserve fund, not part of the loan's balance. It belongs to the loan, one at most, and
      -- goes when the loan is undone.
      ALTER TABLE public.reserve_transactions ADD COLUMN IF NOT EXISTS loan_id UUID REFERENCES public.loans(id) ON DELETE CASCADE;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reserve_transactions_documentation_fee_loan') THEN
          ALTER TABLE public.reserve_transactions ADD CONSTRAINT reserve_transactions_documentation_fee_loan
            CHECK (transaction_type <> 'documentation_fee' OR (member_id IS NOT NULL AND loan_id IS NOT NULL));
        END IF;
      END $$;
      CREATE UNIQUE INDEX IF NOT EXISTS reserve_transactions_documentation_fee_key ON public.reserve_transactions (loan_id)
        WHERE transaction_type = 'documentation_fee';

      -- Loans have no instalment plan any more (the whole balance is due by the due date, repaid in
      -- any amounts). The table is kept, unused, so backups made before that still restore.
      CREATE TABLE IF NOT EXISTS public.loan_schedule (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        loan_id UUID REFERENCES public.loans(id) ON DELETE CASCADE NOT NULL,
        installment_number INTEGER NOT NULL,
        due_date DATE NOT NULL,
        due_amount DECIMAL(12,2) NOT NULL,
        paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
        UNIQUE (loan_id, installment_number)
      );

      CREATE TABLE IF NOT EXISTS public.audit_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        table_name TEXT NOT NULL,
        record_id UUID,
        action TEXT NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
        changed_by TEXT,
        changed_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
        old_data JSONB,
        new_data JSONB
      );
    `);

    // With triggers off (as a restore runs), so putting old values right is not an Audit Log action.
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL session_replication_role = replica');
      await settleOldLoanTerms(client);
      // Phone numbers brought in from Excel lost their leading 0 (Excel keeps them as numbers):
      // 3001234567 becomes 03001234567 again, and 923001234567 becomes +923001234567.
      await client.query("UPDATE public.members SET phone = '0' || phone WHERE phone ~ '^3[0-9]{9}$'");
      await client.query("UPDATE public.members SET phone = '+' || phone WHERE phone ~ '^923[0-9]{9}$'");
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }

    await client.query(`
      CREATE OR REPLACE FUNCTION public.audit_trigger_fn()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $$
      DECLARE
        actor TEXT;
      BEGIN
        actor := current_setting('app.current_user', true);
        IF TG_OP = 'DELETE' THEN
          INSERT INTO public.audit_log(table_name, record_id, action, changed_by, changed_at, old_data)
          VALUES (TG_TABLE_NAME, OLD.id, 'delete', actor, clock_timestamp(), row_to_json(OLD)::jsonb);
          RETURN OLD;
        ELSIF TG_OP = 'UPDATE' THEN
          INSERT INTO public.audit_log(table_name, record_id, action, changed_by, changed_at, old_data, new_data)
          VALUES (TG_TABLE_NAME, NEW.id, 'update', actor, clock_timestamp(), row_to_json(OLD)::jsonb, row_to_json(NEW)::jsonb);
          RETURN NEW;
        ELSE
          INSERT INTO public.audit_log(table_name, record_id, action, changed_by, changed_at, new_data)
          VALUES (TG_TABLE_NAME, NEW.id, 'insert', actor, clock_timestamp(), row_to_json(NEW)::jsonb);
          RETURN NEW;
        END IF;
      END;
      $$;
    `);

    const auditedTables = [
      'loans', 'loan_installments', 'loan_schedule', 'loan_penalties',
      'monthly_contributions', 'reserve_transactions',
      'profit_distributions', 'profit_allocations', 'bank_profits', 'account_charges',
      // Attendance decides each member's absence charge, so changes to it are kept too.
      'attendance',
      // A member's settlement on leaving MSO (or a balance paid out after).
      'member_payouts',
    ];
    for (const table of auditedTables) {
      await client.query(`DROP TRIGGER IF EXISTS audit_${table} ON public.${table};`);
      await client.query(`
        CREATE TRIGGER audit_${table}
        AFTER INSERT OR UPDATE OR DELETE ON public.${table}
        FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();
      `);
    }

    // Members have a function of their own (user, 2026-12-28: members added, edited and deleted are in
    // the Audit Log). Their savings, leaving and approval are left out: those change with money
    // records that have entries of their own. A change to nothing else is not an entry. The photo is
    // kept only as a fingerprint, enough to say that it changed, so the log doesn't fill with pictures.
    await client.query(`
      CREATE OR REPLACE FUNCTION public.audit_member_fn()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $$
      DECLARE
        actor TEXT := current_setting('app.current_user', true);
        before_row JSONB;
        after_row JSONB;
      BEGIN
        IF TG_OP <> 'INSERT' THEN
          SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) INTO before_row
          FROM jsonb_each(to_jsonb(OLD) - ARRAY['total_budget', 'left_on', 'is_approved', 'updated_at', 'login_password'])
          WHERE value NOT IN ('null'::jsonb, '""'::jsonb);
          IF COALESCE(OLD.profile_picture, '') <> '' THEN
            before_row := before_row || jsonb_build_object('profile_picture', 'photo:' || md5(OLD.profile_picture));
          END IF;
        END IF;
        IF TG_OP <> 'DELETE' THEN
          SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) INTO after_row
          FROM jsonb_each(to_jsonb(NEW) - ARRAY['total_budget', 'left_on', 'is_approved', 'updated_at', 'login_password'])
          WHERE value NOT IN ('null'::jsonb, '""'::jsonb);
          IF COALESCE(NEW.profile_picture, '') <> '' THEN
            after_row := after_row || jsonb_build_object('profile_picture', 'photo:' || md5(NEW.profile_picture));
          END IF;
        END IF;
        IF TG_OP = 'UPDATE' AND (before_row - 'is_opening') = (after_row - 'is_opening') THEN
          RETURN NULL;
        END IF;
        INSERT INTO public.audit_log(table_name, record_id, action, changed_by, changed_at, old_data, new_data)
        VALUES (TG_TABLE_NAME, COALESCE(NEW.id, OLD.id), lower(TG_OP), actor, clock_timestamp(), before_row, after_row);
        RETURN NULL;
      END;
      $$;
      DROP TRIGGER IF EXISTS audit_members ON public.members;
      CREATE TRIGGER audit_members
      AFTER INSERT OR UPDATE OR DELETE ON public.members
      FOR EACH ROW EXECUTE FUNCTION public.audit_member_fn();
    `);

    // When any record that a backup holds last changed, for the "After every change" backup
    // reminder (src/lib/backup.ts). An update counts only if it changes the row (updated_at aside).
    // Restoring runs with triggers off, so a restore is not a change. The row starts at the first
    // run, so an install that already has records is reminded once.
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.data_last_changed (
        id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
        changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      INSERT INTO public.data_last_changed (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
      CREATE OR REPLACE FUNCTION public.note_data_change_fn()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $$
      BEGIN
        UPDATE public.data_last_changed SET changed_at = clock_timestamp() WHERE id;
        RETURN NULL;
      END;
      $$;
    `);
    for (const table of BACKUP_TABLES) {
      const [{ exists }] = (await client.query('SELECT to_regclass($1) IS NOT NULL AS exists', [`public.${table}`])).rows;
      if (!exists) continue;
      await client.query(`
        DROP TRIGGER IF EXISTS note_change_${table} ON public.${table};
        CREATE TRIGGER note_change_${table}
        AFTER INSERT OR DELETE ON public.${table}
        FOR EACH ROW EXECUTE FUNCTION public.note_data_change_fn();
        DROP TRIGGER IF EXISTS note_update_${table} ON public.${table};
        CREATE TRIGGER note_update_${table}
        AFTER UPDATE ON public.${table}
        FOR EACH ROW WHEN ((to_jsonb(OLD) - 'updated_at') IS DISTINCT FROM (to_jsonb(NEW) - 'updated_at'))
        EXECUTE FUNCTION public.note_data_change_fn();
        DROP TRIGGER IF EXISTS note_truncate_${table} ON public.${table};
        CREATE TRIGGER note_truncate_${table}
        AFTER TRUNCATE ON public.${table}
        FOR EACH STATEMENT EXECUTE FUNCTION public.note_data_change_fn();
      `);
    }
  } finally {
    client.release();
  }
}

// Auth. MSO has one shared login and no roles: anyone with the username and password signs in
// with full access. The username is kept in users.email (it may be an email address or not)
// and is matched without regard to case.
const signIn = (user) => {
  const session = { id: user.id, email: user.email, fullName: user.full_name };
  return { token: jwt.sign(session, JWT_SECRET, { expiresIn: '7d' }), user: session };
};

ipcMain.handle('auth-login', async (_, { email, password }) => {
  let client;
  try {
    client = await pool.connect();
    const result = await client.query(
      'SELECT id, email, password_hash, full_name FROM public.users WHERE lower(email) = lower($1)',
      [String(email || '').trim()]
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(String(password || ''), user.password_hash))) {
      return { error: 'Incorrect username or password.' };
    }
    return signIn(user);
  } catch (err) {
    return { error: queryProblem(err) };
  } finally {
    client?.release();
  }
});

// Auth: change the login details (name shown in the app, username, password). The current
// password is required for any change; a new session token is returned with the new details.
ipcMain.handle('auth-update-account', async (_, { userId, currentPassword, username, fullName, newPassword }) => {
  const name = String(username || '').trim();
  const displayName = String(fullName || '').trim();
  const password = newPassword ? String(newPassword) : '';
  if (name.length < 3 || name.length > 64 || /\s/.test(name)) return { error: 'The username must be 3 to 64 characters, with no spaces.' };
  if (displayName.length > 60) return { error: 'Keep the name to 60 characters or fewer.' };
  if (password && password.length < 6) return { error: 'The new password must be at least 6 characters.' };
  let client;
  try {
    client = await pool.connect();
    const result = await client.query('SELECT id, password_hash FROM public.users WHERE id = $1', [userId]);
    const user = result.rows[0];
    if (!user) return { error: 'This login no longer exists. Sign in again.' };
    if (!(await bcrypt.compare(String(currentPassword || ''), user.password_hash))) return { error: 'The current password is incorrect.' };
    const taken = await client.query('SELECT 1 FROM public.users WHERE lower(email) = lower($1) AND id <> $2', [name, userId]);
    if (taken.rows.length) return { error: 'That username is already in use.' };
    const hash = password ? await bcrypt.hash(password, 10) : null;
    const updated = await client.query(
      'UPDATE public.users SET email = $1, full_name = $2, password_hash = COALESCE($3, password_hash) WHERE id = $4 RETURNING id, email, full_name',
      [name, displayName || null, hash, userId]
    );
    return { success: true, ...signIn(updated.rows[0]) };
  } catch (err) {
    return { error: queryProblem(err) };
  } finally {
    client?.release();
  }
});

// Auth: Verify token
ipcMain.handle('auth-verify', async (_, { token }) => {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return { user: decoded };
  } catch {
    return { error: 'Invalid or expired session' };
  }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: path.join(__dirname, '../build/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Enables Chromium's built-in PDF viewer, used by the in-app report viewer.
      plugins: true,
    },
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    win.loadURL('http://localhost:8080');
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
  if (!app.isPackaged) win.webContents.openDevTools();
}

// Says, in words, why MSO could not reach or set up its database.
function databaseProblem(err) {
  if (err.code === 'ECONNREFUSED') {
    return 'PostgreSQL is not running on this computer, or is not installed.\n\n' +
      'Install PostgreSQL (port 5432, password "postgres" for the postgres user), or start its ' +
      'Windows service, then open MSO again.';
  }
  if (err.code === '28P01' || err.code === '28000') {
    return 'PostgreSQL refused the sign-in for the "postgres" user.\n\n' +
      'MSO signs in to PostgreSQL as "postgres" with the password "postgres". Set that password ' +
      'in pgAdmin (or reinstall PostgreSQL with it), then open MSO again.';
  }
  return `MSO could not set up its database.\n\n${err.message}`;
}

// When the computer has just been switched on, MSO can be opened before PostgreSQL is ready: wait for
// it a while before saying anything is wrong (ECONNREFUSED: not listening yet; 57P03: starting up).
const DB_WAIT_MS = 15000;
async function waitForDatabase() {
  const until = Date.now() + DB_WAIT_MS;
  for (;;) {
    try {
      await ensureDatabase();
      return;
    } catch (err) {
      if (!['ECONNREFUSED', '57P03'].includes(err.code) || Date.now() >= until) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

// The window opens only on a database that is reachable and up to date: on one that is half updated,
// records could be saved without their checks or Audit Log entries. Returns false to close MSO.
async function prepareDatabase() {
  for (;;) {
    try {
      await waitForDatabase();
      await ensureSchema();
      return true;
    } catch (err) {
      console.error('Failed to set up the database:', err);
      const { response } = await dialog.showMessageBox({
        type: 'error',
        title: 'MSO',
        message: 'MSO: database not available',
        detail: databaseProblem(err),
        buttons: ['Try again', 'Close'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (response !== 0) return false;
    }
  }
}

// One MSO window at a time: a second one would go on showing, and working from, records that the
// first has changed since. Opening MSO again brings the open window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(async () => {
    if (!(await prepareDatabase())) return app.quit();
    createWindow();
    autoBackup.start();
  });
}
// What was entered since the last automatic backup is saved before MSO goes.
app.on('window-all-closed', async () => {
  await autoBackup.finish();
  if (process.platform !== 'darwin') app.quit();
});
