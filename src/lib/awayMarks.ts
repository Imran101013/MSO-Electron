/**
 * "L" on leave (asked the committee beforehand, excused), "O" out of station (never an absence),
 * "A" absent (an absence charge).
 */
export type AwayMark = "L" | "O" | "A";

/** Each member's mark at one meeting, for those who were not present. */
export function awayMarks(attendance: { memberId: string; present: boolean; onLeave?: boolean; outOfStation?: boolean }[]): Map<string, AwayMark> {
  return new Map(attendance.filter((a) => !a.present).map((a) => [a.memberId, a.outOfStation ? "O" : a.onLeave ? "L" : "A"] as const));
}
