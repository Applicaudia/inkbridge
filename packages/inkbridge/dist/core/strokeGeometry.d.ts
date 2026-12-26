/**
 * Perfect-freehand outline geometry wrapper. Per-tool render plan (one SSOT
 * consumed by every replay / render site: web committed replay + InkView +
 * vision PNG, mobile SVG replay + GLFBR committed layer + mobile capture
 * host).
 *
 * Shared replay geometry: one outline path per stroke, deterministic on
 * every platform. The returned SVG path `d` string feeds Canvas2D
 * `new Path2D(d)` on web and `<Path d>` on react-native-svg. Pure TS, no
 * browser APIs: Path2D construction happens in the platform entries.
 */
import { type InkStroke } from './model';
/**
 * How one stroke renders: pen strokes fill their perfect-freehand outline;
 * area-eraser strokes render as a constant-width square-capped stroked
 * polyline (a square brush trail), or a filled square stamp for a
 * single-point tap stroke. The renderer applies stroke.color / stroke.size
 * and (for squareStrokePath) butt-square caps + miter joins; geometry and
 * kind live here so the render sites cannot diverge.
 */
export type InkStrokeRender = {
    kind: 'fillPath';
    d: string;
} | {
    kind: 'squareStrokePath';
    d: string;
};
/**
 * Render plan for one stroke; null when the stroke has no drawable geometry
 * (empty points). ONE shared decision for every render site.
 */
export declare function strokeToRender(stroke: InkStroke): InkStrokeRender | null;
/**
 * Build the SVG path `d` string for one stroke. Returns '' for an empty
 * stroke (no points). Deterministic: same stroke, same output, all platforms.
 * Start/end caps stay at the library defaults (round caps, no taper).
 */
export declare function strokeToOutlineD(stroke: InkStroke): string;
/**
 * Nearest committed stroke within the shared eraser tolerance
 * (ERASER_HIT_TOLERANCE_PAGE_UNITS, model.ts SSOT also consumed by the
 * canvas tap gating): whole-stroke eraser hit test shared by the web canvas
 * and any application-side nearest-stroke removal. Geometry is measured
 * against the stroke's SEGMENTS (clamped point-to-segment distance), so a
 * tap on the midpoint of a sparse straight stroke hits; single-point dot
 * strokes keep the plain point distance.
 */
export declare function findStrokeIdAtPoint(pageX: number, pageY: number, strokes: InkStroke[]): string | null;
