"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderInkPageToPng = exports.PAN_GESTURE_TEST_ID = exports.PAGE_MARGIN_PX = void 0;
exports.nativePointerTypeToPolicy = nativePointerTypeToPolicy;
exports.motionEventToolTypeToPolicy = motionEventToolTypeToPolicy;
exports.resolveStrokeGestureEnd = resolveStrokeGestureEnd;
exports.strokeSampleIntervalMs = strokeSampleIntervalMs;
exports.pageRectScaleForHost = pageRectScaleForHost;
exports.InkView = InkView;
exports.InkCanvas = InkCanvas;
exports.captureHostTheme = captureHostTheme;
exports.InkVisionCaptureHost = InkVisionCaptureHost;
const jsx_runtime_1 = require("react/jsx-runtime");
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
const react_1 = __importStar(require("react"));
const react_native_1 = require("react-native");
const react_native_svg_1 = __importStar(require("react-native-svg"));
const react_native_gesture_handler_1 = require("react-native-gesture-handler");
const model_1 = require("../core/model");
const strokeGeometry_1 = require("../core/strokeGeometry");
const contracts_1 = require("../core/contracts");
const palmRejection_1 = require("../core/palmRejection");
const seam_1 = require("../core/seam");
const react_native_view_shot_1 = require("react-native-view-shot");
/** Visual paper-sheet border width (dp) delineating the A4 drawable area. */
const PAPER_BORDER_WIDTH = 1;
/**
 * Minimum margin between the capture host view and the drawable page-rect
 * box (view points): the page-rect fit insets the host by this per side, so
 * the binding dimension keeps exactly this gap and the former letterbox
 * dimension keeps more (inert host margin). Exported for the capture
 * -geometry tests (tests import shared constants).
 */
exports.PAGE_MARGIN_PX = 16;
/**
 * NATIVE pointerType values emitted by react-native-gesture-handler events.
 * Deliberately NOT the package TS enum: native emits OTHER=3 and never KEY,
 * while the TS enum inserts KEY=3, so enum members would misread native
 * OTHER.
 */
const NATIVE_POINTER_TOUCH = 0;
const NATIVE_POINTER_STYLUS = 1;
const NATIVE_POINTER_MOUSE = 2;
const NATIVE_POINTER_OTHER = 3;
// Defensive arm only: native never emits 4; it covers the package TS enum's
// OTHER=4 (whose 3 is KEY) should a TS-enum-sourced value ever arrive.
const POINTER_TYPE_TS_ENUM_OTHER = 4;
/**
 * NATIVE numeric pointerType to palm-policy string. Native members 0-3 are
 * enumerated: stylus is 'pen', mouse is 'mouse'; touch, OTHER, and any
 * unrecognized value ride the 'touch' arm: drawn while no pen has been seen,
 * rejected after (reuse an existing policy string, never a new one). RNGH
 * arm ONLY: the GLFBR arm consumes Android MotionEvent toolType constants
 * instead (see motionEventToolTypeToPolicy) - the two numeric spaces are not
 * interchangeable.
 */
function nativePointerTypeToPolicy(pointerType) {
    switch (pointerType) {
        case NATIVE_POINTER_STYLUS:
            return palmRejection_1.PEN_POINTER_TYPE;
        case NATIVE_POINTER_MOUSE:
            return palmRejection_1.MOUSE_POINTER_TYPE;
        case NATIVE_POINTER_TOUCH:
        case NATIVE_POINTER_OTHER:
        case POINTER_TYPE_TS_ENUM_OTHER:
        default:
            return palmRejection_1.TOUCH_POINTER_TYPE;
    }
}
/**
 * MotionEvent toolType to palm-policy string (GLFBR arm). Stylus is 'pen',
 * mouse is 'mouse'; finger, the stylus-eraser TIP, unknown, and any
 * unrecognized value ride the 'touch' arm (policy decision: the Android
 * eraser tip is not a v1 tool, so it draws only under the finger rules).
 * All five constants enumerated and unit-pinned.
 */
function motionEventToolTypeToPolicy(toolType) {
    switch (toolType) {
        case model_1.MOTION_EVENT_TOOL_STYLUS:
            return palmRejection_1.PEN_POINTER_TYPE;
        case model_1.MOTION_EVENT_TOOL_MOUSE:
            return palmRejection_1.MOUSE_POINTER_TYPE;
        case model_1.MOTION_EVENT_TOOL_FINGER:
        case model_1.MOTION_EVENT_TOOL_ERASER:
        case model_1.MOTION_EVENT_TOOL_UNKNOWN:
        default:
            return palmRejection_1.TOUCH_POINTER_TYPE;
    }
}
function resolveStrokeGestureEnd(input) {
    if (!input.pointerAccepted || input.canceled)
        return { kind: 'discard' };
    // Whole-stroke eraser tool: a tap (at most TAP_MAX_MOVEMENT_PX of
    // movement) erases the whole stroke under the page point and never draws
    // a dot; the screen resolves the nearest stroke and no-ops on a miss.
    if (input.eraserActive && input.hasStrokeDeletion && input.gestureMovedDp <= model_1.TAP_MAX_MOVEMENT_PX) {
        return { kind: 'eraseTap', pageX: input.endPageX, pageY: input.endPageY };
    }
    // Tap-dot minimum: at least one full triplet (x, y, pressure).
    if (input.pagePoints.length < model_1.INK_POINT_STRIDE)
        return { kind: 'discard' };
    return {
        kind: 'commit',
        stroke: {
            id: (0, model_1.generateStrokeId)(),
            tool: input.commitShape.tool,
            color: input.commitShape.color,
            size: input.commitShape.size,
            points: input.pagePoints,
        },
    };
}
/**
 * Lowercase fragment identifying Onyx/BOOX e-ink devices. Android-only:
 * Platform.constants.Manufacturer exists on the Android platform arm, so the
 * iOS arm returns false without touching constants (lowercase-contains
 * covers BOOX + white-labels; per-model narrowing matters only for
 * refresh-mode SDKs, which are banned).
 */
const ONYX_MANUFACTURER = 'onyx';
function isOnyxEinkDevice() {
    if (react_native_1.Platform.OS !== 'android')
        return false;
    const manufacturer = react_native_1.Platform.constants.Manufacturer ?? '';
    return manufacturer.toLowerCase().includes(ONYX_MANUFACTURER);
}
/**
 * Minimum interval between live-path state updates, in ms (~30fps, well
 * above the per-stroke commit rate modern devices need). On Onyx/BOOX e-ink
 * panels the full refresh is far slower, so the interval is coarsened; the
 * einkMode prop (auto/on/off) governs. RNGH arm only: the GLFBR arm has no
 * per-sample JS hop to throttle.
 */
const STROKE_SAMPLE_MIN_INTERVAL_MS = 33;
/** E-ink panels refresh far slower than LCD; live sampling coarsens by this. */
const EINK_THROTTLE_MULTIPLIER = 2;
/** Effective live-sample interval for the current e-ink optimization mode. */
function strokeSampleIntervalMs(einkEffective) {
    return einkEffective
        ? STROKE_SAMPLE_MIN_INTERVAL_MS * EINK_THROTTLE_MULTIPLIER
        : STROKE_SAMPLE_MIN_INTERVAL_MS;
}
/**
 * Minimum canonical-page movement for the GLFBR arm's ingest decimation:
 * native historical batches arrive at the full digitizer rate (3-10x the
 * RNGH sample density), so sub-this-distance samples are dropped at px->page
 * conversion to keep stored strokes in the RNGH-arm size family (decimation
 * is native-ingest ONLY; the RNGH arm keeps every point exactly as before).
 */
const STROKE_SAMPLE_MIN_DISTANCE_PX = 2;
/**
 * Letterbox fit transform (web entry math family): the page scales to the
 * largest A4-ratio rectangle inside the measured box, centered. The measured
 * box IS the fitted page rect, so the offsets collapse to ~0 and this is the
 * plain 1:1 mapping of the drawable box; the general form stays because the
 * transform must be MEASURED on the box the Svg renders into (offset
 * invariant), not assumed. Returns null before the first layout pass (no
 * surface to map onto).
 */
function fitPageTransform(boxWidth, boxHeight) {
    if (!Number.isFinite(boxWidth) || !Number.isFinite(boxHeight) || boxWidth <= 0 || boxHeight <= 0) {
        return null;
    }
    const scale = Math.min(boxWidth / model_1.INK_PAGE_WIDTH, boxHeight / model_1.INK_PAGE_HEIGHT);
    return {
        scale,
        offsetX: (boxWidth - model_1.INK_PAGE_WIDTH * scale) / 2,
        offsetY: (boxHeight - model_1.INK_PAGE_HEIGHT * scale) / 2,
    };
}
/**
 * Measured inset-box fit transform hook (both capture arms share ONE
 * measurement path - a historical offset bug was exactly a measured-box/
 * overlay mismatch; single-sourcing the closure kills the clone).
 */
function useMeasuredFitTransform() {
    const [boxSize, setBoxSize] = (0, react_1.useState)(null);
    const transform = (0, react_1.useMemo)(() => (boxSize ? fitPageTransform(boxSize.width, boxSize.height) : null), [boxSize]);
    const transformRef = (0, react_1.useRef)(transform);
    transformRef.current = transform;
    const handleLayout = (0, react_1.useCallback)((event) => {
        setBoxSize({
            width: event.nativeEvent.layout.width,
            height: event.nativeEvent.layout.height,
        });
    }, []);
    // Nulls the measured box (and with it the transform) until the view
    // re-reports its layout: used when the host resizes so no stroke can
    // commit against a stale scale. The ref is cleared SYNCHRONOUSLY:
    // setState alone leaves the stale transform readable until React flushes
    // the re-render.
    const resetMeasuredBox = (0, react_1.useCallback)(() => {
        transformRef.current = null;
        setBoxSize(null);
    }, []);
    return { transformRef, handleLayout, resetMeasuredBox };
}
/**
 * Page-rect scale for a measured host box: the SAME min() meet fit as
 * fitPageTransform, applied to the host inset by PAGE_MARGIN_PX per side so
 * the drawable inner box keeps at least the margin in the binding dimension.
 * Null before the first host layout or for degenerate hosts (no drawable
 * surface to map onto).
 */
function pageRectScaleForHost(hostWidth, hostHeight) {
    const insetWidth = hostWidth - 2 * exports.PAGE_MARGIN_PX;
    const insetHeight = hostHeight - 2 * exports.PAGE_MARGIN_PX;
    if (insetWidth <= 0 || insetHeight <= 0)
        return null;
    return Math.min(insetWidth / model_1.INK_PAGE_WIDTH, insetHeight / model_1.INK_PAGE_HEIGHT);
}
/**
 * Page-rect capture layout hook: the host (flex:1) is measured, and the
 * drawable inner box is sized to EXACTLY the fitted page rect (same min()
 * meet fit, centered by the host) instead of spanning the letterboxed inset.
 * The fit transform stays measured on the drawable box itself (transform
 * space == render box space == gesture coordinate space), where
 * fitPageTransform's letterbox offsets collapse to ~0 because the box IS the
 * page rect and the commit-time clamp becomes an inert backstop (web parity:
 * web live ink already renders only inside the page). Returns a null style
 * before the first host layout (no drawable surface; transform stays null
 * and nothing commits).
 */
function usePageRectCaptureLayout() {
    const [hostSize, setHostSize] = (0, react_1.useState)(null);
    const lastHostSizeRef = (0, react_1.useRef)(null);
    const { transformRef, handleLayout: handlePageRectLayout, resetMeasuredBox } = useMeasuredFitTransform();
    const handleHostLayout = (0, react_1.useCallback)((event) => {
        const { width, height } = event.nativeEvent.layout;
        const lastHostSize = lastHostSizeRef.current;
        const hostResized = lastHostSize === null || lastHostSize.width !== width || lastHostSize.height !== height;
        if (!hostResized) {
            // Position-only host move (same box): the drawable inner box keeps
            // its frame inside the host, its onLayout never re-fires, and the
            // measured transform must survive (resetting it here would silently
            // kill the capture surface until an actual resize).
            return;
        }
        lastHostSizeRef.current = { width, height };
        // Host resized: the previously measured page-rect box (and its
        // transform) is stale until the inner view re-reports. Drop the
        // transform FIRST so no in-flight stroke can commit against the old
        // scale, and a shrink-to-degenerate host cannot commit at all.
        resetMeasuredBox();
        setHostSize({ width, height });
    }, [resetMeasuredBox]);
    const hostScale = hostSize === null ? null : pageRectScaleForHost(hostSize.width, hostSize.height);
    const pageRectStyle = hostScale === null
        ? null
        : { width: model_1.INK_PAGE_WIDTH * hostScale, height: model_1.INK_PAGE_HEIGHT * hostScale };
    return { transformRef, pageRectStyle, handleHostLayout, handlePageRectLayout };
}
/** View point (gesture x/y) to canonical page point, clamped to [0, page]. */
function toPagePoint(viewX, viewY, transform) {
    // Clamp to the canonical page: pointers in the letterbox margin must not
    // quantize outside [0, page] (out-of-bounds coords make decodeInkPage
    // reject the save; same as the web entry).
    const clamp = (value, max) => Math.min(max, Math.max(0, Math.round(value)));
    return {
        x: clamp((viewX - transform.offsetX) / transform.scale, model_1.INK_PAGE_WIDTH),
        y: clamp((viewY - transform.offsetY) / transform.scale, model_1.INK_PAGE_HEIGHT),
    };
}
/**
 * One committed stroke as an SVG element through the shared render plan:
 * pen fills its outline; the area eraser strokes a constant-width square
 * -capped path (or a filled square stamp for a tap).
 */
function renderStrokePath(stroke) {
    const render = (0, strokeGeometry_1.strokeToRender)(stroke);
    if (render === null)
        return null;
    if (render.kind === 'fillPath') {
        return (0, jsx_runtime_1.jsx)(react_native_svg_1.Path, { d: render.d, fill: stroke.color }, stroke.id);
    }
    return ((0, jsx_runtime_1.jsx)(react_native_svg_1.Path, { d: render.d, fill: "none", stroke: stroke.color, strokeWidth: stroke.size, strokeLinecap: "square", strokeLinejoin: "miter" }, stroke.id));
}
/** Strokes are immutable; only a changed stroke needs its outline rebuilt. */
const CommittedStrokePath = react_1.default.memo(function CommittedStrokePath({ stroke }) {
    return renderStrokePath(stroke);
});
/** Fast live polyline `d` from stored triplets (pressure width joins at commit). */
function polylineToD(points) {
    const pointCount = points.length / 3;
    if (pointCount === 0)
        return '';
    if (pointCount === 1) {
        // A lone point renders nothing as a stroked path; a hairline segment
        // gives the round cap a visible dot while drawing (the committed outline
        // replaces it at commit).
        return `M ${points[0]} ${points[1]} l 0.1 0`;
    }
    const parts = [`M ${points[0]} ${points[1]}`];
    for (let pointIndex = 1; pointIndex < pointCount; pointIndex += 1) {
        parts.push(`L ${points[pointIndex * 3]} ${points[pointIndex * 3 + 1]}`);
    }
    return parts.join(' ');
}
/**
 * RNGH jest-utils seam: fireGestureHandler(getByGestureTestId(...)) drives
 * the Pan gesture in the capture-canvas tests. RNGH registers test ids only
 * in test environments, so this string is inert in production builds.
 */
exports.PAN_GESTURE_TEST_ID = 'ink-canvas-pan-gesture';
/**
 * Deterministic replay: every stroke renders from its outline path in
 * canonical page coordinates; the viewBox plus preserveAspectRatio "meet"
 * scales the page to the rendered box, so replay is identical at any width.
 */
function InkView({ pageData, theme, testID, accessibilityLabel }) {
    const themeKey = JSON.stringify(theme ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on the serialized theme config
    const resolvedTheme = (0, react_1.useMemo)(() => (0, seam_1.resolveInkTheme)(theme), [themeKey]);
    // canonical A4 aspect ratio instead of requiring a sized parent box.
    const responsiveStyle = { width: '100%', aspectRatio: model_1.INK_PAGE_WIDTH / model_1.INK_PAGE_HEIGHT };
    return ((0, jsx_runtime_1.jsx)(react_native_1.View, { style: [
            responsiveStyle,
            {
                backgroundColor: resolvedTheme.pageBackground,
                borderRadius: resolvedTheme.pageBorderRadius,
                overflow: 'hidden',
            },
        ], testID: testID, accessible: true, accessibilityRole: "image", accessibilityLabel: accessibilityLabel, children: (0, jsx_runtime_1.jsxs)(react_native_svg_1.default, { viewBox: `0 0 ${model_1.INK_PAGE_WIDTH} ${model_1.INK_PAGE_HEIGHT}`, preserveAspectRatio: "xMidYMid meet", width: '100%', height: '100%', children: [(0, jsx_runtime_1.jsx)(react_native_svg_1.Rect, { x: 0, y: 0, width: model_1.INK_PAGE_WIDTH, height: model_1.INK_PAGE_HEIGHT, fill: resolvedTheme.pageBackground }), (pageData?.strokes ?? []).map((stroke) => renderStrokePath(stroke))] }) }));
}
function useInkCaptureSession(props, resolvedTheme) {
    const propsRef = (0, react_1.useRef)(props);
    (0, react_1.useEffect)(() => {
        propsRef.current = props;
    });
    // The palm policy is created once per mounted session and reads the
    // finger-drawing toggle live from this synced options object (pen-seen is
    // session state; a remount re-arms an empty session).
    const palmOptionsRef = (0, react_1.useRef)({ fingerDrawingEnabled: props.fingerDrawingEnabled === true });
    (0, react_1.useEffect)(() => {
        palmOptionsRef.current.fingerDrawingEnabled = props.fingerDrawingEnabled === true;
    }, [props.fingerDrawingEnabled]);
    const palmPolicyRef = (0, react_1.useRef)(null);
    const getPalmPolicy = (0, react_1.useCallback)(() => {
        if (!palmPolicyRef.current) {
            palmPolicyRef.current = (0, palmRejection_1.createPalmRejectionPolicy)(palmOptionsRef.current);
        }
        return palmPolicyRef.current;
    }, []);
    // Once-per-session pen-seen notification: the screen reveals the
    // finger-drawing toggle only after a real pen pointer. The GLFBR arm
    // fires this from the stroke-end toolType (one-stroke-later reveal than
    // the RNGH arm's onStart timing - accepted) and also for canceled pen
    // strokes (the pen WAS seen).
    const penSeenRef = (0, react_1.useRef)(false);
    const firePenSeenOnce = (0, react_1.useCallback)(() => {
        if (penSeenRef.current)
            return;
        penSeenRef.current = true;
        propsRef.current.onPenSeen?.();
    }, []);
    const themeRef = (0, react_1.useRef)(resolvedTheme);
    themeRef.current = resolvedTheme;
    return { propsRef, themeRef, getPalmPolicy, firePenSeenOnce };
}
/** Arm testID suffixes: Maestro-style UI lanes assert the active capture arm. */
const ARM_TESTID_GLFBR_SUFFIX = '-glfbr';
const ARM_TESTID_RNGH_SUFFIX = '-rngh';
/**
 * RNGH + SVG capture arm (iOS always; Android below API 29 / after a GLFBR
 * init failure). Behavior: the end-of-gesture decision runs through the
 * shared resolveStrokeGestureEnd and the palm policy/pen-seen state lives in
 * the hoisted session. A REAL mounted component (never called as a
 * function): arm switches must unmount/remount hook state cleanly, not
 * share the parent's hook slots.
 */
function RngSvgInkCanvas(props) {
    const { pageData, testID, accessibilityLabel, theme } = props;
    const committedStrokes = pageData?.strokes;
    const { propsRef, themeRef, getPalmPolicy, firePenSeenOnce } = props.session;
    const themeKey = JSON.stringify(theme ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on the serialized theme config
    const resolvedTheme = (0, react_1.useMemo)(() => (0, seam_1.resolveInkTheme)(theme), [themeKey]);
    // Capture box size (first layout of the host, then the page-rect drawable
    // box); the fit transform derives from the drawable box. Measured on the
    // drawable box, NOT the host: RNGH reports event.x/y relative to the
    // deepest touched view, so the transform's box must be the box the pen
    // coords are relative to (and the box the Svg renders into).
    const { transformRef, pageRectStyle, handleHostLayout, handlePageRectLayout } = usePageRectCaptureLayout();
    // E-ink optimization: 'auto' detects the device, 'on'/'off' force it.
    const einkEffective = props.einkMode === 'on' || (props.einkMode !== 'off' && isOnyxEinkDevice());
    // Active stroke session (ref) + the throttled live snapshot (state) that
    // drives the live polyline Path re-render.
    const gestureRef = (0, react_1.useRef)(null);
    const [liveStroke, setLiveStroke] = (0, react_1.useState)(null);
    const pan = (0, react_1.useMemo)(() => {
        const sampleIntervalMs = strokeSampleIntervalMs(einkEffective);
        return react_native_gesture_handler_1.Gesture.Pan()
            .minDistance(0)
            .withTestId(exports.PAN_GESTURE_TEST_ID)
            .onStart((event) => {
            const transformCurrent = transformRef.current;
            if (!transformCurrent)
                return;
            // Disabled canvas: replay only, no capture.
            if (propsRef.current.disabled === true) {
                gestureRef.current = {
                    points: [],
                    rejected: true,
                    pointerPolicy: palmRejection_1.TOUCH_POINTER_TYPE,
                    startViewX: event.x,
                    startViewY: event.y,
                    lastSampleTimeMs: Date.now(),
                    lastSampleX: 0,
                    lastSampleY: 0,
                };
                return;
            }
            // Multi-pointer policy: only the FIRST activating pointer drives the
            // gesture (Pan keeps a single session; a second contact never steals
            // it), and if that pointer fails shouldDraw the whole gesture is
            // ignored - no pen stroke mixing.
            const pointerPolicy = nativePointerTypeToPolicy(event.pointerType);
            if (!getPalmPolicy().shouldDraw(pointerPolicy)) {
                gestureRef.current = {
                    points: [],
                    rejected: true,
                    pointerPolicy,
                    startViewX: event.x,
                    startViewY: event.y,
                    lastSampleTimeMs: Date.now(),
                    lastSampleX: 0,
                    lastSampleY: 0,
                };
                return;
            }
            if (pointerPolicy === palmRejection_1.PEN_POINTER_TYPE)
                firePenSeenOnce();
            const page = toPagePoint(event.x, event.y, transformCurrent);
            gestureRef.current = {
                points: [page.x, page.y, (0, model_1.quantizePointerPressure)(event.stylusData?.pressure)],
                rejected: false,
                pointerPolicy,
                startViewX: event.x,
                startViewY: event.y,
                lastSampleTimeMs: Date.now(),
                lastSampleX: page.x,
                lastSampleY: page.y,
            };
            setLiveStroke({
                id: '',
                ...(0, seam_1.strokeShapeFor)(propsRef.current, themeRef.current.pageBackground),
                points: gestureRef.current.points,
            });
        })
            .onUpdate((event) => {
            const gesture = gestureRef.current;
            const transformCurrent = transformRef.current;
            if (!gesture || gesture.rejected || !transformCurrent)
                return;
            // Mid-gesture contacts of another pointer type (potential palm) are
            // ignored at the policy level only. RNGH Pan follows the LAST placed
            // pointer when several are down, so a palm that defeats system palm
            // rejection can still drag the coordinates past this check; the OS
            // palm rejection remains the outer layer.
            if (nativePointerTypeToPolicy(event.pointerType) !== gesture.pointerPolicy)
                return;
            const page = toPagePoint(event.x, event.y, transformCurrent);
            const lastIndex = gesture.points.length - 3;
            if (gesture.points[lastIndex] === page.x && gesture.points[lastIndex + 1] === page.y)
                return;
            gesture.points.push(page.x, page.y, (0, model_1.quantizePointerPressure)(event.stylusData?.pressure));
            // State-driven throttle: re-render the live polyline only past the
            // sampling interval AND a minimum movement since the last rendered
            // sample (micro-jitter skip); every point still lands in the ref for
            // the committed outline.
            const elapsedMs = Date.now() - gesture.lastSampleTimeMs;
            const movedSinceSample = Math.hypot(page.x - gesture.lastSampleX, page.y - gesture.lastSampleY);
            if (elapsedMs < sampleIntervalMs || movedSinceSample < STROKE_SAMPLE_MIN_DISTANCE_PX) {
                return;
            }
            gesture.lastSampleTimeMs = Date.now();
            gesture.lastSampleX = page.x;
            gesture.lastSampleY = page.y;
            setLiveStroke({
                id: '',
                ...(0, seam_1.strokeShapeFor)(propsRef.current, themeRef.current.pageBackground),
                points: gesture.points.slice(),
            });
        })
            .onEnd((event, success) => {
            const gesture = gestureRef.current;
            const transformCurrent = transformRef.current;
            gestureRef.current = null;
            setLiveStroke(null);
            if (!gesture || !transformCurrent)
                return;
            const { onDeleteStrokeAt, onStrokeCommit, tool } = propsRef.current;
            const endPage = toPagePoint(event.x, event.y, transformCurrent);
            const commitShape = (0, seam_1.strokeShapeFor)(propsRef.current, themeRef.current.pageBackground);
            const resolution = resolveStrokeGestureEnd({
                pointerAccepted: !gesture.rejected,
                canceled: success !== true,
                gestureMovedDp: Math.hypot(event.x - gesture.startViewX, event.y - gesture.startViewY),
                endPageX: endPage.x,
                endPageY: endPage.y,
                pagePoints: gesture.points,
                commitShape,
                eraserActive: tool === 'eraser',
                hasStrokeDeletion: onDeleteStrokeAt !== undefined,
            });
            if (resolution.kind === 'eraseTap') {
                onDeleteStrokeAt?.(resolution.pageX, resolution.pageY);
                return;
            }
            if (resolution.kind === 'commit')
                onStrokeCommit(resolution.stroke);
        })
            .onFinalize((_event, success) => {
            // Cancellation path (Android ACTION_CANCEL, system palm rejection,
            // incoming call): discard WITHOUT commit. onEnd already consumed a
            // normal end; this only cleans a gesture that never reached it.
            if (!success && gestureRef.current !== null) {
                gestureRef.current = null;
                setLiveStroke(null);
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [einkEffective]);
    const committedPaths = (0, react_1.useMemo)(() => (committedStrokes ?? []).map((stroke) => (0, jsx_runtime_1.jsx)(CommittedStrokePath, { stroke: stroke }, stroke.id)), [committedStrokes]);
    const livePathD = liveStroke ? polylineToD(liveStroke.points) : '';
    const liveIsSquareBrush = liveStroke?.tool === model_1.AREA_ERASER_TOOL;
    return ((0, jsx_runtime_1.jsx)(react_native_1.View, { style: hostStyle(resolvedTheme), onLayout: handleHostLayout, testID: testID, 
        // A11y: the drawing surface always renders an image role so screen
        // readers announce it.
        accessible: true, accessibilityRole: "image", accessibilityLabel: accessibilityLabel, children: (0, jsx_runtime_1.jsx)(react_native_1.View, { style: pageRectStyle !== null ? paperFrameStyle(resolvedTheme, einkEffective) : undefined, children: (0, jsx_runtime_1.jsx)(react_native_gesture_handler_1.GestureDetector, { gesture: pan, children: (0, jsx_runtime_1.jsx)(react_native_1.View, { style: pageRectStyle, onLayout: handlePageRectLayout, testID: testID !== undefined ? `${testID}${ARM_TESTID_RNGH_SUFFIX}` : undefined, children: (0, jsx_runtime_1.jsxs)(react_native_svg_1.default, { viewBox: `0 0 ${model_1.INK_PAGE_WIDTH} ${model_1.INK_PAGE_HEIGHT}`, preserveAspectRatio: "xMidYMid meet", width: '100%', height: '100%', children: [committedPaths, liveStroke !== null && livePathD !== '' && ((0, jsx_runtime_1.jsx)(react_native_svg_1.Path, { d: livePathD, fill: "none", stroke: liveStroke.color, strokeWidth: liveStroke.size, strokeLinecap: liveIsSquareBrush ? 'square' : 'round', strokeLinejoin: liveIsSquareBrush ? 'miter' : 'round' }))] }) }) }) }) }));
}
/**
 * GLFrontBufferedRenderer floor (androidx @RequiresApi Q). Synchronous JS
 * gate: below this the native view never mounts, so a pre-29 device loses no
 * stroke to the mount-to-failure-event window; onInitResult(ok=false) covers
 * runtime EGL failures only.
 */
const GLFBR_MIN_API = 29;
/**
 * Lazily resolved native component: module-level requireNativeComponent
 * would throw at import time on platforms without the view (tsc and jest
 * compile this file for iOS too, so the lazy guard keeps any non-Android
 * evaluation from crashing at bundle eval).
 */
let cachedGlfbrComponent;
function getGlfbrComponent() {
    // Android-only resolution: iOS never pays the caught invariant violation,
    // and the parent consults this only on android.
    if (react_native_1.Platform.OS !== 'android')
        return null;
    if (cachedGlfbrComponent === undefined) {
        try {
            cachedGlfbrComponent = (0, react_native_1.requireNativeComponent)('InkGlfbrView');
        }
        catch {
            cachedGlfbrComponent = null;
        }
    }
    return cachedGlfbrComponent;
}
/**
 * Raw native px triplets to canonical page points (commit contract): one
 * PixelRatio division at the boundary (MotionEvent coords are physical px;
 * the fit transform runs in dp), then the SAME letterbox transform +
 * clamping + pressure quantization as the RNGH arm. Native historical
 * batches are decimated by minimum page distance (always keeping the final
 * sample so tap positions stay exact); the RNGH arm keeps every point, so
 * this stays GLFBR-only.
 */
function rawPxStrokeToPagePoints(rawPoints, transform, pixelRatio) {
    const pagePoints = [];
    let lastKeptPage = null;
    let lastViewDp = { x: 0, y: 0 };
    for (let offset = 0; offset + model_1.INK_POINT_STRIDE - 1 < rawPoints.length; offset += model_1.INK_POINT_STRIDE) {
        const viewX = rawPoints[offset] / pixelRatio;
        const viewY = rawPoints[offset + 1] / pixelRatio;
        lastViewDp = { x: viewX, y: viewY };
        const page = toPagePoint(viewX, viewY, transform);
        const isFinalSample = offset + model_1.INK_POINT_STRIDE >= rawPoints.length;
        const movedEnough = lastKeptPage === null
            || Math.hypot(page.x - lastKeptPage.x, page.y - lastKeptPage.y) >= STROKE_SAMPLE_MIN_DISTANCE_PX;
        if (!isFinalSample && !movedEnough)
            continue;
        pagePoints.push(page.x, page.y, (0, model_1.quantizePointerPressure)(rawPoints[offset + 2]));
        lastKeptPage = page;
    }
    return { pagePoints, lastViewDp };
}
/**
 * GLFBR capture arm (Android API 29+ until init fails): the native wet layer
 * owns live rendering and capture; this side converts the stroke-end event
 * through the shared session decision and drives retention clearing. The
 * SurfaceView overlay is a CHILD of the page-rect View the transform is
 * measured on (same invariant as the RNGH arm: overlay box == measured box
 * == Svg box == the fitted page rect).
 */
function GlfbrInkCanvas(props) {
    const { pageData, testID, accessibilityLabel, theme } = props;
    const committedStrokes = pageData?.strokes;
    const { propsRef, themeRef, getPalmPolicy, firePenSeenOnce } = props.session;
    const themeKey = JSON.stringify(theme ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on the serialized theme config
    const resolvedTheme = (0, react_1.useMemo)(() => (0, seam_1.resolveInkTheme)(theme), [themeKey]);
    // E-ink optimization (shadow suppression).
    const einkEffective = props.einkMode === 'on' || (props.einkMode !== 'off' && isOnyxEinkDevice());
    const { transformRef, pageRectStyle, handleHostLayout, handlePageRectLayout } = usePageRectCaptureLayout();
    // One-stroke retention clearing: the native layer keeps the just-finished
    // stroke visible until the committed stroke rides pageData back into the
    // SVG beneath. A strokes array change (commit, undo, clear, rejection
    // cleanup below) bumps the clear token; an undo inside the commit-to-clear
    // window is therefore also covered.
    const [clearToken, setClearToken] = (0, react_1.useState)(0);
    (0, react_1.useEffect)(() => {
        setClearToken((token) => token + 1);
    }, [committedStrokes]);
    // Narrowed to the callback actually consumed: keyed on the whole props
    // object this handler was recreated every render.
    const onInitFailure = props.onInitFailure;
    const handleInitResult = (0, react_1.useCallback)((event) => {
        if (!event.nativeEvent.ok)
            onInitFailure();
    }, [onInitFailure]);
    const handleStrokeEnd = (0, react_1.useCallback)((event) => {
        const { points, toolType, canceled } = event.nativeEvent;
        const transformCurrent = transformRef.current;
        // Disabled canvas: replay only; drop the stroke and clear retention.
        if (propsRef.current.disabled === true) {
            setClearToken((token) => token + 1);
            return;
        }
        const pointerPolicy = motionEventToolTypeToPolicy(toolType);
        // Pen-seen fires from the stroke-end toolType, canceled strokes
        // included (the pen WAS seen; one-stroke-later reveal vs RNGH,
        // accepted).
        if (pointerPolicy === palmRejection_1.PEN_POINTER_TYPE)
            firePenSeenOnce();
        const pointerAccepted = getPalmPolicy().shouldDraw(pointerPolicy);
        if (!transformCurrent || points.length < model_1.INK_POINT_STRIDE) {
            // No measurable surface or a gesture with no samples: nothing can
            // commit - clear the retention the native layer holds from UP.
            setClearToken((token) => token + 1);
            return;
        }
        const pixelRatio = react_native_1.PixelRatio.get();
        const { pagePoints, lastViewDp } = rawPxStrokeToPagePoints(points, transformCurrent, pixelRatio);
        const firstViewDp = { x: points[0] / pixelRatio, y: points[1] / pixelRatio };
        const gestureMovedDp = Math.hypot(lastViewDp.x - firstViewDp.x, lastViewDp.y - firstViewDp.y);
        const endPage = toPagePoint(lastViewDp.x, lastViewDp.y, transformCurrent);
        const { onDeleteStrokeAt, onStrokeCommit, tool } = propsRef.current;
        const commitShape = (0, seam_1.strokeShapeFor)(propsRef.current, themeRef.current.pageBackground);
        const resolution = resolveStrokeGestureEnd({
            pointerAccepted,
            canceled,
            gestureMovedDp,
            endPageX: endPage.x,
            endPageY: endPage.y,
            pagePoints,
            commitShape,
            eraserActive: tool === 'eraser',
            hasStrokeDeletion: onDeleteStrokeAt !== undefined,
        });
        if (resolution.kind === 'eraseTap') {
            // The native layer live-rendered (and retained) the tap segments;
            // an erase tap must not ghost a dot - clear.
            setClearToken((token) => token + 1);
            onDeleteStrokeAt?.(resolution.pageX, resolution.pageY);
            return;
        }
        if (resolution.kind === 'discard') {
            setClearToken((token) => token + 1);
            return;
        }
        // commit: retention holds the stroke until the pageData effect above
        // sees the committed stroke ride back in.
        onStrokeCommit(resolution.stroke);
    }, [firePenSeenOnce, getPalmPolicy, propsRef, themeRef, transformRef]);
    // Live-stroke width basis: the native layer draws dp while committed SVG
    // strokes render page units x fit scale, so the prop must carry size *
    // scale or every stroke visibly re-widths at commit. The active tool
    // decides size/color (the area eraser's wide square brush rides the native
    // quad path - glLineWidth clamps far below eraser widths).
    const liveShape = (0, seam_1.strokeShapeFor)(props, resolvedTheme.pageBackground);
    const strokeWidthDp = transformRef.current !== null ? liveShape.size * transformRef.current.scale : liveShape.size;
    const committedPaths = (0, react_1.useMemo)(() => (committedStrokes ?? []).map((stroke) => (0, jsx_runtime_1.jsx)(CommittedStrokePath, { stroke: stroke }, stroke.id)), [committedStrokes]);
    const GlfbrView = getGlfbrComponent();
    if (GlfbrView === null) {
        // The parent gates on component availability, so this is defensive only
        // (never reached in practice); no setState during render.
        return null;
    }
    return ((0, jsx_runtime_1.jsx)(react_native_1.View, { style: hostStyle(resolvedTheme), onLayout: handleHostLayout, testID: testID, accessible: true, accessibilityRole: "image", accessibilityLabel: accessibilityLabel, children: (0, jsx_runtime_1.jsx)(react_native_1.View, { style: pageRectStyle !== null ? paperFrameStyle(resolvedTheme, einkEffective) : undefined, children: (0, jsx_runtime_1.jsxs)(react_native_1.View, { style: pageRectStyle, onLayout: handlePageRectLayout, testID: testID !== undefined ? `${testID}${ARM_TESTID_GLFBR_SUFFIX}` : undefined, children: [(0, jsx_runtime_1.jsx)(react_native_svg_1.default, { viewBox: `0 0 ${model_1.INK_PAGE_WIDTH} ${model_1.INK_PAGE_HEIGHT}`, preserveAspectRatio: "xMidYMid meet", width: '100%', height: '100%', children: committedPaths }), (0, jsx_runtime_1.jsx)(react_native_1.View, { style: overlayStyle, pointerEvents: props.disabled === true ? 'none' : 'auto', children: (0, jsx_runtime_1.jsx)(react_native_gesture_handler_1.NativeViewGestureHandler, { children: (0, jsx_runtime_1.jsx)(GlfbrView, { style: surfaceStyle, colorInt: (0, model_1.hexToPackedArgbInt)(liveShape.color), strokeWidthDp: strokeWidthDp, clearToken: clearToken, onStrokeEnd: handleStrokeEnd, onInitResult: handleInitResult }) }) })] }) }) }));
}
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
function InkCanvas(props) {
    const themeKey = JSON.stringify(props.theme ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on the serialized theme config
    const resolvedTheme = (0, react_1.useMemo)(() => (0, seam_1.resolveInkTheme)(props.theme), [themeKey]);
    const session = useInkCaptureSession(props, resolvedTheme);
    const [glfbrFailed, setGlfbrFailed] = (0, react_1.useState)(false);
    const nativeComponentAvailable = getGlfbrComponent() !== null;
    // 'auto' is the default arm choice: undefined behaves exactly like 'auto'.
    const captureArm = props.captureArm ?? 'auto';
    const glfbrEligible = captureArm !== 'rngh'
        && react_native_1.Platform.OS === 'android'
        && Number(react_native_1.Platform.Version) >= GLFBR_MIN_API
        && nativeComponentAvailable
        && !glfbrFailed;
    // Stroke-count reporting, hoisted so BOTH capture arms report identically:
    // fire whenever the page's stroke count changes.
    const reportedStrokeCountRef = (0, react_1.useRef)(null);
    const { pageData, onStrokeCountChange } = props;
    (0, react_1.useEffect)(() => {
        if (!onStrokeCountChange)
            return;
        const strokeCount = pageData?.strokes.length ?? 0;
        if (reportedStrokeCountRef.current !== strokeCount) {
            reportedStrokeCountRef.current = strokeCount;
            onStrokeCountChange(strokeCount);
        }
    }, [pageData, onStrokeCountChange]);
    if (glfbrEligible) {
        return (0, jsx_runtime_1.jsx)(GlfbrInkCanvas, { ...props, session: session, onInitFailure: () => setGlfbrFailed(true) });
    }
    return (0, jsx_runtime_1.jsx)(RngSvgInkCanvas, { ...props, session: session });
}
/** Host style: injected host background, radius, centered page rect. */
function hostStyle(resolvedTheme) {
    return {
        flex: 1,
        alignSelf: 'stretch',
        position: 'relative',
        overflow: 'hidden',
        borderRadius: resolvedTheme.pageBorderRadius,
        // The page-rect drawable box centers in the host; the leftover space is
        // inert margin (>= PAGE_MARGIN_PX per side by the fit math).
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: resolvedTheme.hostBackground,
    };
}
/**
 * Paper-sheet border/shadow around the fitted A4 drawable box. Lives outside
 * the measured pageRect view so borderWidth never insets gesture/SVG/GLFBR
 * bounds; omits the shadow in e-ink mode (slow refresh) and when the theme
 * passes pageShadow: null.
 */
function paperFrameStyle(resolvedTheme, einkEffective) {
    const shadow = einkEffective ? null : resolvedTheme.pageShadow;
    return {
        backgroundColor: resolvedTheme.pageBackground,
        borderWidth: PAPER_BORDER_WIDTH,
        borderColor: resolvedTheme.pageBorder,
        borderRadius: resolvedTheme.pageBorderRadius,
        ...(shadow ? {
            shadowColor: shadow.shadowColor,
            shadowOffset: shadow.shadowOffset,
            shadowOpacity: shadow.shadowOpacity,
            shadowRadius: shadow.shadowRadius,
            elevation: shadow.elevation ?? 0,
        } : {}),
    };
}
/** Absolute fill for the native wet-layer host inside the inset view. */
const overlayStyle = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
};
/** The native surface fills the overlay host exactly. */
const surfaceStyle = {
    width: '100%',
    height: '100%',
};
/**
 * Native ink-page-to-PNG render. react-native has no imperative offscreen
 * renderer, so the page renders in InkVisionCaptureHost: a hidden off-screen
 * container (position absolute beyond the viewport, collapsable={false} so
 * the native view exists; full opacity because an opacity-0 layer snapshots
 * fully transparent). The client wiring mounts the host once;
 * renderInkPageToPng hands the strokes and the requested page background to
 * it through a module-level pending slot, waits one settle interval for RN
 * to commit and paint the page, then captureRef to raw PNG base64. Pages
 * are request-transient (never persisted). Degradation contract:
 * InkRenderError only; the caller skips the page with a visible notice and
 * never hard-fails.
 */
const CAPTURE_RESULT_BASE64 = 'base64';
/**
 * Interval between handing strokes to the capture host and the native
 * snapshot: RN must commit the pending-page state update and paint one
 * frame before captureRef can rasterize the layer. Paid once per rendered
 * page at render start, so the cost is negligible.
 */
const CAPTURE_SETTLE_MS = 250;
/**
 * Capture attempts per page before capture_failed: one settle + snapshot
 * pass, plus one retry if the capture slot lost the request (an overlapping
 * caller or an unmounted host replaced it during the settle).
 */
const CAPTURE_MAX_ATTEMPTS = 2;
/**
 * Off-screen x for the hidden capture host: two page widths left of the
 * viewport, so the host is fully outside any device screen while its layer
 * still renders (full opacity; see the implementation note above).
 */
const CAPTURE_HOST_OFFSCREEN_LEFT = -2 * model_1.INK_PAGE_WIDTH;
/** The mounted capture host's native view, registered by InkVisionCaptureHost. */
const captureHostView = { current: null };
/**
 * Strokes the host should render, tagged with the requesting capture's
 * token: module-level slot, memory-only, transient. The token lets a
 * capture verify after the settle await that the host still holds ITS page.
 * `background` carries the capture's requested page background: InkView
 * paints an opaque themed page rect, so the captureRef backgroundColor
 * alone would sit invisibly BEHIND it — the rendered page itself must
 * carry the requested background (web parity).
 */
let pendingCaptureStrokes = null;
/** Host notification callback; null while no host is mounted. */
let notifyCaptureHost = null;
/**
 * Theme the capture host's InkView renders with: the requested capture
 * background overrides the themed page background so the rendered page (an
 * opaque SVG page rect) carries it — the captureRef backgroundColor alone
 * sits invisibly BEHIND that rect. Exported-for-tests: the host re-renders
 * through a module-level notify -> setState chain that jest's act batching
 * only flushes at scope exit, so the mid-capture paint is not observable in
 * react-test-renderer; the derivation is pinned here instead.
 */
function captureHostTheme(theme, requestedBackground) {
    if (requestedBackground === null || requestedBackground === undefined)
        return theme;
    return { ...theme, pageBackground: requestedBackground };
}
/**
 * Serialization chain for capture requests: captures share ONE module-level
 * host view and ONE pending slot, so overlapping callers would otherwise
 * snapshot the wrong page's strokes. Every capture awaits the previous one;
 * a failed capture must not poison the chain.
 */
let captureChain = Promise.resolve();
function waitCaptureSettle() {
    return new Promise((resolve) => {
        setTimeout(resolve, CAPTURE_SETTLE_MS);
    });
}
/** captureRef wire format ('png'|'jpg') from the seam mime type. */
function captureFormatFor(format) {
    if (format === 'jpg' || format === 'image/jpeg' || format === 'jpeg')
        return 'jpg';
    return 'png';
}
function InkVisionCaptureHost({ theme }) {
    const themeKey = JSON.stringify(theme ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on the serialized theme config
    const resolvedTheme = (0, react_1.useMemo)(() => (0, seam_1.resolveInkTheme)(theme), [themeKey]);
    const [capturePage, setCapturePage] = (0, react_1.useState)({
        strokes: null,
        background: null,
    });
    (0, react_1.useEffect)(() => {
        // Singleton capture slot: a second host mounting would silently steal
        // the slot (and its in-flight captures) from the first host. Soft
        // contract: notify, don't throw (the render still works — only capture
        // routing is affected).
        (0, contracts_1.softCheck)(notifyCaptureHost === null, 'InkVisionCaptureHost mounted while another host already owns the singleton capture slot; the previous host loses capture routing');
        notifyCaptureHost = () => setCapturePage({
            strokes: pendingCaptureStrokes?.strokes ?? null,
            background: pendingCaptureStrokes?.background ?? null,
        });
        return () => {
            notifyCaptureHost = null;
            captureHostView.current = null;
        };
    }, []);
    const { widthPx, heightPx } = (0, seam_1.inkPageRenderSize)(seam_1.DEFAULT_RENDER_MAX_HEIGHT_PX);
    return ((0, jsx_runtime_1.jsx)(react_native_1.View, { ref: (instance) => {
            captureHostView.current = instance;
        }, collapsable: false, pointerEvents: "none", style: {
            position: 'absolute',
            left: CAPTURE_HOST_OFFSCREEN_LEFT,
            top: 0,
            width: widthPx,
            height: heightPx,
            overflow: 'hidden',
            backgroundColor: resolvedTheme.pageBackground,
        }, children: (0, jsx_runtime_1.jsx)(InkView, { pageData: capturePage.strokes === null ? null : { strokes: capturePage.strokes }, theme: captureHostTheme(theme, capturePage.background) }) }));
}
/** One capture attempt against the serialized host (see renderInkPageToPng). */
async function captureThroughHost(strokes, options) {
    if (strokes.length === 0)
        throw new seam_1.InkRenderError('empty_page');
    const hostView = captureHostView.current;
    if (!hostView || !notifyCaptureHost) {
        throw new seam_1.InkRenderError('capture_failed', 'InkVisionCaptureHost is not mounted');
    }
    const maxHeightPx = options?.maxHeightPx ?? seam_1.DEFAULT_RENDER_MAX_HEIGHT_PX;
    const format = options?.format ?? seam_1.DEFAULT_RENDER_FORMAT;
    const token = (0, model_1.generateStrokeId)();
    try {
        for (let attempt = 0; attempt < CAPTURE_MAX_ATTEMPTS; attempt += 1) {
            pendingCaptureStrokes = { token, strokes, background: options?.background ?? null };
            notifyCaptureHost();
            await waitCaptureSettle();
            // Slot race guard: if the slot no longer holds this request's strokes,
            // the settle window was stolen - retry once.
            const slotHoldsThisRequest = pendingCaptureStrokes !== null && pendingCaptureStrokes.token === token;
            if (!slotHoldsThisRequest)
                continue;
            const { widthPx, heightPx } = (0, seam_1.inkPageRenderSize)(maxHeightPx);
            try {
                const base64 = await (0, react_native_view_shot_1.captureRef)(hostView, {
                    format: captureFormatFor(format),
                    result: CAPTURE_RESULT_BASE64,
                    width: widthPx,
                    height: heightPx,
                    ...(options?.background !== undefined ? { backgroundColor: options.background } : {}),
                });
                if (base64.length === 0)
                    throw new seam_1.InkRenderError('capture_failed');
                return { base64 };
            }
            catch (error) {
                if (error instanceof seam_1.InkRenderError)
                    throw error;
                if (attempt === CAPTURE_MAX_ATTEMPTS - 1) {
                    throw new seam_1.InkRenderError('capture_failed', 'captureRef failed');
                }
            }
        }
        throw new seam_1.InkRenderError('capture_failed', 'capture slot lost the page');
    }
    finally {
        // Retention: the sketch data leaves the slot AND the host's rendered
        // strokes state after capture or failure.
        pendingCaptureStrokes = null;
        notifyCaptureHost?.();
    }
}
const renderInkPageToPng = (strokes, options) => {
    const capture = captureChain.then(() => captureThroughHost(strokes, options));
    captureChain = capture.catch(() => undefined);
    return capture;
};
exports.renderInkPageToPng = renderInkPageToPng;
