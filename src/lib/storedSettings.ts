import { dbQuery } from "@/lib/db";

/** Where the app keeps its settings on this computer. */
export const SETTINGS_KEY = "hc_settings_v1";

// The app reads its settings from this computer, and keeps a copy in the database (app_config) so
// that every backup carries them (user, 2026-12-28). The copy is read only when a backup is restored,
// or on a computer (or Windows user) with none saved.
const ROW = "settings";

/** The copy in the database, or null if there is none. */
export async function readStoredSettings(): Promise<Record<string, unknown> | null> {
  const [row] = await dbQuery<{ value: string | null }>("SELECT value FROM public.app_config WHERE key = $1", [ROW]);
  try {
    const value = JSON.parse(row?.value ?? "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** Brings the copy in line; an unchanged one is not written, so it isn't a change to back up. */
export async function storeSettings(settings: object): Promise<void> {
  await dbQuery(
    `INSERT INTO public.app_config (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now() WHERE app_config.value IS DISTINCT FROM EXCLUDED.value`,
    [ROW, JSON.stringify(settings)],
  );
}
