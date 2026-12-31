import { useState, useEffect } from "react";
import { format } from "date-fns";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/contexts/SettingsContext";
import { cutoverBlock, entryDateProblem } from "@/lib/books";

export interface DbMember {
  id: string;
  user_id: string | null;
  name: string;
  father_name: string;
  /** No longer entered; kept for members saved with one. */
  email: string | null;
  /** CNIC number, 12345-1234567-1 (optional). */
  cnic: string | null;
  phone: string | null;
  address: string | null;
  dob: string | null;
  join_date: string;
  profile_picture: string | null;
  total_budget: number;
  /** Brought in from the paper registers by the opening-balances import (electron/openingBalances.cjs). */
  is_opening?: boolean;
  /** The day the member left MSO and was settled (hooks/useMemberPayouts.ts); null while a member. */
  left_on?: string | null;
  is_approved: boolean;
  created_at: string;
  updated_at: string;
}

export interface MemberFormData {
  name: string;
  father_name: string;
  /** "" when not given. */
  cnic: string;
  phone: string;
  address: string;
  dob: string | null;
  join_date: string;
  profile_picture?: string;
}

/** A member just added, with the registration fee they paid (null: none charged). */
export type AddedMember = DbMember & { registration_fee: number | null };

// The member and their registration fee are saved in one statement, so neither is ever saved
// without the other. The fee (the amount in Settings, $9) is paid in full on the joining date into
// the reserve fund. None is charged when the fee is 0, or when the member joined on or before the
// cut-over: they are in the paper registers, whose reserve balance is already brought forward.
const ADD_MEMBER_SQL = `
  WITH m AS (
    INSERT INTO public.members (name, father_name, cnic, phone, address, dob, join_date, profile_picture, is_approved)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
    RETURNING *
  ), fee AS (
    INSERT INTO public.reserve_transactions (transaction_type, amount, transaction_date, member_id, donor_name, notes)
    SELECT 'registration_fee', $9::numeric, m.join_date, m.id, m.name, 'Registration fee, paid on joining MSO'
    FROM m
    WHERE $9::numeric > 0
      AND NOT EXISTS (SELECT 1 FROM public.app_config c WHERE c.key = 'cutover_date' AND m.join_date <= LEFT(c.value, 10)::date)
    RETURNING amount
  )
  SELECT m.*, (SELECT amount FROM fee) AS registration_fee FROM m`;
// Anything recorded for a member: once there is, they are never deleted (that would delete their
// records with them); a member who leaves is settled instead (hooks/useMemberPayouts.ts).
const HAS_RECORDS = `(EXISTS (SELECT 1 FROM public.monthly_contributions c WHERE c.member_id = m.id)
  OR EXISTS (SELECT 1 FROM public.loans l WHERE l.member_id = m.id)
  OR EXISTS (SELECT 1 FROM public.attendance a WHERE a.member_id = m.id)
  OR EXISTS (SELECT 1 FROM public.profit_allocations p WHERE p.member_id = m.id)
  OR EXISTS (SELECT 1 FROM public.member_payouts x WHERE x.member_id = m.id))`;

/** Whether the member has any records (savings, loans, attendance, dividends, a settlement). */
export async function memberHasRecords(id: string): Promise<boolean> {
  const [row] = await dbQuery<{ has: boolean }>(`SELECT ${HAS_RECORDS} AS has FROM public.members m WHERE m.id = $1`, [id]);
  return !!row?.has;
}

/**
 * Removes a member added by mistake together with their registration fee (ON DELETE CASCADE), for the
 * Audit Log's undo. Refused (false) if anything else is recorded for them, or if the reserve fund has
 * spent the fee and would be left below zero.
 */
export async function removeMemberWithFee(id: string): Promise<boolean> {
  const rows = await dbQuery<{ id: string }>(
    `DELETE FROM public.members m WHERE m.id = $1 AND NOT ${HAS_RECORDS}
       AND (SELECT COALESCE(SUM(CASE WHEN t.transaction_type = 'expense' THEN -t.amount ELSE t.amount END), 0) FROM public.reserve_transactions t)
         - COALESCE((SELECT f.amount FROM public.reserve_transactions f WHERE f.member_id = m.id AND f.transaction_type = 'registration_fee'), 0) >= -0.005
     RETURNING m.id`,
    [id],
  );
  return rows.length > 0;
}

export function useMembers() {
  const [members, setMembers] = useState<DbMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const { settings } = useSettings();

  const fetchMembers = async () => {
    setIsLoading(true);
    try {
      // Newest first; members added together (the opening import) by join date and name, so editing one never moves it.
      const data = await dbQuery<DbMember>('SELECT * FROM public.members ORDER BY created_at DESC, join_date, name, id');
      setMembers(data);
    } catch (err: any) {
      toast({ title: "Error", description: "Failed to load members", variant: "destructive" });
    }
    setIsLoading(false);
  };

  const addMember = async (formData: MemberFormData): Promise<AddedMember | null> => {
    try {
      // The registration fee is dated on it.
      if (formData.join_date && formData.join_date > format(new Date(), "yyyy-MM-dd")) {
        toast({ title: "Check the joining date", description: "The joining date can't be later than today.", variant: "destructive" });
        return null;
      }
      const fee = Math.round(Math.max(0, Number(settings.registrationFee) || 0) * 100) / 100;
      // The fee can't be added to a year already distributed (none is charged up to the cut-over).
      const closed = fee > 0 && !(await cutoverBlock(formData.join_date, settings.dateFormat)) ? await entryDateProblem(formData.join_date, settings.dateFormat) : null;
      if (closed) {
        toast({ title: "Check the joining date", description: `The registration fee is dated the joining date. ${closed}`, variant: "destructive" });
        return null;
      }
      const rows = await dbQuery<AddedMember>(ADD_MEMBER_SQL, [
        formData.name, formData.father_name, formData.cnic || null, formData.phone, formData.address, formData.dob, formData.join_date, formData.profile_picture || null, fee,
      ]);
      const createdMember = rows[0];
      const paid = Number(createdMember?.registration_fee) || 0;
      toast({
        title: "Member Added",
        description: paid > 0
          ? `${formData.name} has been added. Their registration fee of ${settings.currency} ${paid.toLocaleString()} is in the reserve fund.`
          : `${formData.name} has been successfully added.`,
      });
      await fetchMembers();
      return createdMember;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to add member", variant: "destructive" });
      return null;
    }
  };

  const updateMember = async (id: string, formData: Partial<MemberFormData>) => {
    try {
      if (formData.join_date && formData.join_date > format(new Date(), "yyyy-MM-dd")) {
        toast({ title: "Check the joining date", description: "The joining date can't be later than today.", variant: "destructive" });
        return false;
      }
      // The registration fee was paid on the joining date, so it moves with it; it can't move to
      // the cut-over or before, which the paper registers cover.
      const [fee] = await dbQuery<{ id: string; paid_on: string }>(
        "SELECT id, transaction_date::text AS paid_on FROM public.reserve_transactions WHERE member_id = $1 AND transaction_type = 'registration_fee'",
        [id],
      );
      const block = fee && formData.join_date ? await cutoverBlock(formData.join_date, settings.dateFormat) : null;
      if (block) {
        toast({ title: "Joining date is before the cut-over", description: `${formData.name} paid a registration fee on joining, so the joining date must be after the cut-over. ${block}`, variant: "destructive" });
        return false;
      }
      // Nor into or out of a year already distributed.
      if (fee && formData.join_date && fee.paid_on.slice(0, 10) !== formData.join_date) {
        const closed = (await entryDateProblem(formData.join_date, settings.dateFormat)) ?? (await entryDateProblem(fee.paid_on, settings.dateFormat));
        if (closed) {
          toast({ title: "Check the joining date", description: `${formData.name}'s registration fee moves with the joining date. ${closed}`, variant: "destructive" });
          return false;
        }
      }
      const [loan] = await dbQuery<{ d: string | null }>(
        "SELECT MIN(l.loan_date)::text AS d FROM public.loans l JOIN public.members m ON m.id = l.member_id WHERE m.id = $1 AND m.join_date < $2::date",
        [id, formData.join_date],
      );
      if (loan?.d && formData.join_date && formData.join_date > loan.d.slice(0, 10)) {
        toast({ title: "Check the joining date", description: `${formData.name} had a loan issued on ${format(new Date(`${loan.d.slice(0, 10)}T00:00:00`), settings.dateFormat)}, so can't have joined after it.`, variant: "destructive" });
        return false;
      }
      await dbQuery(
        `WITH m AS (
           UPDATE public.members SET name=$1, father_name=$2, cnic=$3, phone=$4, address=$5, dob=$6, join_date=$7, profile_picture=$8 WHERE id=$9
           RETURNING id, join_date
         )
         UPDATE public.reserve_transactions r SET transaction_date = m.join_date
         FROM m WHERE r.member_id = m.id AND r.transaction_type = 'registration_fee' AND r.transaction_date <> m.join_date`,
        [formData.name, formData.father_name, formData.cnic || null, formData.phone, formData.address, formData.dob, formData.join_date, formData.profile_picture, id]
      );
      toast({ title: "Member Updated", description: "Member has been successfully updated." });
      await fetchMembers();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to update member", variant: "destructive" });
      return false;
    }
  };

  const deleteMember = async (id: string, name: string) => {
    try {
      // Not one who paid a registration fee: it would go with them and change the reserve fund
      // (user, 2026-12-25). Undo of the fee in the Audit Log removes both (removeMemberWithFee).
      const rows = await dbQuery<{ id: string }>(
        `DELETE FROM public.members m WHERE m.id = $1 AND NOT ${HAS_RECORDS}
           AND NOT EXISTS (SELECT 1 FROM public.reserve_transactions f WHERE f.member_id = m.id)
         RETURNING m.id`,
        [id],
      );
      if (!rows.length) {
        const hasRecords = await memberHasRecords(id);
        toast({
          title: "Not deleted",
          description: hasRecords
            ? `${name} has records, so can't be deleted. A member who leaves MSO is settled instead: open their details and use Leaves MSO.`
            : `${name} paid a registration fee, so deleting them would change the reserve fund. If they were added by mistake, undo their registration fee in the Audit Log.`,
          variant: "destructive",
        });
        return false;
      }
      toast({ title: "Member Deleted", description: `${name} has been removed.` });
      await fetchMembers();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to delete member", variant: "destructive" });
      return false;
    }
  };

  useEffect(() => { fetchMembers(); }, []);

  return { members, isLoading, fetchMembers, addMember, updateMember, deleteMember };
}
