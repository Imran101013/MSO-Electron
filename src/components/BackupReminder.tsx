import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { DatabaseBackup, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/contexts/SettingsContext";
import { backupAge, backupDatabase, useBackupStatus } from "@/lib/backup";

/** Shown on the Dashboard once a backup is due (Settings → Data safety → Remind me). */
export default function BackupReminder() {
  const { settings } = useSettings();
  const { lastBackupAt, due } = useBackupStatus();
  const [busy, setBusy] = useState(false);

  if (!due) return null;
  const why = !lastBackupAt
    ? "No backup has been made on this computer yet"
    : settings.backupReminderTrigger === "meeting"
      ? `A meeting has been saved since the last backup (${backupAge(lastBackupAt)})`
      : settings.backupReminderTrigger === "change"
        ? `Records have changed since the last backup (${backupAge(lastBackupAt)})`
        : `Time for a backup: the last one was ${backupAge(lastBackupAt)}`;

  const runBackup = async () => {
    setBusy(true);
    try {
      const res = await backupDatabase();
      if (res.canceled) return;
      if (res.error) toast.error("Backup failed", { description: res.error });
      else toast.success("Backup saved", { description: res.path });
    } catch {
      toast.error("Backup failed", { description: "The database could not be written to a file." });
    } finally {
      setBusy(false);
    }
  };

  return (
    // The attention strip (MSO Ledger): a seal-gold hairline on a pale amber wash.
    <section
      aria-label="Backup reminder"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-seal-gold bg-warning-soft/40 px-4 py-3 dark:bg-card"
    >
      <div className="flex min-w-0 items-center gap-3">
        <DatabaseBackup aria-hidden className="h-5 w-5 shrink-0 text-warning" />
        <p className="min-w-0 text-[13px] leading-[19px]">
          <span className="font-semibold text-foreground">{why}</span>{" "}
          <span className="text-muted-foreground">Every record is stored only on this computer. A backup saves it all to a file you choose.</span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button size="sm" onClick={runBackup} disabled={busy}>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {busy ? "Backing up…" : "Back up now"}
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to="/settings">Reminder settings</Link>
        </Button>
      </div>
    </section>
  );
}
