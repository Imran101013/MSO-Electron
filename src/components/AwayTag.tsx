import { Badge } from "@/components/ui/badge";
import type { AwayMark } from "@/lib/awayMarks";

const TAG: Record<AwayMark, { label: string; variant: "warning" | "muted" | "destructive" }> = {
  L: { label: "On leave", variant: "warning" },
  O: { label: "Out of station", variant: "muted" },
  A: { label: "Absent", variant: "destructive" },
};

/**
 * The tag after a member's name in a meeting's amounts (Meeting Details, Savings): "On leave" in
 * amber, "Out of station" in grey, "Absent" in rose (present is green wherever it is shown).
 * Reports and the WhatsApp message write the same marks as (L), (O) and (A).
 */
export default function AwayTag({ mark }: { mark: AwayMark }) {
  return (
    <Badge variant={TAG[mark].variant} className="ml-2 py-0 align-middle leading-4">
      {TAG[mark].label}
    </Badge>
  );
}
