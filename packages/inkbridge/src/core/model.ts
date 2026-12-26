/**
 * Ink stroke data model and caps.
 *
 * Platform-neutral ink document model: browser-API-free and react-native-free
 * so server runtimes and both jest suites import it. Strokes are a
 * resolution-independent document against a fixed canonical A4-ratio logical
 * page; replay scales the page to any device.
 */

import { requires } from './contracts';

/**
 * Canonical logical page width. Fixed A4 ratio (1240 x 1754); every device
 * scales this frame, so coordinates never carry device resolution.
 */
export const INK_PAGE_WIDTH = 1240;

/** Canonical logical page height; see INK_PAGE_WIDTH. */
export const INK_PAGE_HEIGHT = 1754;

/**
 * Capture tools. The union grows when a tool lands. Decoded values must be a
 * member; a string tool this build does not know is rejected to avoid
 * overwriting future data.
 */
export const INK_TOOL_VALUES = ['pen', 'areaEraser'] as const;

/** The tool/color/size a stored stroke carries (a member of INK_TOOL_VALUES). */
export type InkTool = (typeof INK_TOOL_VALUES)[number];

/** Named tool members (never re-type the literals at call sites). */
export const PEN_TOOL = INK_TOOL_VALUES[0];
export const AREA_ERASER_TOOL = INK_TOOL_VALUES[1];

/**
 * Capture-tool union for the InkCanvas `tool` prop (default 'pen'). 'eraser'
 * is the whole-stroke tap eraser: a UI-only tool that REMOVES strokes and
 * never commits one, so it must never appear in stored data — the stored
 * union (INK_TOOL_VALUES) deliberately excludes it.
 */
export const INK_CAPTURE_TOOL_VALUES = ['pen', 'eraser', 'areaEraser'] as const;

export type InkCaptureTool = (typeof INK_CAPTURE_TOOL_VALUES)[number];

/** The capture tool used when the prop is omitted. */
export const DEFAULT_CAPTURE_TOOL: InkCaptureTool = 'pen';

/** Default ink color when the `color` prop is omitted (near-black neutral). */
export const INK_DEFAULT_COLOR = '#1A1A1A';

/** Default pen width in canonical page units when `strokeSize` is omitted. */
export const DEFAULT_INK_STROKE_SIZE = 6;

/**
 * Default page background (also the default eraser color): the area eraser
 * paints the page background color instead of truly deleting strokes, so an
 * erased region stays invisible in renders that use the same background.
 * When a caller injects `theme.pageBackground`, the eraser color follows it
 * (never a white literal), keeping erasing invisible on themed pages.
 */
export const INK_PAGE_BACKGROUND_DEFAULT = '#FFFFFF';

/**
 * Android MotionEvent.TOOL_TYPE_* numeric space (the GLFBR native capture
 * reports these; the production mapper and diagnostic readouts share this
 * SSOT). A DIFFERENT numeric space than RNGH pointerType: here FINGER=1 and
 * ERASER=3, where RNGH has STYLUS=1 and OTHER=3 (reusing the RNGH mapping
 * would read a finger as 'pen').
 */
export const MOTION_EVENT_TOOL_UNKNOWN = 0;
export const MOTION_EVENT_TOOL_FINGER = 1;
export const MOTION_EVENT_TOOL_STYLUS = 2;
export const MOTION_EVENT_TOOL_ERASER = 3;
export const MOTION_EVENT_TOOL_MOUSE = 4;

/**
 * Area eraser brush width in canonical page units (the page is 1240 units
 * wide; 40 reads as a finger-width eraser on A4).
 */
export const INK_AREA_ERASER_SIZE = 40;

/**
 * The tool/color/size one capture arm draws with (live preview + commit).
 */
export interface ActiveStrokeShape {
  tool: InkTool;
  color: string;
  size: number;
}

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
export function activeStrokeShape(
  tool: InkCaptureTool,
  penColor: string,
  eraserColor: string,
  penSize: number = DEFAULT_INK_STROKE_SIZE,
): ActiveStrokeShape {
  requires(tool !== 'eraser', 'the whole-stroke eraser never commits a stroke');
  if (tool === 'areaEraser') {
    return { tool: AREA_ERASER_TOOL, color: eraserColor, size: INK_AREA_ERASER_SIZE };
  }
  return { tool: PEN_TOOL, color: penColor, size: penSize };
}

/**
 * Lib-owned stroke id generation: crypto.randomUUID where available with a
 * RFC-4122-v4 random fallback for environments without it. The library owns
 * id generation so every capture arm issues the same id space and callers
 * never re-implement it.
 */
export function generateStrokeId(): string {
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
 * One pen stroke: flat absolute rounded-integer points as triplets
 * `x, y, pressure` against the canonical page; pressure quantized 0-255
 * (pressure 128 = light palm, 255 = full pen press). No timestamps: static
 * replay never consumes them.
 */
export interface InkStroke {
  id: string;
  tool: InkTool;
  color: string;
  size: number;
  points: number[];
}

/** The stroke document stored in one ink-page doc / one entry payload slot. */
export interface InkPageData {
  strokes: InkStroke[];
}

/**
 * Per-page JSON cap: headroom under the 1MB Firestore doc limit so the page
 * doc always fits alongside its metadata fields. Part of the format
 * contract: decodeInkPage rejects raw strings over this cap.
 */
export const INK_PAGE_DATA_MAX_CHARS = 700_000;

/**
 * Eraser hit radius in canonical page units: a tap within this distance of a
 * stroke's geometry erases the whole stroke. SSOT for the web canvas tap
 * test and the whole-stroke eraser on every platform, so the hit surfaces
 * can never disagree about what "touching a stroke" means.
 */
export const ERASER_HIT_TOLERANCE_PAGE_UNITS = 24;

/**
 * Pressure quantization ceiling: stored pressure is an integer 0-255
 * (1 byte); the geometry wrapper maps it to the 0-1 range perfect-freehand
 * expects by dividing by this value.
 */
export const INK_PRESSURE_MAX = 255;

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
export function quantizePointerPressure(pressure: number | null | undefined): number {
  const supplied = pressure !== null && pressure !== undefined && pressure > 0
    ? pressure
    : UNSUPPLIED_POINTER_PRESSURE;
  const clamped = Math.min(1, Math.max(0, supplied));
  return Math.round(clamped * INK_PRESSURE_MAX);
}

/**
 * Pointer movement under this many device-independent points (CSS px on web,
 * view points on mobile) counts a gesture as a tap rather than a stroke:
 * with the whole-stroke eraser tool active a tap erases the stroke under the
 * point and never draws a dot; with it off a tap draws a dot. SSOT for both
 * capture canvases so the platforms cannot disagree on what "a tap" means.
 */
export const TAP_MAX_MOVEMENT_PX = 10;

/**
 * Float slack for coordinate bounds checks: points are absolute rounded
 * integers at capture, but an encoder may hand the codec float residue like
 * 1240.0000001, so validation accepts up to 1 canonical unit outside the
 * page. Full-page strokes (corner to corner) stay valid.
 */
export const INK_COORDINATE_BOUNDS_EPSILON = 1;

/**
 * Numbers stored per point (x, y, pressure). Named so stride checks never
 * re-type the literal (the commit minimum "one triplet" reads
 * points.length < INK_POINT_STRIDE).
 */
export const INK_POINT_STRIDE = 3;

/**
 * Stroke id length cap for the stored format. Ids come from generateStrokeId
 * (36-char UUIDs) but the format is read-boundary: a hostile document must
 * not be able to smuggle an unbounded string into error messages/details
 * through the id field (the codec rejects longer ids with reason
 * 'stroke_id' before any id reaches error text).
 */
export const INK_STROKE_ID_MAX_CHARS = 128;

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
export function hexToPackedArgbInt(hex: string): number {
  requires(typeof hex === 'string', 'hexToPackedArgbInt expects a string');
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (match === null) return PACKED_COLOR_FALLBACK_INT;
  const value = parseInt(match[1], 16);
  return ((0xff << 24) | value) | 0;
}
