import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Copy, Loader2, MessageCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import UrduTextarea from "@/components/UrduTextarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSettings } from "@/contexts/SettingsContext";
import { dbQuery } from "@/lib/db";
import { formatTime } from "@/lib/utils";
import { CIRCULAR_FIELDS, circularValues, fillCircular, unfilledFields, type CircularMeeting } from "@/lib/circular";
import { format } from "date-fns";

type ShareResult = { opened?: "app" | "web"; copied?: boolean; error?: string };
type Bridge = { shareWhatsApp?: (text: string) => Promise<ShareResult> };
type Scheduled = CircularMeeting & { id: string };

const dayOf = (key: string) => { const [y, m, d] = key.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };

/**
 * The circular for a scheduled meeting, filled in from the format in Settings and editable here
 * before it goes to WhatsApp. Edits made here are for this one message; the format stays as saved.
 */
export default function CircularShareDialog({ open, onOpenChange, template }: { open: boolean; onOpenChange: (open: boolean) => void; template: string }) {
  const { settings } = useSettings();
  const [scheduled, setScheduled] = useState<Scheduled[] | null>(null);
  const [meetingId, setMeetingId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setScheduled(null);
    dbQuery<Scheduled>(
      "SELECT id, meeting_date::text AS meeting_date, meeting_time::text AS meeting_time, venue FROM public.upcoming_meetings WHERE meeting_date >= CURRENT_DATE ORDER BY meeting_date, meeting_time",
    )
      .catch(() => [] as Scheduled[])
      .then((rows) => {
        if (!active) return;
        setScheduled(rows);
        setMeetingId(rows[0]?.id ?? null);
        setText(fillCircular(template, rows[0] ?? null, settings.dateFormat, settings.timeFormat));
      });
    return () => { active = false; };
    // Filled once each time the dialog opens; the edits that follow are the user's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pickMeeting = (id: string) => {
    setMeetingId(id);
    setText(fillCircular(template, scheduled?.find((m) => m.id === id) ?? null, settings.dateFormat, settings.timeFormat));
  };

  const meetingLabel = (m: Scheduled) =>
    [format(dayOf(m.meeting_date), settings.dateFormat), formatTime(m.meeting_time, settings.timeFormat), m.venue].filter(Boolean).join(" · ");

  const missing = unfilledFields(text);
  // Here the fields are already filled in, so the keyboard offers the meeting's details themselves.
  const meeting = scheduled?.find((m) => m.id === meetingId);
  const values = meeting ? circularValues(meeting, settings.dateFormat, settings.timeFormat) : {};
  const inserts = CIRCULAR_FIELDS.flatMap((f) => (values[f.token] ? [{ label: f.label, text: values[f.token] }] : []));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Circular copied", { description: "Paste it into the WhatsApp group with Ctrl+V." });
    } catch {
      toast.error("Unable to copy the circular");
    }
  };

  const share = async () => {
    const api = (window as unknown as { electronAPI?: Bridge }).electronAPI;
    if (!api?.shareWhatsApp) {
      toast.error("Unable to open WhatsApp", { description: "Sharing is available in the desktop app." });
      return;
    }
    setSharing(true);
    try {
      const res = await api.shareWhatsApp(text);
      if (res.error) toast.error("Unable to open WhatsApp", { description: res.error });
      else {
        if (res.copied) toast.success("Circular copied: paste it in WhatsApp", { description: "It's too long to be typed in for you. Choose the group, then press Ctrl+V.", duration: 15000 });
        else toast.success(res.opened === "app" ? "WhatsApp opened" : "WhatsApp Web opened", { description: "Choose the group; the circular is typed in, ready to send." });
        onOpenChange(false);
      }
    } catch (err) {
      toast.error("Unable to open WhatsApp", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSharing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
        <div className="shrink-0 border-b border-border px-5 py-3.5 pr-14">
          <DialogTitle>Share the meeting circular</DialogTitle>
          <DialogDescription>Check and change it as needed; the format in Settings stays as saved.</DialogDescription>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
          {scheduled === null ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-tone" /></div>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <Label className="text-label-sm font-semibold leading-[15px]">For the meeting</Label>
                {scheduled.length > 0 ? (
                  <Select value={meetingId ?? undefined} onValueChange={pickMeeting}>
                    <SelectTrigger className="figure"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {scheduled.map((m) => (
                        <SelectItem key={m.id} value={m.id} className="figure">{meetingLabel(m)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-body-md text-muted-foreground">No meeting is scheduled. Schedule one on the Meetings page to fill in its date and day, or type them below.</p>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="circularText" className="text-label-sm font-semibold leading-[15px]">Circular</Label>
                <UrduTextarea
                  id="circularText"
                  inserts={inserts}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={9}
                  className="resize-y text-base leading-loose"
                />
              </div>
              {missing.length > 0 && (
                <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                  <span>
                    Still to fill in: {missing.map((f) => `${f.label} (${f.token})`).join(", ")}. Replace {missing.length === 1 ? "it" : "them"} before sending.
                  </span>
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/50 px-5 py-3">
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={copy} disabled={scheduled === null || !text.trim()}>
              <Copy /> Copy
            </Button>
            <Button type="button" onClick={share} disabled={scheduled === null || sharing || !text.trim()}>
              {sharing ? <Loader2 className="animate-spin" /> : <MessageCircle />} Share on WhatsApp
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
