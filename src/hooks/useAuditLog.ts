import { useEffect, useRef, useState } from "react";
import { dbQuery } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/contexts/SettingsContext";

export interface AuditLogEntry {
  id: string;
  table_name: string;
  record_id: string | null;
  action: "insert" | "update" | "delete";
  changed_by: string | null;
  changed_at: string;
  old_data: Record<string, any> | null;
  new_data: Record<string, any> | null;
  // What the row points to, so lib/auditDescribe.ts can name it (null when it's gone).
  member_name?: string | null;
  member_father?: string | null;
  meeting_date?: string | null;
  loan_amount?: number | null;
  loan_date?: string | null;
  distribution_year?: number | null;
  group_key?: string;
}

// The member, meeting, loan and distribution each entry refers to. A loan that has since been
// removed is read from its own audit entries. Filtered by area ($1), by the year the change was
// made ($4, null for every year) and by the name of the member it concerns ($5, an ILIKE pattern,
// "" for everyone): the member a record belongs to, or a member's own record (its old name too).
// A loan's late penalties are worked out by the app itself, several rows at a time: those of one loan in
// the same minute are one group, so a page ($2 groups from $3) isn't filled by them. Any other entry is
// a group of its own.
const ENTRIES_SQL = `
  WITH f AS (
  SELECT a.*,
    CASE WHEN a.table_name = 'loan_penalties' THEN concat_ws('|', r.d->>'loan_id', date_trunc('minute', a.changed_at), a.changed_by) ELSE a.id::text END AS group_key, mem.name AS member_name, mem.father_name AS member_father,
    mt.meeting_date::text AS meeting_date,
    COALESCE(ln.amount, (lg.d->>'amount')::numeric) AS loan_amount,
    COALESCE(ln.loan_date::text, lg.d->>'loan_date') AS loan_date,
    pd.profit_year AS distribution_year
  FROM public.audit_log a
  CROSS JOIN LATERAL (SELECT COALESCE(a.new_data, a.old_data) AS d) r
  LEFT JOIN public.loans ln ON ln.id = (r.d->>'loan_id')::uuid
  LEFT JOIN LATERAL (
    SELECT COALESCE(x.new_data, x.old_data) AS d FROM public.audit_log x
    WHERE ln.id IS NULL AND r.d->>'loan_id' IS NOT NULL AND x.table_name = 'loans' AND x.record_id = (r.d->>'loan_id')::uuid
    ORDER BY x.changed_at DESC LIMIT 1
  ) lg ON true
  LEFT JOIN public.members mem ON mem.id = COALESCE((r.d->>'member_id')::uuid, ln.member_id, (lg.d->>'member_id')::uuid)
  LEFT JOIN public.meetings mt ON mt.id = (r.d->>'meeting_id')::uuid
  LEFT JOIN public.profit_distributions pd ON pd.id = (r.d->>'distribution_id')::uuid
  WHERE ($1::text = 'all' OR a.table_name = $1)
    AND ($4::int IS NULL OR EXTRACT(YEAR FROM a.changed_at)::int = $4)
    AND ($5::text = '' OR concat_ws(' ', mem.name, mem.father_name,
      CASE WHEN a.table_name = 'members' THEN concat_ws(' ', a.new_data->>'name', a.new_data->>'father_name', a.old_data->>'name', a.old_data->>'father_name') END
    ) ILIKE $5)
  ),
  g AS (
    SELECT group_key, MAX(changed_at) AS last_at FROM f GROUP BY group_key
    ORDER BY last_at DESC, group_key LIMIT $2 OFFSET $3
  )
  SELECT f.* FROM f JOIN g USING (group_key)
  ORDER BY g.last_at DESC, group_key, f.changed_at DESC, f.id`;

/** Entries shown as one line: usually one, or a loan's late penalties worked out together. */
export interface AuditLogGroup {
  key: string;
  entries: AuditLogEntry[];
}

/** A member's name as typed, made into an ILIKE pattern that matches it anywhere ("" for none). */
const namePattern = (text: string) => {
  const t = text.trim().replace(/\s+/g, " ");
  return t ? `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : "";
};

export function useAuditLog() {
  const [groups, setGroups] = useState<AuditLogGroup[]>([]);
  const [tableFilter, setTableFilter] = useState<string>("all");
  // The year the change was made (null: every year), and part of a member's name.
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const [memberSearch, setMemberSearch] = useState("");
  // The years that have entries, newest first, for the year filter.
  const [years, setYears] = useState<number[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  // Rows per page follows Settings → "Rows per page elsewhere".
  const pageSize = Math.max(1, useSettings().settings.itemsPerPage || 10);

  const fetchYears = async () => {
    try {
      const rows = await dbQuery<{ y: number }>("SELECT DISTINCT EXTRACT(YEAR FROM changed_at)::int AS y FROM public.audit_log ORDER BY y DESC");
      setYears(rows.map((r) => Number(r.y)));
    } catch {
      setYears([]);
    }
  };

  // Filters can change faster than the log loads: only the latest request fills the table.
  const latest = useRef(0);
  const fetchAuditLog = async (filter: string, pageIndex: number) => {
    const request = ++latest.current;
    setIsLoading(true);
    try {
      const rows = await dbQuery<AuditLogEntry>(ENTRIES_SQL, [filter, pageSize + 1, pageIndex * pageSize, yearFilter, namePattern(memberSearch)]);
      if (request !== latest.current) return;
      const byKey = new Map<string, AuditLogEntry[]>();
      for (const row of rows) {
        const key = row.group_key ?? row.id;
        byKey.set(key, [...(byKey.get(key) ?? []), row]);
      }
      const found = [...byKey].map(([key, entries]) => ({ key, entries }));
      setHasMore(found.length > pageSize);
      setGroups(found.slice(0, pageSize));
    } catch (err: any) {
      toast({ title: "Error", description: "Failed to load audit log", variant: "destructive" });
    }
    setIsLoading(false);
  };

  useEffect(() => { fetchAuditLog(tableFilter, page); }, [tableFilter, page, pageSize, yearFilter, memberSearch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fetchYears(); }, []);

  const changeTableFilter = (filter: string) => { setTableFilter(filter); setPage(0); };
  const changeYearFilter = (year: number | null) => { setYearFilter(year); setPage(0); };
  const changeMemberSearch = (text: string) => { setMemberSearch(text); setPage(0); };

  const deleteEntry = async (id: string) => {
    try {
      await dbQuery('DELETE FROM public.audit_log WHERE id=$1', [id]);
      toast({ title: "Entry Deleted", description: "The audit log entry has been removed." });
      await fetchAuditLog(tableFilter, page);
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: "Failed to delete audit log entry", variant: "destructive" });
      return false;
    }
  };

  /** How many entries the whole log holds (for the Clear all confirmation). */
  const countAll = async () => {
    const [row] = await dbQuery<{ n: number }>("SELECT COUNT(*)::int AS n FROM public.audit_log");
    return Number(row?.n) || 0;
  };

  /** Deletes every entry. The records themselves are not touched. */
  const clearAll = async () => {
    try {
      const [row] = await dbQuery<{ n: number }>("WITH d AS (DELETE FROM public.audit_log RETURNING 1) SELECT COUNT(*)::int AS n FROM d");
      const n = Number(row?.n) || 0;
      toast({ title: "Audit log cleared", description: `${n} entr${n === 1 ? "y was" : "ies were"} removed.` });
      setPage(0);
      await Promise.all([fetchAuditLog(tableFilter, 0), fetchYears()]);
      return true;
    } catch {
      toast({ title: "Error", description: "Failed to clear the audit log", variant: "destructive" });
      return false;
    }
  };

  const refresh = () => fetchAuditLog(tableFilter, page);

  return {
    groups, tableFilter, setTableFilter: changeTableFilter,
    yearFilter, setYearFilter: changeYearFilter, years, memberSearch, setMemberSearch: changeMemberSearch,
    page, setPage, hasMore, isLoading, deleteEntry, countAll, clearAll, refresh };
}
