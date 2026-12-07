import { Badge } from "@/components/ui/badge";
import type { AwayMark } from "@/lib/awayMarks";

const TAG: Record<AwayMark, { label: string; variant: "default" | "outline" | "destructive" }> = {
  L: { label: "On leave", variant: "default" },
  O: { label: "Out of station", variant: "outline" },
  A: { label: "Absent", variant: "destructive" },
};

/**
 * The tag after a member's name in a meeting's amounts (Meeting Details, Budget): "On leave" in
 * the seal navy, "Out of station" dashed, "Absent" in rose. Reports and the WhatsApp message
 * write the same marks as (L), (O) and (A).
 */
export default function AwayTag({ mark }: { mark: AwayMark }) {
  return (
    <Badge variant={TAG[mark].variant} className="ml-2 py-0 align-middle leading-4">
      {TAG[mark].label}
    </Badge>
  );
}
