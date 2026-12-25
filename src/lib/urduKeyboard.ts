/**
 * The phonetic Urdu layout: each English key types the Urdu letter that sounds like it, Shift the
 * related one (t ت, Shift+T ٹ). It follows the common Urdu phonetic keyboards, so anyone used to
 * one of those can type straight away.
 */

export interface UrduKey {
  /** The English key, in lower case. */
  key: string;
  urdu: string;
  /** With Shift. */
  shift?: string;
}

const k = (key: string, urdu: string, shift?: string): UrduKey => ({ key, urdu, shift });

/** Laid out as on an English keyboard, so the panel also shows which key types what. */
export const URDU_ROWS: UrduKey[][] = [
  [k("q", "ق", "ْ"), k("w", "و", "ؤ"), k("e", "ع", "ٰ"), k("r", "ر", "ڑ"), k("t", "ت", "ٹ"), k("y", "ے", "َ"), k("u", "ء", "ئ"), k("i", "ی", "ِ"), k("o", "ہ", "ۃ"), k("p", "پ", "ُ")],
  [k("a", "ا", "آ"), k("s", "س", "ص"), k("d", "د", "ڈ"), k("f", "ف", "ً"), k("g", "گ", "غ"), k("h", "ح", "ھ"), k("j", "ج", "ض"), k("k", "ک", "خ"), k("l", "ل", "ّ")],
  [k("z", "ز", "ذ"), k("x", "ش", "ژ"), k("c", "چ", "ث"), k("v", "ط", "ظ"), k("b", "ب"), k("n", "ن", "ں"), k("m", "م", "أ")],
];

export const URDU_DIGITS = ["۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹", "۰"];

/** Punctuation with an English key of its own; the figures stay as typed, like the date the app fills in. */
const PUNCTUATION: Record<string, string> = { ".": "۔", ",": "،", "?": "؟", ";": "؛" };

export const URDU_MARKS: { char: string; key?: string }[] = [
  ...Object.entries(PUNCTUATION).map(([key, char]) => ({ char, key })),
  { char: ":" }, { char: "!" }, { char: "(" }, { char: ")" }, { char: "_" }, { char: "*" },
];

const LETTERS = new Map(URDU_ROWS.flat().map((x) => [x.key, x]));

/** A vowel sign (zabar, zer, tashdeed…), which needs a letter to sit on to be seen. */
export const isUrduSign = (char: string) => /^\p{M}$/u.test(char);

/**
 * What a key press types in Urdu, or null to leave it alone. Caps Lock is ignored. A press that is
 * already Urdu (Windows' own Urdu keyboard) isn't in the layout, so it goes through as it is.
 */
export function urduFor(key: string, shift: boolean): string | null {
  const letter = LETTERS.get(key.toLowerCase());
  if (letter) return (shift && letter.shift) || letter.urdu;
  return PUNCTUATION[key] ?? null;
}
