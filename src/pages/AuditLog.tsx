import { Fragment, useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Card, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ChevronDown, Trash2, History, Loader2, Undo2, ChevronLeft, ChevronRight, Eraser, Search } from "lucide-react";
import { format } from "date-fns";
import { useSettings } from "@/contexts/SettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuditLog, AuditLogEntry } from "@/hooks/useAuditLog";
import { parseLocalDate } from "@/hooks/useLoans";
import { useToast } from "@/hooks/use-toast";
import { prepareUndo, undoKind, type PreparedUndo, type UndoFormat } from "@/lib/auditUndo";
import { ACTION_LABEL, AUDIT_AREAS, describeEntry, describeGroup } from "@/lib/auditDescribe";
import RowMenu from "@/components/RowMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn, timePattern } from "@/lib/utils";

const AUDITED_TABLES = [{ value: "all", label: "All changes" }, ...Object.entries(AUDIT_AREAS).map(([value, label]) => ({ value, label }))];

const ACTION_BADGE_VARIANT: Record<AuditLogEntry["action"], "secondary" | "default" | "destructive"> = {
  insert: "secondary",
  update: "default",
  delete: "destructive",
};

// Undo is an outline in seal gold, as in the mockup: it changes records, but can be reversed.
const UNDO_BUTTON = "border-seal-gold text-warning hover:bg-warning-soft hover:text-warning-soft-foreground";

export default function AuditLog() {
  const { settings } = useSettings();
  const { isAdmin } = useAuth();
  const { refreshData } = useOrganization();
  const { toast } = useToast();
  const {
    groups, tableFilter, setTableFilter, yearFilter, setYearFilter, years, setMemberSearch,
    page, setPage, hasMore, isLoading, deleteEntry, countAll, clearAll, refresh,
  } = useAuditLog();
  // The member search as typed; the log is searched once typing pauses.
  const [searchText, setSearchText] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setMemberSearch(searchText), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);
  const filtered = tableFilter !== "all" || yearFilter !== null || searchText.trim() !== "";
  // Late penalties shown as one line that have been opened to their entries.
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const [entryToView, setEntryToView] = useState<AuditLogEntry | null>(null);
  const [entryToDelete, setEntryToDelete] = useState<AuditLogEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  // Clear all: the number of entries it will remove (null while the confirmation is closed).
  const [clearCount, setClearCount] = useState<number | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  // Undo: the entry being checked against the records, then the confirmation saying what will change.
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [pendingUndo, setPendingUndo] = useState<PreparedUndo | null>(null);
  const [isUndoing, setIsUndoing] = useState(false);

  const undoFormat: UndoFormat = {
    day: (key) => format(parseLocalDate(key), settings.dateFormat),
    money: (n) => `${settings.currency} ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
    dateFormat: settings.dateFormat,
  };
  // "08/11/2026 · 4:15 PM"
  const when = (entry: AuditLogEntry) => {
    const at = new Date(entry.changed_at);
    return `${format(at, settings.dateFormat)} · ${format(at, timePattern(settings.timeFormat))}`;
  };

  const startUndo = async (entry: AuditLogEntry) => {
    setCheckingId(entry.id);
    try {
      const prepared = await prepareUndo(entry, undoFormat);
      if ("reason" in prepared) toast({ title: "Can't undo this change", description: prepared.reason, variant: "destructive" });
      else {
        setEntryToView(null);
        setPendingUndo(prepared);
      }
    } catch (err: unknown) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Failed to check the change", variant: "destructive" });
    } finally {
      setCheckingId(null);
    }
  };

  const handleUndoConfirm = async () => {
    if (!pendingUndo) return;
    setIsUndoing(true);
    try {
      const message = await pendingUndo.run();
      toast({ title: "Change undone", description: message });
      await refresh();
      // Other pages read the shared records, which this has just changed.
      refreshData().catch(() => {});
    } catch (err: unknown) {
      toast({ title: "Not undone", description: err instanceof Error ? err.message : "Failed to undo the change", variant: "destructive" });
    } finally {
      setIsUndoing(false);
      setPendingUndo(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!entryToDelete) return;
    setIsDeleting(true);
    await deleteEntry(entryToDelete.id);
    setIsDeleting(false);
    setEntryToDelete(null);
  };

  const openClearAll = async () => {
    try {
      setClearCount(await countAll());
    } catch {
      toast({ title: "Error", description: "Failed to count the audit log entries", variant: "destructive" });
    }
  };

  const handleClearConfirm = async () => {
    setIsClearing(true);
    await clearAll();
    setIsClearing(false);
    setClearCount(null);
  };

  const viewed = entryToView ? describeEntry(entryToView, undoFormat) : null;
  const viewedUndo = entryToView ? undoKind(entryToView) : null;
  const toDelete = entryToDelete ? describeEntry(entryToDelete, undoFormat) : null;
  // An update lists before and after; an addition only what was recorded, a removal what was removed.
  const columns = entryToView?.action === "update" ? ["Before", "After"] : entryToView?.action === "delete" ? ["Removed"] : ["Recorded"];

  // One entry's row; `inGroup`: listed under the line that sums up its loan's penalties.
  const entryRow = (entry: AuditLogEntry, inGroup = false) => {
    const undo = undoKind(entry);
    const d = describeEntry(entry, undoFormat);
    return (
      <TableRow key={entry.id} className={cn(inGroup && "bg-muted/40")}>
        <TableCell className="figure whitespace-nowrap px-4 align-top text-body-sm text-muted-foreground">
          {when(entry)}
        </TableCell>
        <TableCell className={cn("min-w-[220px] align-top", inGroup && "pl-8")}>
          <div className="flex items-center gap-2">
            <Badge variant={ACTION_BADGE_VARIANT[entry.action]} className="shrink-0">{ACTION_LABEL[entry.action]}</Badge>
            <span className="text-body-md font-medium text-foreground">{d.title}</span>
          </div>
          {d.detail && <p className="mt-0.5 text-body-sm text-muted-foreground">{d.detail}</p>}
        </TableCell>
        <TableCell className="align-top text-body-sm">{entry.changed_by || "—"}</TableCell>
        <TableCell className="px-4 text-right align-top">
          <div className="flex justify-end gap-1">
            <Button variant="outline" size="sm" className="px-2" onClick={() => setEntryToView(entry)}>
              View
            </Button>
            {/* Only changes the app can reverse get an Undo; View says why the others can't.
                An empty slot keeps the buttons lined up down the table. */}
            {isAdmin && (undo.kind ? (
              <Button
                variant="outline"
                size="sm"
                className={cn("px-2", UNDO_BUTTON)}
                disabled={checkingId !== null || isUndoing}
                onClick={() => startUndo(entry)}
              >
                {checkingId === entry.id && <Loader2 className="animate-spin" />} Undo
              </Button>
            ) : (
              <Button variant="outline" size="sm" className="invisible px-2" tabIndex={-1} aria-hidden>
                Undo
              </Button>
            ))}
            {isAdmin && (
              <RowMenu label={`More for "${d.title}"`}>
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setEntryToDelete(entry)}>
                  <Trash2 aria-hidden /> Delete entry
                </DropdownMenuItem>
              </RowMenu>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  };

  return (
    <div className="space-y-5">
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div>
          <h1 className="font-headline text-headline-lg text-foreground">Audit Log</h1>
          <p className="text-body-md text-muted-foreground">Every change to members and money records, automatically tracked</p>
        </div>
        {isAdmin && (
          <Button
            variant="danger"
            disabled={isLoading || (groups.length === 0 && page === 0 && !filtered)}
            onClick={openClearAll}
          >
            <Eraser /> Clear all
          </Button>
        )}
      </div>

      {/* Filters: a member's name, the year of the change, the area it was in */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-72 max-w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by member name…"
            aria-label="Search the log by member name"
            className="pl-9"
          />
        </div>
        <Select value={yearFilter === null ? "all" : String(yearFilter)} onValueChange={(v) => setYearFilter(v === "all" ? null : Number(v))}>
          <SelectTrigger className="w-[130px]" aria-label="Year of the change"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All years</SelectItem>
            {years.map((y) => <SelectItem key={y} value={String(y)}><span className="figure">{y}</span></SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={tableFilter} onValueChange={setTableFilter}>
          <SelectTrigger className="w-[200px]" aria-label="Area of the change"><SelectValue /></SelectTrigger>
          <SelectContent>
            {AUDITED_TABLES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <Card tone="cyan" className="ledger-sheet overflow-hidden">
        <div className="border-b border-border px-4 py-3">
          <CardTitle>Change History</CardTitle>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-tone" /></div>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <History className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-body-md text-muted-foreground">{filtered ? "No changes match the search and filters" : "No changes recorded yet"}</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">When</TableHead>
                <TableHead>What happened</TableHead>
                <TableHead>Changed By</TableHead>
                <TableHead className="px-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map(({ key, entries }) => {
                if (entries.length === 1) return entryRow(entries[0]);
                const open = openGroups.has(key);
                const d = describeGroup(entries, undoFormat);
                return (
                  <Fragment key={key}>
                    <TableRow>
                      <TableCell className="figure whitespace-nowrap px-4 align-top text-body-sm text-muted-foreground">{when(entries[0])}</TableCell>
                      <TableCell className="min-w-[220px] align-top">
                        <div className="flex items-center gap-2">
                          <Badge variant="muted" className="shrink-0">Automatic</Badge>
                          <span className="text-body-md font-medium text-foreground">{d.title}</span>
                        </div>
                        <p className="mt-0.5 text-body-sm text-muted-foreground">{d.detail}</p>
                      </TableCell>
                      <TableCell className="align-top text-body-sm">{entries[0].changed_by || "—"}</TableCell>
                      <TableCell className="px-4 text-right align-top">
                        <Button variant="outline" size="sm" className="px-2" aria-expanded={open} onClick={() => toggleGroup(key)}>
                          {open ? "Hide" : "Show"} <span className="figure">{entries.length}</span> entries
                          <ChevronDown aria-hidden className={cn("!size-3 transition-transform duration-200", open && "rotate-180")} />
                        </Button>
                      </TableCell>
                    </TableRow>
                    {open && entries.map((entry) => entryRow(entry, true))}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {(page > 0 || hasMore) && (
        <nav aria-label="Pages of the audit log" className="flex items-center justify-between border-t border-border pt-2">
          <Button variant="outline" size="sm" className="gap-1 px-2" disabled={page === 0} onClick={() => setPage(page - 1)}>
            <ChevronLeft className="!size-3" /> Previous
          </Button>
          <span className="figure text-body-sm text-muted-foreground" aria-live="polite">Page {page + 1}</span>
          <Button variant="outline" size="sm" className="gap-1 px-2" disabled={!hasMore} onClick={() => setPage(page + 1)}>
            Next <ChevronRight className="!size-3" />
          </Button>
        </nav>
      )}

      {/* View: the entry in words, with its values */}
      <Dialog open={!!entryToView} onOpenChange={(o) => { if (!o) setEntryToView(null); }}>
        <DialogContent className="max-w-2xl gap-0 overflow-hidden p-0">
          {entryToView && viewed && viewedUndo && (
            <>
              <div className="border-b border-border px-5 py-3.5 pr-14">
                <div className="flex items-center gap-2">
                  <Badge variant={ACTION_BADGE_VARIANT[entryToView.action]} className="shrink-0">{ACTION_LABEL[entryToView.action]}</Badge>
                  <DialogTitle>{viewed.title}</DialogTitle>
                </div>
                <DialogDescription className="mt-1">{viewed.detail}</DialogDescription>
              </div>
              <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto p-5">
                <dl className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-muted/60 p-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <dt className="text-label-sm text-muted-foreground">When</dt>
                    <dd className="figure text-body-md text-foreground">{when(entryToView)}</dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-label-sm text-muted-foreground">Changed by</dt>
                    <dd className="text-body-md text-foreground">{entryToView.changed_by || "—"}</dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-label-sm text-muted-foreground">Area</dt>
                    <dd className="text-body-md text-foreground">{AUDIT_AREAS[entryToView.table_name] ?? "All records"}</dd>
                  </div>
                </dl>
                {viewed.fields.length > 0 && (
                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="px-4">Detail</TableHead>
                          {columns.map((c) => <TableHead key={c}>{c}</TableHead>)}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {viewed.fields.map((f) => (
                          <TableRow key={f.label}>
                            <TableCell className="px-4 py-1.5 text-body-sm text-muted-foreground">{f.label}</TableCell>
                            {entryToView.action === "update" ? (
                              <>
                                <TableCell className="py-1.5 text-body-md">{f.before}</TableCell>
                                <TableCell className="py-1.5 text-body-md font-semibold">{f.after}</TableCell>
                              </>
                            ) : (
                              <TableCell className="py-1.5 text-body-md">{entryToView.action === "delete" ? f.before : f.after}</TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                <p className="text-body-sm">
                  <span className="font-semibold text-foreground">Undo: </span>
                  {viewedUndo.kind ? "This change can be undone with the Undo button." : <span className="text-muted-foreground">{viewedUndo.reason}</span>}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/50 px-5 py-3">
                {isAdmin && viewedUndo.kind && (
                  <Button variant="outline" className={UNDO_BUTTON} disabled={checkingId !== null || isUndoing} onClick={() => startUndo(entryToView)}>
                    {checkingId === entryToView.id ? <Loader2 className="animate-spin" /> : <Undo2 />} Undo
                  </Button>
                )}
                <Button onClick={() => setEntryToView(null)}>Close</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Undo Confirmation */}
      <AlertDialog open={!!pendingUndo} onOpenChange={(o) => { if (!o && !isUndoing) setPendingUndo(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingUndo?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pendingUndo?.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUndoing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Stays open until the undo has finished.
                e.preventDefault();
                handleUndoConfirm();
              }}
              disabled={isUndoing}
            >
              {isUndoing ? "Undoing…" : "Undo"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!entryToDelete} onOpenChange={(o) => { if (!o) setEntryToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this audit log entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && <>Removes “{toDelete.title}{toDelete.detail ? `: ${toDelete.detail}` : ""}” from the audit log. </>}
              The record itself is not changed, but this change can no longer be undone. Deleting an entry can't be reversed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteConfirm} disabled={isDeleting} className={buttonVariants({ variant: "destructive" })}>
              {isDeleting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Clear all Confirmation */}
      <AlertDialog open={clearCount !== null} onOpenChange={(o) => { if (!o && !isClearing) setClearCount(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear the whole audit log?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently deletes all <span className="figure">{clearCount}</span> entr{clearCount === 1 ? "y" : "ies"}, whatever the filter shows. Your records
              (members, savings, loans, reserve fund and meetings) are not changed, but none of these past changes can be undone
              afterwards. This can't be reversed, except by restoring a backup.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isClearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleClearConfirm();
              }}
              disabled={isClearing}
              className={buttonVariants({ variant: "destructive" })}
            >
              {isClearing ? "Clearing…" : "Clear all"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
