"use strict";
/**
 * Ink stroke data model and caps.
 *
 * Platform-neutral ink document model: browser-API-free and react-native-free
 * so server runtimes and both jest suites import it. Strokes are a
 * resolution-independent document against a fixed canonical A4-ratio logical
 * page; replay scales the page to any device.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.INK_STROKE_ID_MAX_CHARS = exports.INK_POINT_STRIDE = exports.INK_COORDINATE_BOUNDS_EPSILON = exports.TAP_MAX_MOVEMENT_PX = exports.INK_PRESSURE_MAX = exports.ERASER_HIT_TOLERANCE_PAGE_UNITS = exports.INK_PAGE_DATA_MAX_CHARS = exports.INK_AREA_ERASER_SIZE = exports.MOTION_EVENT_TOOL_MOUSE = exports.MOTION_EVENT_TOOL_ERASER = exports.MOTION_EVENT_TOOL_STYLUS = exports.MOTION_EVENT_TOOL_FINGER = exports.MOTION_EVENT_TOOL_UNKNOWN = exports.INK_PAGE_BACKGROUND_DEFAULT = exports.DEFAULT_INK_STROKE_SIZE = exports.INK_DEFAULT_COLOR = exports.DEFAULT_CAPTURE_TOOL = exports.INK_CAPTURE_TOOL_VALUES = exports.AREA_ERASER_TOOL = exports.PEN_TOOL = exports.INK_TOOL_VALUES = exports.INK_PAGE_HEIGHT = exports.INK_PAGE_WIDTH = void 0;
exports.activeStrokeShape = activeStrokeShape;
exports.generateStrokeId = generateStrokeId;
exports.quantizePointerPressure = quantizePointerPressure;
exports.hexToPackedArgbInt = hexToPackedArgbInt;
const contracts_1 = require("./contracts");
/**
 * Canonical logical page width. Fixed A4 ratio (1240 x 1754); every device
 * scales this frame, so coordinates never carry device resolution.
 */
exports.INK_PAGE_WIDTH = 1240;
/** Canonical logical page height; see INK_PAGE_WIDTH. */
exports.INK_PAGE_HEIGHT = 1754;
/**
 * Capture tools. The union grows when a tool lands. Decoded values must be a
 * member; a string tool this build does not know is rejected to avoid
 * overwriting future data.
 */
exports.INK_TOOL_VALUES = ['pen', 'areaEraser'];
/** Named tool members (never re-type the literals at call sites). */
exports.PEN_TOOL = exports.INK_TOOL_VALUES[0];
exports.AREA_ERASER_TOOL = exports.INK_TOOL_VALUES[1];
/**
 * Capture-tool union for the InkCanvas `tool` prop (default 'pen'). 'eraser'
 * is the whole-stroke tap eraser: a UI-only tool that REMOVES strokes and
 * never commits one, so it must never appear in stored data — the stored
 * union (INK_TOOL_VALUES) deliberately excludes it.
 */
exports.INK_CAPTURE_TOOL_VALUES = ['pen', 'eraser', 'areaEraser'];
/** The capture tool used when the prop is omitted. */
exports.DEFAULT_CAPTURE_TOOL = 'pen';
/** Default ink color when the `color` prop is omitted (near-black neutral). */
exports.INK_DEFAULT_COLOR = '#1A1A1A';
/** Default pen width in canonical page units when `strokeSize` is omitted. */
exports.DEFAULT_INK_STROKE_SIZE = 6;
/**
 * Default page background (also the default eraser color): the area eraser
 * paints the page background color instead of truly deleting strokes, so an
 * erased region stays invisible in renders that use the same background.
 * When a caller injects `theme.pageBackground`, the eraser color follows it
 * (never a white literal), keeping erasing invisible on themed pages.
 */
exports.INK_PAGE_BACKGROUND_DEFAULT = '#FFFFFF';
/**
 * Android MotionEvent.TOOL_TYPE_* numeric space (the GLFBR native capture
 * reports these; the production mapper and diagnostic readouts share this
 * SSOT). A DIFFERENT numeric space than RNGH pointerType: here FINGER=1 and
 * ERASER=3, where RNGH has STYLUS=1 and OTHER=3 (reusing the RNGH mapping
 * would read a finger as 'pen').
 */
exports.MOTION_EVENT_TOOL_UNKNOWN = 0;
exports.MOTION_EVENT_TOOL_FINGER = 1;
exports.MOTION_EVENT_TOOL_STYLUS = 2;
exports.MOTION_EVENT_TOOL_ERASER = 3;
exports.MOTION_EVENT_TOOL_MOUSE = 4;
/**
 * Area eraser brush width in canonical page units (the page is 1240 units
 * wide; 40 reads as a finger-width eraser on A4).
 */
exports.INK_AREA_ERASER_SIZE = 40;
/**
 * The active tool decides the stroke shape BOTH capture arms draw and commit
 * (web + mobile share this SSOT so a future tool changes one place, not
 * three): the area eraser paints the page-background (eraser) color at
 * eraser width (the `strokeSize` prop never changes the eraser brush); the
 * pen keeps the selected ink tone and the configured width (`penSize`, the
 * strokeSize prop, defaulting to DEFAULT_INK_STROKE_SIZE). 'eraser' (the
 * whole-stroke tap tool) never commits, so it must not reach this function —
 * callers resolve erase-taps before committing (see the seam's
 * strokeShapeFor, which maps 'eraser' to pen drags before calling this).
 */
function activeStrokeShape(tool, penColor, eraserColor, penSize = exports.DEFAULT_INK_STROKE_SIZE) {
    (0, contracts_1.requires)(tool !== 'eraser', 'the whole-stroke eraser never commits a stroke');
    if (tool === 'areaEraser') {
        return { tool: exports.AREA_ERASER_TOOL, color: eraserColor, size: exports.INK_AREA_ERASER_SIZE };
    }
    return { tool: exports.PEN_TOOL, color: penColor, size: penSize };
}
/**
 * Lib-owned stroke id generation: crypto.randomUUID where available with a
 * RFC-4122-v4 random fallback for environments without it. The library owns
 * id generation so every capture arm issues the same id space and callers
 * never re-implement it.
 */
function generateStrokeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const r = (Math.random() * 16) | 0;
        const v = char === 'x' ? r : ((r & 0x3) | 0x8);
        return v.toString(16);
    });
}
/**
 * Per-page JSON cap: headroom under the 1MB Firestore doc limit so the page
 * doc always fits alongside its metadata fields. Part of the format
 * contract: decodeInkPage rejects raw strings over this cap.
 */
exports.INK_PAGE_DATA_MAX_CHARS = 700000;
/**
 * Eraser hit radius in canonical page units: a tap within this distance of a
 * stroke's geometry erases the whole stroke. SSOT for the web canvas tap
 * test and the whole-stroke eraser on every platform, so the hit surfaces
 * can never disagree about what "touching a stroke" means.
 */
exports.ERASER_HIT_TOLERANCE_PAGE_UNITS = 24;
/**
 * Pressure quantization ceiling: stored pressure is an integer 0-255
 * (1 byte); the geometry wrapper maps it to the 0-1 range perfect-freehand
 * expects by dividing by this value.
 */
exports.INK_PRESSURE_MAX = 255;
/**
 * Pointer pressure the digitizer omits (finger, mouse) or reports as 0
 * (some touch panels) draws a full-pressure segment instead of collapsing
 * to a zero-width stroke; quantizePointerPressure substitutes this 0-1
 * value before quantizing.
 */
const UNSUPPLIED_POINTER_PRESSURE = 1;
/**
 * Pointer pressure (0-1, or undefined/null when the digitizer omits it) to
 * the stored quantized byte (INK_PRESSURE_MAX scale). SSOT for both capture
 * canvases (web PointerEvent.pressure, mobile event.stylusData?.pressure), so
 * the two platforms quantize identical input to identical stored bytes.
 */
function quantizePointerPressure(pressure) {
    const supplied = pressure !== null && pressure !== undefined && pressure > 0
        ? pressure
        : UNSUPPLIED_POINTER_PRESSURE;
    const clamped = Math.min(1, Math.max(0, supplied));
    return Math.round(clamped * exports.INK_PRESSURE_MAX);
}
/**
 * Pointer movement under this many device-independent points (CSS px on web,
 * view points on mobile) counts a gesture as a tap rather than a stroke:
 * with the whole-stroke eraser tool active a tap erases the stroke under the
 * point and never draws a dot; with it off a tap draws a dot. SSOT for both
 * capture canvases so the platforms cannot disagree on what "a tap" means.
 */
exports.TAP_MAX_MOVEMENT_PX = 10;
/**
 * Float slack for coordinate bounds checks: points are absolute rounded
 * integers at capture, but an encoder may hand the codec float residue like
 * 1240.0000001, so validation accepts up to 1 canonical unit outside the
 * page. Full-page strokes (corner to corner) stay valid.
 */
exports.INK_COORDINATE_BOUNDS_EPSILON = 1;
/**
 * Numbers stored per point (x, y, pressure). Named so stride checks never
 * re-type the literal (the commit minimum "one triplet" reads
 * points.length < INK_POINT_STRIDE).
 */
exports.INK_POINT_STRIDE = 3;
/**
 * Stroke id length cap for the stored format. Ids come from generateStrokeId
 * (36-char UUIDs) but the format is read-boundary: a hostile document must
 * not be able to smuggle an unbounded string into error messages/details
 * through the id field (the codec rejects longer ids with reason
 * 'stroke_id' before any id reaches error text).
 */
exports.INK_STROKE_ID_MAX_CHARS = 128;
/**
 * Opaque black fallback when a color token is not '#RRGGBB' (see
 * hexToPackedArgbInt).
 */
const PACKED_COLOR_FALLBACK_INT = 0xff000000 | 0;
/**
 * '#RRGGBB' color token to SIGNED Int32 0xAARRGGBB for native view props.
 * The `| 0` keeps the value in Int32 range: the RN bridge narrows JS numbers
 * to Java `int` with a SATURATING cast, so an unsigned pack (>>> 0) arrives
 * as Integer.MAX_VALUE (opaque white) and every stroke paints white. Pure:
 * shared by the mobile capture arm and its unit tests.
 */
function hexToPackedArgbInt(hex) {
    (0, contracts_1.requires)(typeof hex === 'string', 'hexToPackedArgbInt expects a string');
    const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
    if (match === null)
        return PACKED_COLOR_FALLBACK_INT;
    const value = parseInt(match[1], 16);
    return ((0xff << 24) | value) | 0;
}
