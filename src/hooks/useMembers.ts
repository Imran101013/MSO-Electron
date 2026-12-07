import { useState, useEffect } from "react";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";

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

export function useMembers() {
  const [members, setMembers] = useState<DbMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();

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

  const addMember = async (formData: MemberFormData) => {
    try {
      const rows = await dbQuery<DbMember>(
        'INSERT INTO public.members (name, father_name, cnic, phone, address, dob, join_date, profile_picture, is_approved) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true) RETURNING *',
        [formData.name, formData.father_name, formData.cnic || null, formData.phone, formData.address, formData.dob, formData.join_date, formData.profile_picture || null]
      );
      const createdMember = rows[0];
      toast({ title: "Member Added", description: `${formData.name} has been successfully added.` });
      await fetchMembers();
      return createdMember;
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to add member", variant: "destructive" });
      return null;
    }
  };

  const updateMember = async (id: string, formData: Partial<MemberFormData>) => {
    try {
      await dbQuery(
        'UPDATE public.members SET name=$1, father_name=$2, cnic=$3, phone=$4, address=$5, dob=$6, join_date=$7, profile_picture=$8 WHERE id=$9',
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
      const rows = await dbQuery<{ id: string }>(`DELETE FROM public.members m WHERE m.id = $1 AND NOT ${HAS_RECORDS} RETURNING m.id`, [id]);
      if (!rows.length) {
        toast({ title: "Not deleted", description: `${name} has records, so can't be deleted. A member who leaves MSO is settled instead: open their details and use Leaves MSO.`, variant: "destructive" });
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
