import { useState, useEffect } from "react";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";

export interface DbContribution {
  id: string;
  member_id: string;
  meeting_id: string | null;
  amount: number;
  contribution_date: string;
  notes: string | null;
  /** The savings balance brought forward from the paper registers at the cut-over date. */
  is_opening?: boolean;
  created_at: string;
}

export function useContributions() {
  const [contributions, setContributions] = useState<DbContribution[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();

  const fetchContributions = async () => {
    setIsLoading(true);
    try {
      const data = await dbQuery<DbContribution>('SELECT * FROM public.monthly_contributions ORDER BY contribution_date DESC');
      setContributions(data);
    } catch {
      toast({ title: "Error", description: "Failed to load contributions", variant: "destructive" });
    }
    setIsLoading(false);
  };

  const getMemberContributions = async (memberId: string) => {
    try {
      return await dbQuery<DbContribution>('SELECT * FROM public.monthly_contributions WHERE member_id=$1 ORDER BY contribution_date DESC', [memberId]);
    } catch { return []; }
  };

  const getContributionsByMeeting = async (meetingId: string) => {
    try {
      return await dbQuery(
        'SELECT mc.*, m.name FROM public.monthly_contributions mc LEFT JOIN public.members m ON m.id = mc.member_id WHERE mc.meeting_id=$1',
        [meetingId]
      );
    } catch { return []; }
  };

  useEffect(() => { fetchContributions(); }, []);

  return { contributions, isLoading, fetchContributions, getMemberContributions, getContributionsByMeeting };
}
