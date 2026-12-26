/**
 * Ink page codec (repository write-boundary validator).
 *
 * Encode/decode between InkPageData and the JSON string stored in the
 * `inkPages/{id}.data` field and inside backup entry payloads. decodeInkPage
 * is a write-boundary validator: an undecodable or out-of-contract `data`
 * string throws InkPageValidationError and the caller rejects the write,
 * never stores raw. Platform-neutral, no browser APIs.
 *
 * Validation here is ALWAYS-ON (not a DbC assertion): stored documents are
 * external input and can always be hostile or stale.
 */

import {
  INK_COORDINATE_BOUNDS_EPSILON,
  INK_PAGE_DATA_MAX_CHARS,
  INK_PAGE_HEIGHT,
  INK_PAGE_WIDTH,
  INK_PRESSURE_MAX,
  INK_STROKE_ID_MAX_CHARS,
  INK_TOOL_VALUES,
  type InkPageData,
  type InkStroke,
  type InkTool,
} from './model';

/**
 * Machine-readable discriminators for ink page validation failures; call
 * sites branch or log on the reason, not on message prose. The notebook
 * -wide payload budget is a product-side check per ADR (application
 * payloads have their own totals to bound), so this codec declares no
 * budget reason: hosts that keep the check on this error type declare their
 * own discriminator instead of reusing a codec one.
 */
export type InkPageValidationReason =
  | 'not_json'
  | 'shape'
  | 'page_size'
  | 'stroke_id'
  | 'tool'
  | 'color'
  | 'size'
  | 'points_shape'
  | 'coord'
  | 'pressure'
  | 'unknown_strokes';

/**
 * Typed rejection of an ink page document. `reason` names the violated rule
 * machine-readably; `detail` carries the failing stroke id or index for
 * diagnostics.
 */
export class InkPageValidationError extends Error {
  readonly reason: InkPageValidationReason;
  readonly detail?: string;

  constructor(reason: InkPageValidationReason, detail?: string) {
    super(`Ink page rejected (${reason})${detail ? `: ${detail}` : ''}`);
    this.name = 'InkPageValidationError';
    this.reason = reason;
    this.detail = detail;
  }
}

/** JSON-encode an ink page document for the `data` field. */
export function encodeInkPage(data: InkPageData): string {
  return JSON.stringify(data);
}

/**
 * Decode and fully validate an ink page document. Throws
 * InkPageValidationError with a machine-readable reason on any contract
 * violation. Unknown tools fail closed: opening and saving a partial page
 * would change compositing order and risk corrupting future-version
 * sketches. The codec is strictness-based (no version field): a document
 * this build cannot fully understand is rejected rather than partially
 * loaded.
 */
export function decodeInkPage(raw: string): InkPageData {
  if (raw.length > INK_PAGE_DATA_MAX_CHARS) {
    throw new InkPageValidationError('page_size', `${raw.length} > ${INK_PAGE_DATA_MAX_CHARS}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new InkPageValidationError('not_json');
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.strokes)) {
    throw new InkPageValidationError('shape');
  }

  // Data saved by an earlier experimental decoder has no ordering metadata.
  // Refuse to save it rather than silently reorder unknown strokes. Own
  // reason so hosts can distinguish the ordering-metadata rejection from a
  // bad tool value.
  if (parsed.unknownStrokes !== undefined && (!Array.isArray(parsed.unknownStrokes) || parsed.unknownStrokes.length > 0)) {
    throw new InkPageValidationError('unknown_strokes');
  }
  return { strokes: parsed.strokes.map((stroke: unknown, index: number) => parseStroke(stroke, index)) };
}

function parseStroke(raw: unknown, index: number): InkStroke {
  if (!isRecord(raw)) throw new InkPageValidationError('shape', `stroke ${index}`);
  // Id validation runs FIRST and reports only the stroke index: the id is
  // attacker-controlled input, so an oversized/hostile id must never reach
  // any error message or detail unbounded (INK_STROKE_ID_MAX_CHARS caps
  // what later reasons may quote).
  if (
    typeof raw.id !== 'string'
    || raw.id === ''
    || raw.id.length > INK_STROKE_ID_MAX_CHARS
  ) {
    throw new InkPageValidationError('stroke_id', `stroke ${index}`);
  }
  if (!isInkTool(raw.tool)) throw new InkPageValidationError('tool', `stroke ${raw.id as string}`);
  if (typeof raw.color !== 'string' || raw.color === '') throw new InkPageValidationError('color', `stroke ${raw.id as string}`);
  if (typeof raw.size !== 'number' || !Number.isFinite(raw.size) || raw.size <= 0) {
    throw new InkPageValidationError('size', `stroke ${raw.id as string}`);
  }
  if (!Array.isArray(raw.points) || raw.points.length % 3 !== 0) {
    throw new InkPageValidationError('points_shape', `stroke ${raw.id as string}`);
  }

  const points = raw.points;
  const pointCount = points.length / 3;
  for (let pointIndex = 0; pointIndex < pointCount; pointIndex += 1) {
    const x = points[pointIndex * 3];
    const y = points[pointIndex * 3 + 1];
    const pressure = points[pointIndex * 3 + 2];
    if (!isCoordinate(x, INK_PAGE_WIDTH) || !isCoordinate(y, INK_PAGE_HEIGHT)) {
      throw new InkPageValidationError('coord', `stroke ${raw.id as string} point ${pointIndex}`);
    }
    if (!isPressure(pressure)) {
      throw new InkPageValidationError('pressure', `stroke ${raw.id as string} point ${pointIndex}`);
    }
  }

  return {
    id: raw.id,
    tool: raw.tool,
    color: raw.color,
    size: raw.size,
    points: points as number[],
  };
}

function isCoordinate(value: unknown, pageMax: number): boolean {
  return (
    typeof value === 'number'
    && Number.isFinite(value)
    && Number.isInteger(value)
    && value >= -INK_COORDINATE_BOUNDS_EPSILON
    && value <= pageMax + INK_COORDINATE_BOUNDS_EPSILON
  );
}

function isPressure(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= INK_PRESSURE_MAX;
}

function isInkTool(value: unknown): value is InkTool {
  return typeof value === 'string' && (INK_TOOL_VALUES as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
