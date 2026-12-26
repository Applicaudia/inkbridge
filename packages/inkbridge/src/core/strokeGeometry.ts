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

import { getStroke } from 'perfect-freehand';
import {
  AREA_ERASER_TOOL,
  ERASER_HIT_TOLERANCE_PAGE_UNITS,
  INK_PRESSURE_MAX,
  type InkStroke,
} from './model';
import { requires } from './contracts';

/** Pressure sensitivity: stored pressure drives width; no velocity simulation. */
const STROKE_THINNING = 0.7;

/** Outline smoothing (0-1): higher = fewer control points, softer edges. */
const STROKE_SMOOTHING = 0.5;

/** Input stabilization (0-1): higher = more point averaging for hand jitter. */
const STROKE_STREAMLINE = 0.5;

/**
 * How one stroke renders: pen strokes fill their perfect-freehand outline;
 * area-eraser strokes render as a constant-width square-capped stroked
 * polyline (a square brush trail), or a filled square stamp for a
 * single-point tap stroke. The renderer applies stroke.color / stroke.size
 * and (for squareStrokePath) butt-square caps + miter joins; geometry and
 * kind live here so the render sites cannot diverge.
 */
export type InkStrokeRender =
  | { kind: 'fillPath'; d: string }
  | { kind: 'squareStrokePath'; d: string };

/**
 * Render plan for one stroke; null when the stroke has no drawable geometry
 * (empty points). ONE shared decision for every render site.
 */
export function strokeToRender(stroke: InkStroke): InkStrokeRender | null {
  requires(stroke.points.length % 3 === 0, 'stroke points must be x,y,pressure triplets');
  if (stroke.tool === AREA_ERASER_TOOL) {
    return areaEraserRender(stroke);
  }
  const outlineD = strokeToOutlineD(stroke);
  return outlineD === '' ? null : { kind: 'fillPath', d: outlineD };
}

/** Square-brush render for one area-eraser stroke. */
function areaEraserRender(stroke: InkStroke): InkStrokeRender | null {
  const pointCount = stroke.points.length / 3;
  if (pointCount === 0) return null;
  const stationary = stroke.points.every((value, index) => (
    index % 3 === 2 || value === stroke.points[index % 3]
  ));
  if (stationary) {
    // A zero-length stroked path renders nothing; a tap stamps a filled
    // square centered on the point.
    const halfSize = stroke.size / 2;
    const x = stroke.points[0] - halfSize;
    const y = stroke.points[1] - halfSize;
    return {
      kind: 'fillPath',
      d: `M ${x} ${y} h ${stroke.size} v ${stroke.size} h ${-stroke.size} Z`,
    };
  }
  const parts: string[] = [`M ${stroke.points[0]} ${stroke.points[1]}`];
  for (let pointIndex = 1; pointIndex < pointCount; pointIndex += 1) {
    parts.push(`L ${stroke.points[pointIndex * 3]} ${stroke.points[pointIndex * 3 + 1]}`);
  }
  return { kind: 'squareStrokePath', d: parts.join(' ') };
}

/**
 * Build the SVG path `d` string for one stroke. Returns '' for an empty
 * stroke (no points). Deterministic: same stroke, same output, all platforms.
 * Start/end caps stay at the library defaults (round caps, no taper).
 */
export function strokeToOutlineD(stroke: InkStroke): string {
  const outlinePoints = getStroke(toFreehandPoints(stroke), {
    size: stroke.size,
    thinning: STROKE_THINNING,
    smoothing: STROKE_SMOOTHING,
    streamline: STROKE_STREAMLINE,
    simulatePressure: false,
  });
  return toSvgPathD(outlinePoints);
}

/**
 * Map stored triplets (x, y, pressure 0-255) to perfect-freehand's input
 * shape: [x, y, pressure 0-1]. Quantized pressure divides by INK_PRESSURE_MAX.
 */
function toFreehandPoints(stroke: InkStroke): number[][] {
  const freehandPoints: number[][] = [];
  const pointCount = stroke.points.length / 3;
  for (let pointIndex = 0; pointIndex < pointCount; pointIndex += 1) {
    const x = stroke.points[pointIndex * 3];
    const y = stroke.points[pointIndex * 3 + 1];
    const pressure = stroke.points[pointIndex * 3 + 2];
    freehandPoints.push([x, y, pressure / INK_PRESSURE_MAX]);
  }
  return freehandPoints;
}

/**
 * Outline polygon to SVG path: quadratic interpolation through outline point
 * midpoints (the canonical perfect-freehand renderer pattern), closed loop.
 */
function toSvgPathD(outline: number[][]): string {
  const pointCount = outline.length;
  if (pointCount === 0) return '';

  const parts: string[] = [`M ${outline[0][0]} ${outline[0][1]}`];
  for (let pointIndex = 0; pointIndex < pointCount; pointIndex += 1) {
    const current = outline[pointIndex];
    const next = outline[(pointIndex + 1) % pointCount];
    const midX = (current[0] + next[0]) / 2;
    const midY = (current[1] + next[1]) / 2;
    parts.push(`Q ${current[0]} ${current[1]} ${midX} ${midY}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Squared distance from point P to the segment A-B (clamped projection).
 * A degenerate zero-length segment measures as the point itself.
 */
function distanceSquaredToSegment(
  pointX: number,
  pointY: number,
  segAX: number,
  segAY: number,
  segBX: number,
  segBY: number,
): number {
  const segDX = segBX - segAX;
  const segDY = segBY - segAY;
  const lengthSquared = segDX * segDX + segDY * segDY;
  if (lengthSquared === 0) {
    const deltaX = pointX - segAX;
    const deltaY = pointY - segAY;
    return deltaX * deltaX + deltaY * deltaY;
  }
  const projection = Math.max(
    0,
    Math.min(1, ((pointX - segAX) * segDX + (pointY - segAY) * segDY) / lengthSquared),
  );
  const closestX = segAX + projection * segDX;
  const closestY = segAY + projection * segDY;
  const deltaX = pointX - closestX;
  const deltaY = pointY - closestY;
  return deltaX * deltaX + deltaY * deltaY;
}

/**
 * Nearest committed stroke within the shared eraser tolerance
 * (ERASER_HIT_TOLERANCE_PAGE_UNITS, model.ts SSOT also consumed by the
 * canvas tap gating): whole-stroke eraser hit test shared by the web canvas
 * and any application-side nearest-stroke removal. Geometry is measured
 * against the stroke's SEGMENTS (clamped point-to-segment distance), so a
 * tap on the midpoint of a sparse straight stroke hits; single-point dot
 * strokes keep the plain point distance.
 */
export function findStrokeIdAtPoint(pageX: number, pageY: number, strokes: InkStroke[]): string | null {
  const toleranceSquared = ERASER_HIT_TOLERANCE_PAGE_UNITS * ERASER_HIT_TOLERANCE_PAGE_UNITS;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  let nearestStrokeId: string | null = null;
  for (const stroke of strokes) {
    const pointCount = stroke.points.length / 3;
    let strokeNearestSquared = Number.POSITIVE_INFINITY;
    if (pointCount === 1) {
      const deltaX = pageX - stroke.points[0];
      const deltaY = pageY - stroke.points[1];
      strokeNearestSquared = deltaX * deltaX + deltaY * deltaY;
    } else {
      for (let pointIndex = 1; pointIndex < pointCount; pointIndex += 1) {
        const distanceSquared = distanceSquaredToSegment(
          pageX,
          pageY,
          stroke.points[(pointIndex - 1) * 3],
          stroke.points[(pointIndex - 1) * 3 + 1],
          stroke.points[pointIndex * 3],
          stroke.points[pointIndex * 3 + 1],
        );
        if (distanceSquared < strokeNearestSquared) strokeNearestSquared = distanceSquared;
      }
    }
    if (strokeNearestSquared <= toleranceSquared && strokeNearestSquared < nearestDistanceSquared) {
      nearestDistanceSquared = strokeNearestSquared;
      nearestStrokeId = stroke.id;
    }
  }
  return nearestStrokeId;
}
