import { format } from "date-fns";
import type { Settings } from "@/contexts/SettingsContext";
import { dbQuery } from "@/lib/db";
import { parseDay, todayKey, type ReportPeriod } from "@/utils/accounting";
import { footer, letterhead } from "@/utils/whatsappFormat";

/**
 * Members' account statements sent to their own WhatsApp (components/SendStatementsDialog.tsx):
 * the Member Account Statement PDF, with a short covering message. Statements can be sent whenever
 * the committee likes, for any period, and are not kept: any statement can be made again from the
 * records. A member who has left MSO gets one final statement of their whole account; it is due
 * again only if a settlement is recorded after it was sent (their dividend paid out after they left).
 */

export type ShareFileResult = { opened?: "app" | "web"; attached?: boolean; error?: string };

export type StatementsBridge = {
  /** Writes one statement to a temporary file for sending (nothing is kept); returns its path. */
  prepareStatement?: (file: { name: string; data: Uint8Array }) => Promise<{ path?: string; error?: string }>;
  shareWhatsAppFile?: (text: string, phone: string, file: string) => Promise<ShareFileResult>;
};

export const statementsBridge = () => (window as unknown as { electronAPI?: StatementsBridge }).electronAPI;

/** A final statement covers the member's whole account, up to today. */
export const finalStatementPeriod = (): ReportPeriod => ({ from: null, to: todayKey() });

export interface FinalStatementState {
  /** yyyy-MM-dd their final statement was last sent, or null. */
  sentOn: string | null;
  /** Not sent yet, or a settlement was recorded after it was. */
  due: boolean;
}

const MARK = "final_statement:";

/**
 * For each member who has left MSO (by member id): whether their final statement has been sent.
 * Kept in app_config, so backups and restores carry it.
 */
export async function loadFinalStatements(): Promise<Map<string, FinalStatementState>> {
  const rows = await dbQuery<{ id: string; sent_at: string | null; due: boolean }>(
    `SELECT m.id, c.value AS sent_at,
            (c.value IS NULL OR EXISTS (
              SELECT 1 FROM public.member_payouts p WHERE p.member_id = m.id AND p.created_at > c.value::timestamptz
            )) AS due
       FROM public.members m
       LEFT JOIN public.app_config c ON c.key = $1 || m.id::text
      WHERE m.left_on IS NOT NULL`,
    [MARK],
  );
  return new Map(rows.map((r) => [r.id, { sentOn: r.sent_at ? String(r.sent_at).slice(0, 10) : null, due: !!r.due }]));
}

/** Records that a leaver's final statement was sent (now). */
export async function markFinalStatementSent(memberId: string): Promise<void> {
  await dbQuery(
    `INSERT INTO public.app_config (key, value, updated_at) VALUES ($1, now()::text, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [MARK + memberId],
  );
}

/** The WhatsApp message the statement is attached to. */
export function statementMessage(
  settings: Pick<Settings, "organizationName" | "dateFormat">,
  member: { name: string; leftOn: string | null },
  period: ReportPeriod,
  final: boolean,
): string {
  const date = (key: string) => format(parseDay(key.slice(0, 10)), settings.dateFormat || "dd/MM/yyyy");
  const today = format(new Date(), settings.dateFormat || "dd/MM/yyyy");
  const covers = final && member.leftOn
    ? `Here is your final MSO account statement, up to *${date(period.to)}*: your account in full, with your settlement after you left MSO on *${date(member.leftOn)}*.`
    : period.from
      ? `Here is your MSO account statement for *${date(period.from)} to ${date(period.to)}*.`
      : `Here is your MSO account statement up to *${date(period.to)}*.`;
  return [
    ...letterhead(settings, final ? "Final Account Statement" : "Account Statement"),
    `Assalam-o-Alaikum *${member.name}*,`,
    covers,
    "",
    `It is attached as a PDF: your details, your savings year by year with every entry in the period, your dividends, your loans and repayments, ${member.leftOn ? "your attendance with the dates of any meetings you missed, and your settlement on leaving MSO" : "and your attendance with the dates of any meetings you missed"}.`,
    ...footer(`Prepared from MSO records on ${today}. If anything differs from your own record, please contact the administration.`),
  ].join("\n");
}
