import { useRef } from "react";

/**
 * Wraps a form's save so that a second click (a double-click, or Enter pressed twice) while it is
 * still running does nothing. Disabling the button isn't enough: the form is checked before the save
 * starts, and a click in that moment would record the money twice.
 */
export function useOnce<A extends unknown[]>(save: (...args: A) => Promise<unknown>): (...args: A) => Promise<void> {
  const running = useRef(false);
  return async (...args: A) => {
    if (running.current) return;
    running.current = true;
    try {
      await save(...args);
    } finally {
      running.current = false;
    }
  };
}
