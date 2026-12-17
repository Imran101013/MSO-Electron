import { useEffect, useState } from "react";
import { dbQuery } from "@/lib/db";
import { cutoverBlock } from "@/lib/books";

/**
 * The bank's own charges on MSO's account, which belong to no member and no cheque (user,
 * 2026-12-17): the SMS alert charge, which the bank takes once a year, and the charge for each
 * cheque book MSO orders. Like bank profit, each is recorded with the meeting at which it is
 * reported and dated the day the bank took it, so Total Savings (the bank balance) is lower from
 * then. They come off the profit of their profit year before it is shared at the July AGM, so the
 * reserve fund and the members bear them in the same shares as the profit (utils/yearEndProfit.ts).
 *
 * Not the bank's charge on a cheque withdrawal above the limit in Settings, which the borrower, the
 * member leaving or the reserve fund pays (loans.bank_charge, member_payouts.bank_charge, the reserve
 * fund's "Bank" expense rows).
 */
export type AccountChargeKind = "sms" | "cheque_book";

export const ACCOUNT_CHARGE_KINDS: AccountChargeKind[] = ["sms", "cheque_book"];

/** What each charge is for, in words. */
export const ACCOUNT_CHARGE_LABEL: Record<AccountChargeKind, string> = {
  sms: "SMS alert charges",
  cheque_book: "Cheque book charge",
};

export interface DbAccountCharge {
  id: string;
  meeting_id: string | null;
  /** The meeting it was recorded at (null if that meeting was deleted). */
  meeting_date: string | null;
  kind: AccountChargeKind;
  amount: number;
  charged_on: string;
  profit_year: number;
  created_at: string;
}

export interface AccountChargeInput {
  kind: AccountChargeKind;
  amount: number;
  /** yyyy-MM-dd the bank took it. */
  chargedOn: string;
  /** The year whose profit it comes off. */
  profitYear: number;
  /** yyyy-MM-dd of the meeting it is recorded at. */
  meetingDate: string;
}

const SELECT_SQL = `SELECT c.*, m.meeting_date::text AS meeting_date FROM public.account_charges c
  LEFT JOIN public.meetings m ON m.id = c.meeting_id ORDER BY c.charged_on, c.created_at`;

const day = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;

/** Why this bank charge can't be recorded, or null when it can. */
export async function accountChargeProblem(input: AccountChargeInput, dateFormat: string): Promise<string | null> {
  const what = ACCOUNT_CHARGE_LABEL[input.kind];
  if (!Number.isFinite(input.amount) || input.amount <= 0) return `Enter the ${what.toLowerCase()} as an amount above 0.`;
  if (input.chargedOn > input.meetingDate) return `The bank must have taken the ${what.toLowerCase()} by the meeting date (${day(input.meetingDate)}).`;
  const takenYear = Number(input.chargedOn.slice(0, 4));
  if (input.profitYear !== takenYear && input.profitYear !== takenYear - 1) {
    return `A charge taken on ${day(input.chargedOn)} comes off the ${takenYear} profit, or the ${takenYear - 1} profit if it is for last year.`;
  }
  const block = await cutoverBlock(input.chargedOn, dateFormat);
  if (block) return block;
  const [done] = await dbQuery<{ n: number }>("SELECT COUNT(*)::int AS n FROM public.profit_distributions WHERE profit_year = $1", [input.profitYear]);
  if (Number(done?.n) > 0) return `The ${input.profitYear} profit has already been distributed, so no more bank charges can come off it.`;
  if (input.kind === "sms") {
    // The bank takes the SMS alert charge once a year (user, 2026-12-17).
    const [had] = await dbQuery<{ amount: number; charged_on: string }>(
      "SELECT amount, charged_on::text AS charged_on FROM public.account_charges WHERE kind = 'sms' AND profit_year = $1 LIMIT 1",
      [input.profitYear],
    );
    if (had) {
      return `The SMS alert charges for ${input.profitYear} are already recorded (${Number(had.amount).toLocaleString()}, taken on ${day(had.charged_on)}); the bank takes them once a year. Enter the charge and the tax on it as one amount. To correct the one recorded, undo it in the Audit Log.`;
    }
  }
  return null;
}

/** Saves a bank charge against a meeting; refused if its year has been distributed in the meantime,
 *  or (SMS alerts) if that year's charge was recorded in the meantime. */
export async function addAccountCharge(meetingId: string, input: AccountChargeInput): Promise<boolean> {
  const rows = await dbQuery<{ id: string }>(
    `INSERT INTO public.account_charges (meeting_id, kind, amount, charged_on, profit_year)
     SELECT $1::uuid, $2::text, $3::numeric, $4::date, $5::int
     WHERE NOT EXISTS (SELECT 1 FROM public.profit_distributions WHERE profit_year = $5::int)
       AND ($2::text <> 'sms' OR NOT EXISTS (SELECT 1 FROM public.account_charges WHERE kind = 'sms' AND profit_year = $5::int))
     RETURNING id`,
    [meetingId, input.kind, input.amount, input.chargedOn, input.profitYear],
  );
  return rows.length > 0;
}

/** Removes a bank charge, while its year hasn't been distributed. */
export async function removeAccountCharge(id: string): Promise<boolean> {
  const rows = await dbQuery<{ id: string }>(
    `DELETE FROM public.account_charges c WHERE c.id = $1
       AND NOT EXISTS (SELECT 1 FROM public.profit_distributions d WHERE d.profit_year = c.profit_year)
     RETURNING c.id`,
    [id],
  );
  return rows.length > 0;
}

export function useAccountCharges() {
  const [accountCharges, setAccountCharges] = useState<DbAccountCharge[]>([]);
  const fetchAccountCharges = async () => {
    try {
      setAccountCharges(await dbQuery<DbAccountCharge>(SELECT_SQL));
    } catch (err) {
      console.error("Error fetching bank charges:", err);
    }
  };
  useEffect(() => { fetchAccountCharges(); }, []);
  return { accountCharges, fetchAccountCharges };
}
