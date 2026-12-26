/**
 * Pen-priority palm rejection heuristic.
 *
 * Framework-free policy object: `pen` and `mouse` ALWAYS draw; `touch` is
 * rejected once a pen has been seen in the session unless finger drawing is
 * enabled. Unknown pointer types (empty string, exotic vendors) draw only
 * while no pen has been seen: a stylus vendor reporting a nonstandard type
 * string must not have its strokes swallowed by an armed palm guard, but
 * after a real pen is seen the session is stylus-first and anything that is
 * not a confirmed pen/mouse is treated as potential palm. The policy is
 * stateful (remembers pen-seen) and one instance lives per mounted canvas
 * session; a fresh instance starts un-armed.
 */

/**
 * Pointer type values that always draw (Pointer Events `pointerType`).
 * Exported as the SSOT policy strings: the native pointerType mapper and its
 * tests must import these, never re-type the literals.
 */
export const PEN_POINTER_TYPE = 'pen';
export const MOUSE_POINTER_TYPE = 'mouse';
export const TOUCH_POINTER_TYPE = 'touch';

export interface PalmRejectionOptions {
  /** Finger-drawing toggle; when true touch draws even after a pen is seen. */
  fingerDrawingEnabled: boolean;
}

export interface PalmRejectionPolicy {
  /** Whether a pointer of this type may start a stroke right now. */
  shouldDraw(pointerType: string): boolean;
}

export function createPalmRejectionPolicy(options: PalmRejectionOptions): PalmRejectionPolicy {
  let penSeen = false;
  return {
    shouldDraw(pointerType: string): boolean {
      if (pointerType === PEN_POINTER_TYPE) {
        penSeen = true;
        return true;
      }
      if (pointerType === MOUSE_POINTER_TYPE) {
        return true;
      }
      // touch + unknown types: allowed only while no pen has been seen, or
      // when the finger-drawing toggle lifts the palm guard entirely.
      const palmGuardArmed = penSeen && !options.fingerDrawingEnabled;
      return !palmGuardArmed;
    },
  };
}
