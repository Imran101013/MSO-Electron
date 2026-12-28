// The automatic daily backup (user, 2026-12-28), beside the one made with Back up now.
//
// One file for each day on which something changed, "MSO backup 2026-12-28.json", in Documents\MSO
// Backups or a folder the user picks (Settings -> Data safety). MSO looks for changes when it opens,
// every 15 minutes while open, and as it closes, so a monthly meeting is saved the same evening
// although MSO may not be opened again for a month. Days with no change make no file, and the newest
// KEEP files are kept. A chosen folder that can't be reached (a USB drive taken out) falls back to
// Documents\MSO Backups, and the chosen folder gets its copy once it is back.
const path = require('path');
const fs = require('fs');

const KEEP = 60;
const EVERY_MS = 15 * 60 * 1000;
const ON_CLOSE_MS = 20 * 1000;
const OURS = /^MSO backup \d{4}-\d{2}-\d{2}\.json$/;

const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** `writeBackup(file)` saves every record to `file`, or throws and leaves any file there as it was. */
function createAutoBackup({ app, ipcMain, dialog, shell, pool, writeBackup }) {
  // A throwaway database (MSO_DB_NAME) is never backed up into the user's folder.
  const testing = !!process.env.MSO_DB_NAME;
  const defaultFolder = () => process.env.MSO_AUTO_BACKUP_DIR || path.join(app.getPath('documents'), 'MSO Backups');
  const enabled = () => !testing || !!process.env.MSO_AUTO_BACKUP_DIR;
  const stateFile = () => path.join(app.getPath('userData'), 'auto-backup.json');

  // folder: the one picked (null: the default). lastChange: the records' last change that is in the
  // last file. problem: why the last try failed, or used the default folder instead.
  let state = null;
  const load = () => {
    if (state) return state;
    state = { folder: null, lastAt: null, lastFile: null, lastChange: null, problem: null };
    try {
      Object.assign(state, JSON.parse(fs.readFileSync(stateFile(), 'utf8')));
    } catch {
      // None yet.
    }
    return state;
  };
  const save = (patch) => {
    Object.assign(load(), patch);
    try {
      fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2));
    } catch (err) {
      console.error('Could not keep the automatic backup details:', err);
    }
  };
  const status = () => {
    const s = load();
    return { enabled: enabled(), folder: s.folder || defaultFolder(), lastAt: s.lastAt, lastFile: s.lastFile, problem: s.problem };
  };

  const prune = (folder) => {
    const old = fs.readdirSync(folder).filter((n) => OURS.test(n)).sort().slice(0, -KEEP);
    for (const name of old) fs.rmSync(path.join(folder, name), { force: true });
  };

  const backUp = async () => {
    if (!enabled()) return;
    const s = load();
    try {
      const { rows: [now] } = await pool.query(
        `SELECT (SELECT changed_at::text FROM public.data_last_changed LIMIT 1) AS change,
           (EXISTS (SELECT 1 FROM public.members) OR EXISTS (SELECT 1 FROM public.meetings)) AS any`,
      );
      // Nothing entered yet, or all records cleared: an empty file must not replace the day's good one.
      if (!now.any) return;
      const chosen = s.folder || defaultFolder();
      const done = now.change === s.lastChange && s.lastFile && fs.existsSync(s.lastFile) && path.dirname(s.lastFile) === path.normalize(chosen);
      if (done) {
        if (s.problem) save({ problem: null });
        return;
      }
      const name = `MSO backup ${dayOf(new Date())}.json`;
      const put = async (folder) => {
        // Only the default folder is created: a missing chosen one is a drive that isn't there.
        if (folder === defaultFolder()) fs.mkdirSync(folder, { recursive: true });
        const file = path.join(folder, name);
        await writeBackup(file);
        return file;
      };
      let file;
      let problem = null;
      try {
        file = await put(chosen);
      } catch (err) {
        if (chosen === defaultFolder()) throw err;
        file = await put(defaultFolder());
        problem = `The folder ${chosen} could not be used, so the backup went to ${defaultFolder()} instead. Reconnect the drive, or choose another folder.`;
      }
      save({ lastAt: new Date().toISOString(), lastFile: file, lastChange: now.change, problem });
      try {
        prune(path.dirname(file));
      } catch (err) {
        console.error('Could not remove old automatic backups:', err);
      }
    } catch (err) {
      console.error('Automatic backup failed:', err);
      save({ problem: `The automatic backup could not be saved: ${err.message}` });
    }
  };

  // One at a time.
  let queue = Promise.resolve();
  const run = () => (queue = queue.then(backUp));

  ipcMain.handle('auto-backup-status', () => status());
  ipcMain.handle('auto-backup-folder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Choose a folder for the automatic backups',
      defaultPath: status().folder,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths[0]) return { canceled: true };
    save({ folder: path.normalize(filePaths[0]), problem: null });
    await run();
    return status();
  });
  ipcMain.handle('auto-backup-open', async () => {
    const s = status();
    const folder = s.lastFile && fs.existsSync(s.lastFile) ? path.dirname(s.lastFile) : s.folder;
    const problem = await shell.openPath(folder);
    return problem ? { error: 'There is no backup in the folder yet.' } : { success: true };
  });

  return {
    start() {
      run();
      setInterval(run, EVERY_MS).unref?.();
    },
    /** The last look before MSO closes; it never holds the close up for long. */
    finish: () => Promise.race([run(), new Promise((resolve) => setTimeout(resolve, ON_CLOSE_MS))]),
  };
}

module.exports = { createAutoBackup };
