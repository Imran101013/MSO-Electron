import { useSyncExternalStore } from "react";
import { useSettings } from "@/contexts/SettingsContext";

// Motion in MSO (2026-12-24): pages settle in, headline figures count up, charts draw. All of it is
// off when Settings → Animations is off or Windows asks for less motion (Settings → Accessibility →
// Visual effects → Animation effects, which Chromium reports as prefers-reduced-motion). The CSS
// side follows the same two switches in index.css; this hook is for motion driven from script
// (CountUp, the charts).

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mql = window.matchMedia(REDUCED);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

const reducedNow = () => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(REDUCED).matches;

/** Whether script-driven motion may run: Settings → Animations on, and no reduced-motion request. */
export function useMotionAllowed(): boolean {
  const { settings } = useSettings();
  const reduced = useSyncExternalStore(subscribe, reducedNow, () => false);
  return settings.enableAnimations && !reduced;
}

/** Props for a Recharts series: its own draw-in when motion is allowed, none otherwise. */
export function chartMotion(allowed: boolean, duration = 800, begin = 150) {
  return allowed
    ? { isAnimationActive: true, animationBegin: begin, animationDuration: duration, animationEasing: "ease-out" as const }
    : { isAnimationActive: false };
}
