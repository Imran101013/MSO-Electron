import { Badge } from "@/components/ui/badge";
import type { AwayMark } from "@/lib/awayMarks";

/**
 * The tag after a member's name in a meeting's amounts (Meeting Details, Budget): "On leave" in
 * the seal navy, "Absent" in rose. Reports and the WhatsApp message write the same marks as (L)
 * and (A).
 */
export default function AwayTag({ mark }: { mark: AwayMark }) {
  return (
    <Badge variant={mark === "A" ? "destructive" : "default"} className="ml-2 py-0 align-middle leading-4">
      {mark === "A" ? "Absent" : "On leave"}
    </Badge>
  );
}
