/**
 * Seam contracts: theme resolution SSOT, defaults, the tool union reshape,
 * and the render-size helper.
 */

import {
  DEFAULT_INK_THEME,
  InkRenderError,
  inkPageRenderSize,
  resolveInkTheme,
  DEFAULT_RENDER_BACKGROUND,
  DEFAULT_RENDER_FORMAT,
  DEFAULT_RENDER_MAX_HEIGHT_PX,
} from '../seam';
import {
  DEFAULT_CAPTURE_TOOL,
  DEFAULT_INK_STROKE_SIZE,
  INK_DEFAULT_COLOR,
  INK_PAGE_HEIGHT,
  INK_PAGE_WIDTH,
  quantizePointerPressure,
  generateStrokeId,
  hexToPackedArgbInt,
} from '../model';

describe('resolveInkTheme (single merge SSOT)', () => {
  it('returns the neutral defaults for an absent theme', () => {
    const theme = resolveInkTheme(undefined);
    expect(theme).toEqual(DEFAULT_INK_THEME);
    expect(theme.pageBackground).toBe('#FFFFFF');
    expect(theme.pageBorder).toBe('#E5E7EB');
    expect(theme.pageBorderRadius).toBe(8);
    expect(theme.hostBackground).toBe('#F3F4F6');
    expect(theme.pageShadow).not.toBeNull();
  });

  it('merges provided fields over the defaults field-by-field', () => {
    const theme = resolveInkTheme({ pageBackground: '#FDF6E3' });
    expect(theme.pageBackground).toBe('#FDF6E3');
    expect(theme.pageBorder).toBe(DEFAULT_INK_THEME.pageBorder);
    expect(theme.pageBorderRadius).toBe(DEFAULT_INK_THEME.pageBorderRadius);
    expect(theme.hostBackground).toBe(DEFAULT_INK_THEME.hostBackground);
    expect(theme.pageShadow).toEqual(DEFAULT_INK_THEME.pageShadow);
  });

  it('pageShadow: null disables the shadow (distinct from absent = default)', () => {
    expect(resolveInkTheme({ pageShadow: null }).pageShadow).toBeNull();
  });

  it('is deterministic for repeated calls', () => {
    expect(resolveInkTheme({ pageBackground: '#E2E8F0' })).toEqual(resolveInkTheme({ pageBackground: '#E2E8F0' }));
  });
});

describe('inkPageRenderSize', () => {
  it('returns the canonical page when the ceiling exceeds it', () => {
    expect(inkPageRenderSize(INK_PAGE_HEIGHT + 100)).toEqual({
      widthPx: INK_PAGE_WIDTH,
      heightPx: INK_PAGE_HEIGHT,
    });
  });

  it('downscales to the ceiling preserving aspect ratio', () => {
    const size = inkPageRenderSize(1500);
    expect(size.heightPx).toBe(1500);
    expect(size.widthPx).toBe(Math.round(INK_PAGE_WIDTH * (1500 / INK_PAGE_HEIGHT)));
  });

  it('never returns a zero dimension', () => {
    const size = inkPageRenderSize(1);
    expect(size.widthPx).toBeGreaterThanOrEqual(1);
    expect(size.heightPx).toBeGreaterThanOrEqual(1);
  });
});

describe('lib defaults', () => {
  it('exposes the documented prop defaults', () => {
    expect(DEFAULT_CAPTURE_TOOL).toBe('pen');
    expect(INK_DEFAULT_COLOR).toBe('#1A1A1A');
    expect(DEFAULT_INK_STROKE_SIZE).toBe(6);
    expect(DEFAULT_RENDER_MAX_HEIGHT_PX).toBe(3072);
    expect(DEFAULT_RENDER_BACKGROUND).toBe('#FFFFFF');
    expect(DEFAULT_RENDER_FORMAT).toBe('image/png');
  });
});

describe('lib-owned stroke-id generation', () => {
  it('generates unique ids', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateStrokeId()));
    expect(ids.size).toBe(200);
  });

  it('generates RFC-4122-shaped v4 ids', () => {
    const id = generateStrokeId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('pointer pressure quantization', () => {
  it('substitutes full pressure when the digitizer omits it', () => {
    expect(quantizePointerPressure(undefined)).toBe(255);
    expect(quantizePointerPressure(null)).toBe(255);
    expect(quantizePointerPressure(0)).toBe(255);
  });

  it('quantizes supplied pressure to the 0-255 byte', () => {
    expect(quantizePointerPressure(1)).toBe(255);
    expect(quantizePointerPressure(0.5)).toBe(128);
    expect(quantizePointerPressure(0.25)).toBe(64);
    // Non-positive pressures (some touch panels report 0 or negative) ride
    // the unsupplied path: full pressure, never a collapsed zero-width stroke.
    expect(quantizePointerPressure(-5)).toBe(255);
    expect(quantizePointerPressure(2)).toBe(255);
  });
});

describe('hexToPackedArgbInt (Int32 saturating-cast guard)', () => {
  it('packs #RRGGBB opaque with | 0 (white packs to -1, never MAX_VALUE)', () => {
    expect(hexToPackedArgbInt('#ffffff')).toBe(-1);
    expect(hexToPackedArgbInt('#204a6b')).toBe(-14661013);
  });

  it('falls back to opaque black for non-#RRGGBB input', () => {
    expect(hexToPackedArgbInt('red')).toBe(0xff000000 | 0);
  });
});

describe('InkRenderError (typed degradation contract)', () => {
  it('carries a typed reason and names itself', () => {
    const error = new InkRenderError('empty_page');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('InkRenderError');
    expect(error.reason).toBe('empty_page');
    expect(error.message).toBe('empty_page');
  });
});
