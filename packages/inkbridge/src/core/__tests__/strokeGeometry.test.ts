/**
 * Ink outline geometry + the shared per-tool render plan. The eraser-color
 * invariant is theme-based in the library: the eraser paints the theme's
 * page background so erasing stays invisible in renders that use the same
 * background (the application pins its own parity test product-side).
 */

import { findStrokeIdAtPoint, strokeToOutlineD, strokeToRender } from '../strokeGeometry';
import {
  AREA_ERASER_TOOL,
  INK_AREA_ERASER_SIZE,
  INK_PAGE_BACKGROUND_DEFAULT,
  INK_PRESSURE_MAX,
  activeStrokeShape,
  type InkStroke,
} from '../model';
import { resolveInkTheme } from '../seam';

function makeStroke(points: number[], size = 4): InkStroke {
  return { id: 'geometry-1', tool: 'pen', color: '#1a1a1a', size, points };
}

describe('strokeToOutlineD', () => {
  it('returns an empty path for a stroke with no points', () => {
    expect(strokeToOutlineD(makeStroke([]))).toBe('');
  });

  it('returns a closed path for a single point (dot)', () => {
    const d = strokeToOutlineD(makeStroke([100, 100, INK_PRESSURE_MAX]));
    expect(d).toContain('M ');
    expect(d.endsWith('Z')).toBe(true);
  });

  it('returns an SVG path for a multi-point stroke', () => {
    const d = strokeToOutlineD(
      makeStroke([0, 0, INK_PRESSURE_MAX, 50, 60, 128, 120, 130, INK_PRESSURE_MAX]),
    );
    expect(d).toContain('M ');
    expect(d).toContain('Q ');
    expect(d.endsWith('Z')).toBe(true);
  });

  it('is deterministic for identical strokes', () => {
    const points = [10, 10, INK_PRESSURE_MAX, 200, 300, 64, 400, 500, INK_PRESSURE_MAX];
    expect(strokeToOutlineD(makeStroke(points))).toBe(strokeToOutlineD(makeStroke(points)));
  });

  it('changes output with stroke size (pressure-sensitive replay)', () => {
    const points = [10, 10, INK_PRESSURE_MAX, 200, 300, 64, 400, 500, INK_PRESSURE_MAX];
    expect(strokeToOutlineD(makeStroke(points, 8))).not.toBe(strokeToOutlineD(makeStroke(points, 2)));
  });

  it('changes output with stored pressure (no pressure simulation)', () => {
    const heavy = [10, 10, INK_PRESSURE_MAX, 200, 300, INK_PRESSURE_MAX];
    const light = [10, 10, 0, 200, 300, 0];
    expect(strokeToOutlineD(makeStroke(heavy))).not.toBe(strokeToOutlineD(makeStroke(light)));
  });
});

describe('strokeToRender (shared render plan)', () => {
  const eraserDrag: InkStroke = {
    id: 'eraser-1',
    tool: AREA_ERASER_TOOL,
    color: INK_PAGE_BACKGROUND_DEFAULT,
    size: INK_AREA_ERASER_SIZE,
    points: [100, 100, 255, 400, 300, 255, 700, 500, 255],
  };

  const eraserTap: InkStroke = {
    id: 'eraser-2',
    tool: AREA_ERASER_TOOL,
    color: INK_PAGE_BACKGROUND_DEFAULT,
    size: INK_AREA_ERASER_SIZE,
    points: [300, 240, 255],
  };

  it('pen strokes fill their perfect-freehand outline', () => {
    const penStroke = makeStroke([100, 100, 200, 400, 300, 200]);
    const render = strokeToRender(penStroke);
    expect(render).not.toBeNull();
    expect(render?.kind).toBe('fillPath');
    expect(render?.kind === 'fillPath' && render.d).toBe(strokeToOutlineD(penStroke));
  });

  it('returns null for a stroke with no points', () => {
    expect(strokeToRender(makeStroke([]))).toBeNull();
    expect(strokeToRender({ ...eraserDrag, points: [] })).toBeNull();
  });

  it('an area-eraser drag renders as a constant-width square-capped polyline', () => {
    expect(strokeToRender(eraserDrag)).toEqual({
      kind: 'squareStrokePath',
      d: 'M 100 100 L 400 300 L 700 500',
    });
  });

  it('an area-eraser tap renders as a filled square stamp centered on the point', () => {
    const half = INK_AREA_ERASER_SIZE / 2;
    expect(strokeToRender(eraserTap)).toEqual({
      kind: 'fillPath',
      d: `M ${300 - half} ${240 - half} h ${INK_AREA_ERASER_SIZE} v ${INK_AREA_ERASER_SIZE} h ${-INK_AREA_ERASER_SIZE} Z`,
    });
  });

  it('renders repeated stationary samples as the same square stamp', () => {
    const stationaryTap: InkStroke = { ...eraserTap, points: [...eraserTap.points, ...eraserTap.points] };
    expect(strokeToRender(stationaryTap)).toEqual(strokeToRender(eraserTap));
  });
});

describe('eraser color derivation (theme page background, never a white literal)', () => {
  it('the unthemed default page background is white', () => {
    expect(INK_PAGE_BACKGROUND_DEFAULT).toBe('#FFFFFF');
    expect(resolveInkTheme(null).pageBackground).toBe('#FFFFFF');
  });

  it('the area-eraser commit shape paints the injected page background', () => {
    const themed = resolveInkTheme({ pageBackground: '#FDF6E3' });
    const shape = activeStrokeShape('areaEraser', '#1A1A1A', themed.pageBackground);
    expect(shape.tool).toBe(AREA_ERASER_TOOL);
    expect(shape.color).toBe('#FDF6E3');
    expect(shape.size).toBe(INK_AREA_ERASER_SIZE);
  });

  it('a themed page never falls back to a white eraser', () => {
    const themed = resolveInkTheme({ pageBackground: '#FDF6E3' });
    expect(themed.pageBackground).not.toBe('#FFFFFF');
  });

  it('the whole-stroke eraser never produces a commit shape', () => {
    expect(() => activeStrokeShape('eraser', '#1A1A1A', '#FFFFFF')).toThrow();
  });
});

describe('findStrokeIdAtPoint (whole-stroke eraser hit test)', () => {
  // A sparse straight stroke: only two samples, so its midpoint exists in
  // no stored vertex — a vertex-only hit test misses it.
  const SPARSE_DIAGONAL = makeStroke([100, 100, INK_PRESSURE_MAX, 1100, 1100, INK_PRESSURE_MAX]);
  // Straight down the middle of the diagonal (500, 500); the segment
  // distance there is 0 while the nearest stored vertex is ~566 away.
  it('hits the midpoint of a sparse straight stroke via distance-to-segment', () => {
    expect(findStrokeIdAtPoint(500, 500, [SPARSE_DIAGONAL])).toBe('geometry-1');
  });

  it('still hits the stored vertices of a multi-point stroke', () => {
    expect(findStrokeIdAtPoint(100, 100, [SPARSE_DIAGONAL])).toBe('geometry-1');
    expect(findStrokeIdAtPoint(1100, 1100, [SPARSE_DIAGONAL])).toBe('geometry-1');
  });

  it('returns null beyond the shared tolerance off the segment body', () => {
    // 40 units perpendicular to the diagonal, tolerance is 24.
    expect(findStrokeIdAtPoint(500, 540, [SPARSE_DIAGONAL])).toBeNull();
  });

  it('keeps plain point handling for single-point dot strokes', () => {
    const dot = makeStroke([300, 300, INK_PRESSURE_MAX]);
    expect(findStrokeIdAtPoint(310, 300, [dot])).toBe('geometry-1');
    expect(findStrokeIdAtPoint(300, 324, [dot])).toBe('geometry-1');
    expect(findStrokeIdAtPoint(330, 300, [dot])).toBeNull();
  });

  it('selects the nearest stroke when several pass the tolerance', () => {
    // (500, 515) is ~10.6 units off the diagonal body; the dot sits 5 units
    // from the tap — nearer, so it wins regardless of iteration order.
    const near = { ...makeStroke([505, 515, INK_PRESSURE_MAX]), id: 'near-dot' };
    expect(findStrokeIdAtPoint(500, 515, [near, SPARSE_DIAGONAL])).toBe('near-dot');
    expect(findStrokeIdAtPoint(500, 515, [SPARSE_DIAGONAL, near])).toBe('near-dot');
  });

  it('returns null for an empty page', () => {
    expect(findStrokeIdAtPoint(500, 500, [])).toBeNull();
  });
});
