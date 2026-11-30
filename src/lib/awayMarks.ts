/** "L" on leave (asked the committee beforehand, excused), "A" absent (an absence charge). */
export type AwayMark = "L" | "A";

/** Each member's mark at one meeting, for those who were not present. */
export function awayMarks(attendance: { memberId: string; present: boolean; onLeave?: boolean }[]): Map<string, AwayMark> {
  return new Map(attendance.filter((a) => !a.present).map((a) => [a.memberId, a.onLeave ? "L" : "A"] as const));
}
