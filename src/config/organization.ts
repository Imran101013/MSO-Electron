/** Every member's address unless the opening-balances file gives another (user, 28/12/2026). Add Member
 * has no address box and saves this. The same as DEFAULT_MEMBER_ADDRESS in electron/openingBalances.cjs. */
export const DEFAULT_MEMBER_ADDRESS = "Village Mogh, Tehsil & District Lower Chitral";

// The settings below are the ones MSO uses, as set in the app by the user on 28/12/2026: a new
// installation starts with them, and Reset to defaults brings them back. Don't change one unless asked.
export const ORGANIZATION_CONFIG = {
  // Finance settings
  // Taken from a member's savings at the AGM for each meeting of the year they were marked absent at.
  ABSENCE_PENALTY_PER_MEETING: 250,
  // The rule then, for the last year kept in the paper registers: Rs 50 an absence, taken from savings
  // at that year's AGM (user, 20/12/2026). Not a setting: the opening-balances file is filled in with
  // it and its import saves the rate (user, 24/12/2026); used for a year brought in before that.
  // The same as REGISTERS_ABSENCE_FINE in electron/openingBalances.cjs.
  REGISTERS_ABSENCE_PENALTY_PER_MEETING: 50,
  // Share of each year's profit (bank profit + loan interest + penalties + absence charges)
  // credited to the reserve fund at the AGM; members share the rest.
  RESERVE_PERCENT_OF_PROFIT: 15,
  // The bank takes a charge on a cheque withdrawal above this amount (loans, reserve expenses).
  BANK_CHARGE_THRESHOLD: 50000,
  // Paid in full by each new member on joining, into the reserve fund. 0 = no fee.
  REGISTRATION_FEE: 500,
  // Taken from a leaving member's savings for each year they were in MSO (a year begun counts in
  // full), into the reserve fund. 0 = no charge.
  LEAVING_CHARGE_PER_YEAR: 100,

  // Pagination settings
  MEMBERS_PER_PAGE: 12,

  // Remind the admin to back up once the last backup is this many days old (0 = never).
  BACKUP_REMINDER_DAYS: 0,

  // Validation rules (fixed; not user settings)
  MINIMUM_NAME_LENGTH: 2,

  // Phone number validation patterns
  PHONE_PATTERNS: {
    // With country code: +923001234567 (13 characters: +92 + 11 digits)
    WITH_COUNTRY_CODE: /^\+92\d{11}$/,
    // Without country code: 03001234567 (11 characters: 0 + 10 digits)
    WITHOUT_COUNTRY_CODE: /^0\d{10}$/,
    // Both formats
    ALL: /^(\+92|0)\d{10,11}$/,
  },

  // CNIC number as saved: 13 digits written 12345-1234567-1
  CNIC_PATTERN: /^\d{5}-\d{7}-\d$/,

  // Default date formats
  DATE_FORMAT: "dd/MM/yyyy",

  // Default currency
  CURRENCY: "PKR",

  // UI defaults
  THEME: "light",
  TIME_FORMAT: "12",
  ITEMS_PER_PAGE: 8,
  ENABLE_ANIMATIONS: true,
  LANGUAGE: "en",

  // Status values
  LOAN_STATUS: {
    ACTIVE: "Active",
    PAID: "Paid",
    DEFAULTED: "Defaulted",
  } as const,

  // Duration given to loans brought in from the paper registers (the Excel import). Loans issued in
  // the app have their own interest rate and duration, entered when they are issued.
  LOAN_PERIOD_MONTHS: 12,
  // Charged for each full month a loan is still unpaid after its due date (see utils/loanPenalty.ts).
  LATE_PENALTY_PER_MONTH: 500,
} as const;

export type LoanStatus =
  (typeof ORGANIZATION_CONFIG.LOAN_STATUS)[keyof typeof ORGANIZATION_CONFIG.LOAN_STATUS];
