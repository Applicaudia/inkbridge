/**
 * Ink codec + caps: round trip, strict validation, and the per-page cap.
 * The notebook-budget check is application-side (it bounds application
 * payload totals against the application's restore cap) and is NOT part of
 * the library's codec surface.
 */

import {
  decodeInkPage,
  encodeInkPage,
  InkPageValidationError,
} from '../codec';
import {
  INK_COORDINATE_BOUNDS_EPSILON,
  INK_PAGE_DATA_MAX_CHARS,
  INK_PAGE_HEIGHT,
  INK_PAGE_WIDTH,
  INK_PRESSURE_MAX,
  INK_STROKE_ID_MAX_CHARS,
  type InkPageData,
  type InkStroke,
} from '../model';

const STROKE_ID = 'stroke-1';

function makeStroke(overrides: Partial<InkStroke> = {}): InkStroke {
  return {
    id: STROKE_ID,
    tool: 'pen',
    color: '#1a1a1a',
    size: 4,
    points: [100, 200, INK_PRESSURE_MAX, 300, 400, 128],
    ...overrides,
  };
}

function makePage(strokes: InkStroke[]): InkPageData {
  return { strokes };
}

function expectReason(raw: string, reason: string): void {
  try {
    decodeInkPage(raw);
    throw new Error(`expected InkPageValidationError with reason '${reason}'`);
  } catch (error) {
    expect(error).toBeInstanceOf(InkPageValidationError);
    expect((error as InkPageValidationError).reason).toBe(reason);
  }
}

describe('ink codec round trip', () => {
  it('round-trips a page through encode/decode', () => {
    const page = makePage([
      makeStroke(),
      makeStroke({ id: 'stroke-2', points: [0, 0, 1] }),
    ]);
    expect(decodeInkPage(encodeInkPage(page))).toEqual(page);
  });

  it('round-trips an empty page', () => {
    const raw = encodeInkPage(makePage([]));
    expect(decodeInkPage(raw)).toEqual({ strokes: [] });
  });

  it('accepts coordinates at the page bounds and epsilon slack', () => {
    const slack = INK_COORDINATE_BOUNDS_EPSILON;
    const stroke = makeStroke({
      points: [
        0, 0, INK_PRESSURE_MAX,
        INK_PAGE_WIDTH, INK_PAGE_HEIGHT, INK_PRESSURE_MAX,
        -slack, INK_PAGE_HEIGHT + slack, INK_PRESSURE_MAX,
      ],
    });
    expect(decodeInkPage(encodeInkPage(makePage([stroke]))).strokes[0]?.points).toHaveLength(9);
  });
});

describe('ink codec validation', () => {
  it('rejects raw over the per-page char cap before parsing', () => {
    const oversized = 'x'.repeat(INK_PAGE_DATA_MAX_CHARS + 1);
    expectReason(oversized, 'page_size');
  });

  it('accepts a raw string at the cap boundary minus one', () => {
    // A page at the size cap with invalid JSON still fails parse; the point
    // is the size check must NOT fire below the cap.
    const below = ' '.repeat(INK_PAGE_DATA_MAX_CHARS);
    try {
      decodeInkPage(below);
      throw new Error('expected not_json');
    } catch (error) {
      expect((error as InkPageValidationError).reason).toBe('not_json');
    }
  });

  it('rejects undecodable JSON', () => {
    expectReason('{not json', 'not_json');
  });

  it('rejects a non-object payload and a missing strokes array', () => {
    expectReason('"text"', 'shape');
    expectReason('{"noStrokes": []}', 'shape');
    expectReason('{"strokes": "no"}', 'shape');
  });

  it('accepts a dense hand-drawn page well past note density (size cap stays the only size bound)', () => {
    const strokes = Array.from({ length: 750 }, () => makeStroke());
    const decoded = decodeInkPage(encodeInkPage(makePage(strokes)));
    expect(decoded.strokes).toHaveLength(750);
  });

  it('rejects an empty stroke id', () => {
    expectReason(encodeInkPage(makePage([makeStroke({ id: '' })])), 'stroke_id');
  });

  it('rejects unknown tools without opening a partial page', () => {
    expectReason(JSON.stringify({ strokes: [makeStroke(), { ...makeStroke(), tool: 'marker' }, makeStroke()] }), 'tool');
  });

  it('rejects unknownStrokes ordering metadata with its own reason (distinguishable from a bad tool)', () => {
    expectReason(JSON.stringify({ strokes: [makeStroke()], unknownStrokes: [makeStroke()] }), 'unknown_strokes');
    expectReason(JSON.stringify({ strokes: [makeStroke()], unknownStrokes: 'x' }), 'unknown_strokes');
  });

  it('rejects a stroke id over the 128-char cap with reason stroke_id (hostile ids never reach error text unbounded)', () => {
    const hostileId = 'x'.repeat(INK_STROKE_ID_MAX_CHARS + 1);
    expectReason(encodeInkPage(makePage([makeStroke({ id: hostileId })])), 'stroke_id');
    // The rejection detail carries only the stroke index, never the raw id.
    try {
      decodeInkPage(encodeInkPage(makePage([makeStroke({ id: hostileId })])));
      throw new Error('expected InkPageValidationError');
    } catch (error) {
      expect((error as InkPageValidationError).detail).not.toContain('xxxxx');
    }
  });

  it('accepts a stroke id exactly at the cap', () => {
    const id = 'a'.repeat(INK_STROKE_ID_MAX_CHARS);
    const decoded = decodeInkPage(encodeInkPage(makePage([makeStroke({ id })])));
    expect(decoded.strokes[0]?.id).toBe(id);
  });

  it('accepts every stored tool member', () => {
    const page = makePage([makeStroke({ tool: 'pen' }), makeStroke({ id: 'stroke-2', tool: 'areaEraser' })]);
    expect(decodeInkPage(encodeInkPage(page))).toEqual(page);
  });

  it('rejects an empty color', () => {
    expectReason(encodeInkPage(makePage([makeStroke({ color: '' })])), 'color');
  });

  it('rejects non-positive, non-finite, and non-number size', () => {
    expectReason(encodeInkPage(makePage([makeStroke({ size: 0 })])), 'size');
    expectReason(encodeInkPage(makePage([makeStroke({ size: -1 })])), 'size');
    expectReason(encodeInkPage(makePage([makeStroke({ size: Number.NaN })])), 'size');
    expectReason(encodeInkPage(makePage([makeStroke({ size: Number.POSITIVE_INFINITY })])), 'size');
  });

  it('rejects non-triplet point arrays', () => {
    expectReason(encodeInkPage(makePage([makeStroke({ points: [1, 2] })])), 'points_shape');
    expectReason(encodeInkPage(makePage([makeStroke({ points: [1, 2, 3, 4] })])), 'points_shape');
    expectReason(encodeInkPage(makePage([makeStroke({ points: 'no' as unknown as number[] })])), 'points_shape');
  });

  it('rejects coordinates outside the page plus epsilon', () => {
    const slack = INK_COORDINATE_BOUNDS_EPSILON;
    expectReason(encodeInkPage(makePage([makeStroke({ points: [-slack - 1, 0, INK_PRESSURE_MAX] })])), 'coord');
    expectReason(encodeInkPage(makePage([makeStroke({ points: [INK_PAGE_WIDTH + slack + 1, 0, INK_PRESSURE_MAX] })])), 'coord');
    expectReason(encodeInkPage(makePage([makeStroke({ points: [0, INK_PAGE_HEIGHT + slack + 1, INK_PRESSURE_MAX] })])), 'coord');
  });

  it('rejects non-integer and non-finite coordinates', () => {
    expectReason(encodeInkPage(makePage([makeStroke({ points: [1.5, 0, INK_PRESSURE_MAX] })])), 'coord');
    expectReason(encodeInkPage(makePage([makeStroke({ points: [Number.NaN, 0, INK_PRESSURE_MAX] })])), 'coord');
    expectReason(encodeInkPage(makePage([makeStroke({ points: [Number.POSITIVE_INFINITY, 0, INK_PRESSURE_MAX] })])), 'coord');
  });

  it('rejects pressure out of the quantized range and non-integer pressure', () => {
    expectReason(encodeInkPage(makePage([makeStroke({ points: [0, 0, -1] })])), 'pressure');
    expectReason(encodeInkPage(makePage([makeStroke({ points: [0, 0, INK_PRESSURE_MAX + 1] })])), 'pressure');
    expectReason(encodeInkPage(makePage([makeStroke({ points: [0, 0, 128.5] })])), 'pressure');
  });

  it('names the failing stroke in the error detail', () => {
    try {
      decodeInkPage(encodeInkPage(makePage([makeStroke({ points: [0, 0, -1] })])));
      throw new Error('expected InkPageValidationError');
    } catch (error) {
      expect((error as InkPageValidationError).detail).toContain(STROKE_ID);
    }
  });
});
