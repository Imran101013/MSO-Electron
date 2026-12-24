import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useMotionAllowed } from "@/lib/motion";

/**
 * A headline figure that adds up from zero to its value when it first shows (2026-12-24, at the
 * user's request: "the numbers should count on first load on every page"), like a total being
 * totted up in the register.
 *
 * - It takes the figure exactly as the page formats it ("125,000", "3 loans · 12,500",
 *   "+1,250.00") and counts every number in it together, keeping its commas and decimals; when
 *   it lands, the page's own text is shown, so the final figure is never anything but that.
 * - It counts once, the first time it has a value other than zero: on opening the page, or when
 *   the records arrive if they are still loading ("—" or 0 until then). Later changes (a payment
 *   recorded, another year chosen) show at once.
 * - The finished figure's width is held while it counts, so nothing around it moves, and a lone
 *   number counts from its right edge, units fixed, like an adding machine.
 * - Not with Settings → Animations off or reduced motion asked for (lib/motion.ts), and never for
 *   dates or times. Screen readers are given the final figure.
 */

interface Token {
  value: number;
  decimals: number;
  /** Digits in the last comma group and in the ones before it (3, 3; or 3, 2 for 12,34,567); 0 when the figure has no commas. */
  primary: number;
  secondary: number;
}

interface Parsed {
  /** The text around the numbers: one more than the numbers. */
  literals: string[];
  tokens: Token[];
  /** One number, with at most a sign or a short prefix before it and nothing after. */
  lone: boolean;
}

const NUMBER = /\d+(?:,\d+)*(?:\.\d+)?/g;
// A date or a time (12/05/2026, 2026-05-12, 20:00) is never counted.
const DATE_OR_TIME = /\d\s*[/:]\s*\d|\d-\d/;

function parse(text: string): Parsed | null {
  if (!text || DATE_OR_TIME.test(text)) return null;
  const literals: string[] = [];
  const tokens: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(NUMBER)) {
    const raw = m[0];
    const [int, frac = ""] = raw.split(".");
    const groups = int.split(",");
    literals.push(text.slice(last, m.index));
    tokens.push({
      value: Number(raw.replace(/,/g, "")),
      decimals: frac.length,
      primary: groups.length > 1 ? groups[groups.length - 1].length : 0,
      secondary: groups.length > 2 ? groups[groups.length - 2].length : groups.length > 1 ? groups[groups.length - 1].length : 0,
    });
    last = (m.index ?? 0) + raw.length;
  }
  if (tokens.length === 0 || tokens.some((t) => !Number.isFinite(t.value))) return null;
  literals.push(text.slice(last));
  const lone = tokens.length === 1 && literals[1] === "" && literals[0].length <= 3;
  return { literals, tokens, lone };
}

function group(int: string, primary: number, secondary: number): string {
  if (!primary || int.length <= primary) return int;
  let head = int.slice(0, -primary);
  let out = int.slice(-primary);
  while (head.length > secondary) {
    out = `${head.slice(-secondary)},${out}`;
    head = head.slice(0, -secondary);
  }
  return `${head},${out}`;
}

function compose(p: Parsed, values: number[]): string {
  let s = p.literals[0];
  p.tokens.forEach((t, i) => {
    const [int, frac] = Math.max(0, values[i]).toFixed(t.decimals).split(".");
    s += group(int, t.primary, t.secondary) + (frac ? `.${frac}` : "") + p.literals[i + 1];
  });
  return s;
}

// Quick at first, settling gently on the last digits.
const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);

interface CountUpProps {
  value: string | number;
  /** Milliseconds; 900 by default. */
  duration?: number;
  className?: string;
}

export default function CountUp({ value, duration = 900, className }: CountUpProps) {
  const text = String(value);
  const motion = useMotionAllowed();
  const parsed = useMemo(() => parse(text), [text]);
  const nonzero = !!parsed && parsed.tokens.some((t) => t.value > 0);

  // Armed until the figure has first shown a value; running while it counts.
  const armed = useRef(true);
  const running = useRef(false);
  const shown = useRef<number[] | null>(null);
  // Starts on its zero frame when it is going to count, so the final figure never flashes first.
  const [frame, setFrame] = useState<string | null>(() =>
    motion && parsed && nonzero ? compose(parsed, parsed.tokens.map(() => 0)) : null,
  );

  useLayoutEffect(() => {
    if (!motion || !parsed || !nonzero || !(armed.current || running.current)) {
      running.current = false;
      shown.current = null;
      if (nonzero) armed.current = false; // shown without counting: its first load is over
      setFrame(null);
      return;
    }
    armed.current = false;
    running.current = true;
    const target = parsed.tokens.map((t) => t.value);
    // A figure that changes while it counts carries on from where it is.
    const from = shown.current?.length === target.length ? shown.current : target.map(() => 0);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      if (t >= 1) {
        running.current = false;
        shown.current = null;
        setFrame(null);
        return;
      }
      const e = easeOutQuart(t);
      const values = target.map((v, i) => from[i] + (v - from[i]) * e);
      shown.current = values;
      setFrame(compose(parsed, values));
      raf = requestAnimationFrame(tick);
    };
    setFrame(compose(parsed, from));
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [parsed, nonzero, motion, duration]);

  if (frame === null) return className ? <span className={className}>{text}</span> : <>{text}</>;
  return (
    <span className={cn("count-up", parsed?.lone && "count-up-end", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="count-up-sizer">
        {text}
      </span>
      <span aria-hidden>{frame}</span>
    </span>
  );
}
