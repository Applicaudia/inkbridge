"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOUCH_POINTER_TYPE = exports.MOUSE_POINTER_TYPE = exports.PEN_POINTER_TYPE = void 0;
exports.createPalmRejectionPolicy = createPalmRejectionPolicy;
/**
 * Pointer type values that always draw (Pointer Events `pointerType`).
 * Exported as the SSOT policy strings: the native pointerType mapper and its
 * tests must import these, never re-type the literals.
 */
exports.PEN_POINTER_TYPE = 'pen';
exports.MOUSE_POINTER_TYPE = 'mouse';
exports.TOUCH_POINTER_TYPE = 'touch';
function createPalmRejectionPolicy(options) {
    let penSeen = false;
    return {
        shouldDraw(pointerType) {
            if (pointerType === exports.PEN_POINTER_TYPE) {
                penSeen = true;
                return true;
            }
            if (pointerType === exports.MOUSE_POINTER_TYPE) {
                return true;
            }
            // touch + unknown types: allowed only while no pen has been seen, or
            // when the finger-drawing toggle lifts the palm guard entirely.
            const palmGuardArmed = penSeen && !options.fingerDrawingEnabled;
            return !palmGuardArmed;
        },
    };
}
