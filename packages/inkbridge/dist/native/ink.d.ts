/**
 * Native (react-native) ink capture canvas + replay view. E-ink rendering
 * mode folds Onyx/BOOX detection into the RNGH/SVG arm (coarser live-path
 * throttle; no vendor SDK). On Android (API 29+, all devices) capture
 * renders the live stroke through a native GLFrontBufferedRenderer wet
 * layer; below API 29, on renderer init failure, and on iOS the RNGH + SVG
 * arm serves the same seam. `captureArm` forces an arm; 'auto' (default)
 * keeps the device-driven choice.
 *
 * Both capture arms share ONE gesture-decision module (resolveStrokeGestureEnd
 * + the palm-policy/pen-seen session): the RNGH arm consumes it from its Pan
 * callbacks, the GLFBR arm from the native stroke-end event, so eraser tap
 * rule, cancel discard, tap-dots, and commit shape can never drift between
 * arms. The GLFBR native view is capture owner (MotionEvent toolType +
 * pressure + historical batches, requestUnbufferedDispatch) and emits RAW
 * PHYSICAL-PIXEL view coords; JS converts px->dp (PixelRatio) and applies the
 * same letterbox transform + codec as the RNGH arm. The native layer holds at
 * most ONE finished stroke (retention covering the commit round trip; cleared
 * by the clearToken prop on any pageData change or rejection); committed
 * strokes replay through the SVG layer beneath (captureRef cannot snapshot a
 * SurfaceView: store screenshots show a hole at the live stroke - accepted).
 * MotionEvent toolType values are a DIFFERENT numeric space than RNGH
 * pointerType (FINGER=1 collides with RNGH STYLUS=1): each arm has its own
 * mapping and must not borrow the other's.
 */
import React from 'react';
import { type ActiveStrokeShape, type InkStroke } from '../core/model';
import type { InkCanvasProps, InkViewProps, InkVisionCaptureHostProps } from '../core/seam';
import { type RenderInkPageToPng } from '../core/seam';
/**
 * Minimum margin between the capture host view and the drawable page-rect
 * box (view points): the page-rect fit insets the host by this per side, so
 * the binding dimension keeps exactly this gap and the former letterbox
 * dimension keeps more (inert host margin). Exported for the capture
 * -geometry tests (tests import shared constants).
 */
export declare const PAGE_MARGIN_PX = 16;
/**
 * NATIVE numeric pointerType to palm-policy string. Native members 0-3 are
 * enumerated: stylus is 'pen', mouse is 'mouse'; touch, OTHER, and any
 * unrecognized value ride the 'touch' arm: drawn while no pen has been seen,
 * rejected after (reuse an existing policy string, never a new one). RNGH
 * arm ONLY: the GLFBR arm consumes Android MotionEvent toolType constants
 * instead (see motionEventToolTypeToPolicy) - the two numeric spaces are not
 * interchangeable.
 */
export declare function nativePointerTypeToPolicy(pointerType: number): string;
/**
 * MotionEvent toolType to palm-policy string (GLFBR arm). Stylus is 'pen',
 * mouse is 'mouse'; finger, the stylus-eraser TIP, unknown, and any
 * unrecognized value ride the 'touch' arm (policy decision: the Android
 * eraser tip is not a v1 tool, so it draws only under the finger rules).
 * All five constants enumerated and unit-pinned.
 */
export declare function motionEventToolTypeToPolicy(toolType: number): string;
/**
 * Final decision for one completed stroke gesture. Shared by BOTH capture
 * arms so the eraser tap rule, cancel discard, tap-dot minimum, and commit
 * shape are one code path (the RNGH test suite staying green through this
 * helper's adoption is the same-code proof).
 */
export type StrokeGestureEndResolution = {
    kind: 'discard';
} | {
    kind: 'eraseTap';
    pageX: number;
    pageY: number;
} | {
    kind: 'commit';
    stroke: InkStroke;
};
export interface StrokeGestureEndInput {
    /** Whether the activating pointer passed the palm policy at gesture start. */
    pointerAccepted: boolean;
    /** Gesture canceled (Android ACTION_CANCEL / RNGH success=false): discard. */
    canceled: boolean;
    /** Movement between first and last sample in view points (dp). */
    gestureMovedDp: number;
    /** Final sample in canonical page coords (the erase-tap hit point). */
    endPageX: number;
    endPageY: number;
    /** Accumulated page-space triplets (RNGH: all samples; GLFBR: decimated). */
    pagePoints: number[];
    /** Tool/color/size a committed stroke carries (screen-owned state). */
    commitShape: ActiveStrokeShape;
    /** Whole-stroke eraser tool active AND the seam wires deletion. */
    eraserActive: boolean;
    hasStrokeDeletion: boolean;
}
export declare function resolveStrokeGestureEnd(input: StrokeGestureEndInput): StrokeGestureEndResolution;
/** Effective live-sample interval for the current e-ink optimization mode. */
export declare function strokeSampleIntervalMs(einkEffective: boolean): number;
/**
 * Page-rect scale for a measured host box: the SAME min() meet fit as
 * fitPageTransform, applied to the host inset by PAGE_MARGIN_PX per side so
 * the drawable inner box keeps at least the margin in the binding dimension.
 * Null before the first host layout or for degenerate hosts (no drawable
 * surface to map onto).
 */
export declare function pageRectScaleForHost(hostWidth: number, hostHeight: number): number | null;
/**
 * RNGH jest-utils seam: fireGestureHandler(getByGestureTestId(...)) drives
 * the Pan gesture in the capture-canvas tests. RNGH registers test ids only
 * in test environments, so this string is inert in production builds.
 */
export declare const PAN_GESTURE_TEST_ID = "ink-canvas-pan-gesture";
/**
 * Deterministic replay: every stroke renders from its outline path in
 * canonical page coordinates; the viewBox plus preserveAspectRatio "meet"
 * scales the page to the rendered box, so replay is identical at any width.
 */
export declare function InkView({ pageData, theme, testID, accessibilityLabel }: InkViewProps): import("react/jsx-runtime").JSX.Element;
/**
 * Capture-canvas seam. Arm selection: `captureArm` forces an arm ('rngh'
 * pins the gesture-handler arm; 'glfbr' requests the wet-ink arm); 'auto'
 * (default) mounts the GLFBR wet-ink arm on Android API 29+ when the native
 * view is available and degrades per-mount to the RNGH + SVG arm on renderer
 * init failure (or when the native view is unavailable); iOS keeps the RNGH
 * arm. The palm-policy/pen-seen session is hoisted here so a degrade flip
 * mid-session preserves it. Arms are mounted as distinct components so the
 * flip cleanly unmounts one arm's hook state and mounts the other's (calling
 * them as functions would share this component's hook slots and crash on the
 * switch).
 */
export declare function InkCanvas(props: InkCanvasProps): React.JSX.Element;
/**
 * Theme the capture host's InkView renders with: the requested capture
 * background overrides the themed page background so the rendered page (an
 * opaque SVG page rect) carries it — the captureRef backgroundColor alone
 * sits invisibly BEHIND that rect. Exported-for-tests: the host re-renders
 * through a module-level notify -> setState chain that jest's act batching
 * only flushes at scope exit, so the mid-capture paint is not observable in
 * react-test-renderer; the derivation is pinned here instead.
 */
export declare function captureHostTheme(theme: InkVisionCaptureHostProps['theme'], requestedBackground: string | null | undefined): InkVisionCaptureHostProps['theme'];
export declare function InkVisionCaptureHost({ theme }: InkVisionCaptureHostProps): React.JSX.Element;
export declare const renderInkPageToPng: RenderInkPageToPng;
