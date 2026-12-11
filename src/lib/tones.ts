/**
 * MSO's colours (2026-12-10): each part of MSO has its own colour, and every card is tinted in
 * one. The colours are CSS custom properties in index.css ("Colours by area"); a `tone-…` class
 * puts an element and everything inside it in that colour (its table heads, year bars, tinted
 * boxes, tabs and button icons follow), and `tinted` gives a card that colour's pale background.
 */
export type Tone = "navy" | "sky" | "teal" | "emerald" | "gold" | "violet" | "plum" | "indigo" | "cyan" | "rose";

/** The colour of each page, by route. Pages not listed (Settings, Login details) are seal navy. */
const AREA: Record<string, Tone> = {
  "/": "navy",
  "/meetings": "violet",
  "/loans": "teal",
  "/members": "sky",
  "/reserve": "gold",
  "/profit-distribution": "plum",
  "/savings": "emerald",
  "/reports": "indigo",
  "/audit-log": "cyan",
};

export const areaTone = (pathname: string): Tone => AREA[pathname] ?? "navy";

/** The class that puts an element, and everything in it, in a colour. */
export const toneClass = (tone?: Tone | null) => (tone ? `tone-${tone}` : "");

/** A card in a colour: its pale background and a hairline of the same colour. */
export const tinted = (tone?: Tone | null) => (tone ? `tone-${tone} tinted` : "tinted");

/** The colours a member can be given (rose is kept for overdue and loss). */
const MEMBER_TONES: Tone[] = ["sky", "teal", "violet", "emerald", "plum", "gold", "indigo", "cyan"];

/** A member's own colour, the same wherever they appear (their card, their photo's initials). */
export function memberTone(id: string): Tone {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return MEMBER_TONES[h % MEMBER_TONES.length];
}
