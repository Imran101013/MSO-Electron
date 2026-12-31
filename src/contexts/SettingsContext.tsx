import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useRef,
} from "react";
import { ORGANIZATION_CONFIG } from "@/config/organization";
import { DEFAULT_CIRCULAR } from "@/lib/circular";
import { readStoredSettings, SETTINGS_KEY as STORAGE_KEY, storeSettings } from "@/lib/storedSettings";

export interface Settings {
  /** Penalty per full month late, recorded on each loan when it is issued. */
  latePenaltyPerMonth: number;
  /** Taken from a member's savings at the AGM for each meeting of the year they were marked absent at;
   *  part of the year's profit. */
  absencePenaltyPerMeeting: number;
  /** Share (%) of the year's profit credited to the reserve fund at the AGM; members share the rest.
   *  (A new key: the old reserveSharePercent held a 10% share of bank profit only.) */
  reservePercent: number;
  /** A cheque withdrawal above this amount carries a bank charge: on a loan the member pays it with
   *  the loan, on a reserve expense the reserve fund pays it. */
  bankChargeThreshold: number;
  /** Paid in full by each member added after the cut-over, on their joining date, into the reserve
   *  fund (hooks/useMembers.ts). 0 charges no fee. The amount is saved with each fee, so a change
   *  applies to members added from then on. */
  registrationFee: number;
  /** One fixed amount taken from the savings of a member who leaves MSO, however long they were in it
   *  (utils/settlement.ts), into the reserve fund. The same for everyone; 0 charges nothing. Each
   *  settlement keeps the charge it was made with. */
  leavingCharge: number;
  /** Rows per page on the Members list. */
  membersPerPage: number;
  /** Rows per page on every other table (components/TablePager.tsx) and the Audit Log. */
  itemsPerPage: number;
  /** Days after the last backup before a reminder shows (0 = never remind), when the trigger is "age". */
  backupReminderDays: number;
  /** What brings up the backup reminder: the last backup's age (backupReminderDays), a meeting
   *  saved after it, or any change to the records after it (lib/backup.ts). */
  backupReminderTrigger: "age" | "meeting" | "change";
  /** The meeting circular sent to the WhatsApp group; fields in braces are filled from the
   *  scheduled meeting (lib/circular.ts). */
  circularTemplate: string;
  dateFormat: string;
  currency: string;
  theme: "system" | "light" | "dark";
  timeFormat: "12" | "24";
  enableAnimations: boolean;
  /** Not exposed: there are no translations; sets the document language only. */
  language: string;
  /** Not exposed: the organisation name is fixed; "MSO" resolves to the full name on documents. */
  organizationName: string;
}

interface SettingsContextType {
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(
  undefined
);

export const DEFAULT_SETTINGS: Settings = {
  latePenaltyPerMonth: ORGANIZATION_CONFIG.LATE_PENALTY_PER_MONTH,
  absencePenaltyPerMeeting: ORGANIZATION_CONFIG.ABSENCE_PENALTY_PER_MEETING,
  reservePercent: ORGANIZATION_CONFIG.RESERVE_PERCENT_OF_PROFIT,
  bankChargeThreshold: ORGANIZATION_CONFIG.BANK_CHARGE_THRESHOLD,
  registrationFee: ORGANIZATION_CONFIG.REGISTRATION_FEE,
  leavingCharge: ORGANIZATION_CONFIG.LEAVING_CHARGE,
  membersPerPage: ORGANIZATION_CONFIG.MEMBERS_PER_PAGE,
  itemsPerPage: ORGANIZATION_CONFIG.ITEMS_PER_PAGE || 10,
  backupReminderDays: ORGANIZATION_CONFIG.BACKUP_REMINDER_DAYS,
  backupReminderTrigger: "age",
  circularTemplate: DEFAULT_CIRCULAR,
  dateFormat: ORGANIZATION_CONFIG.DATE_FORMAT,
  currency: ORGANIZATION_CONFIG.CURRENCY,
  theme: ORGANIZATION_CONFIG.THEME || "system",
  timeFormat: ORGANIZATION_CONFIG.TIME_FORMAT || "12",
  enableAnimations: ORGANIZATION_CONFIG.ENABLE_ANIMATIONS ?? true,
  language: ORGANIZATION_CONFIG.LANGUAGE || "en",
  organizationName: "MSO",
};

export function SettingsProvider({ children }: { children: ReactNode }) {
  // Whether this computer had settings saved when the app opened (noted before they are written below).
  const hadSaved = useRef<boolean | null>(null);
  if (hadSaved.current === null) {
    try {
      hadSaved.current = localStorage.getItem(STORAGE_KEY) !== null;
    } catch {
      hadSaved.current = false;
    }
  }
  const [settings, setSettings] = useState<Settings>(() => {
    const defaults = DEFAULT_SETTINGS;
    try {
      // Merged over the defaults so settings added in later versions get a value.
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        // The loan interest rate is no longer a setting (each loan's rate and duration are entered
        // when it is issued), nor the absence penalty for the year in the paper registers (entered in
        // the opening-balances file since 24/12/2026), nor the leaving charge per year in MSO (one fixed
        // amount, leavingCharge, since 31/12/2026), so a value saved by an older version is dropped.
        const {
          loanInterestRate: _rate,
          applyLoanInterest: _apply,
          registersAbsencePenaltyPerMeeting: _registersFine,
          leavingChargePerYear: _perYear,
          ...saved
        } = JSON.parse(raw) as Partial<Settings> & {
          loanInterestRate?: unknown;
          applyLoanInterest?: unknown;
          registersAbsencePenaltyPerMeeting?: unknown;
          leavingChargePerYear?: unknown;
        };
        // Migrate: fix the last line of the circular so WhatsApp right-aligns it.
        // Replace any variant of the last line (with or without previous migration marks) with
        // the Arabic Letter Mark prefix that forces RTL alignment on mixed-direction messages.
        if (saved.circularTemplate) {
          saved.circularTemplate = saved.circularTemplate
            .replace(/[\u200F\u061C]*(\u0627\u06CC\u0645 \u0627\u06CC\u0633 \u0627\u0648)[\u200F\u061C\n]*$/, "\u061C$1");
        }
        return { ...defaults, ...saved };
      }
    } catch (e) {
      // ignore parse errors
    }
    return defaults;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
      // ignore
    }
  }, [settings]);

  // The database's copy, for backups (lib/storedSettings.ts). A computer with no settings of its own
  // takes the copy first, so it isn't overwritten with the defaults.
  const [copyReady, setCopyReady] = useState(false);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = hadSaved.current ? null : await readStoredSettings();
        if (!active) return;
        if (stored) setSettings((s) => ({ ...s, ...(stored as Partial<Settings>) }));
        setCopyReady(true);
      } catch (err) {
        console.error("Could not read the settings kept with the records:", err);
      }
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (copyReady) storeSettings(settings).catch((err) => console.error("Could not keep the settings with the records:", err));
  }, [copyReady, settings]);

  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
  };

  return (
    <SettingsContext.Provider value={{ settings, updateSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}

export default SettingsProvider;
