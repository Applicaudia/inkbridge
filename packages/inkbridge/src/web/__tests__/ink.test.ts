/**
 * WEB ink-page-to-PNG render tests (the web entry imported directly: a test
 * pinning one platform implementation; jest runs in the node environment, so
 * there is no real canvas here and the suite is honest about that: it covers
 * the typed error paths (empty page, no DOM, no 2d context, blank render,
 * empty data URL) and the orchestration contract (shared inkPageRenderSize
 * dims, options defaults, raw base64 out) over a stubbed 2d context.
 * Pixel-level rasterization truth lives on-device, not in jest.
 */

import {
  DEFAULT_RENDER_MAX_HEIGHT_PX,
  InkRenderError,
  inkPageRenderSize,
  type InkRenderErrorReason,
} from '../../core/seam';
import { AREA_ERASER_TOOL, INK_AREA_ERASER_SIZE, INK_PAGE_BACKGROUND_DEFAULT, type InkStroke } from '../../core/model';
import { renderInkPageToPng } from '../ink';

// Compiler-checked reason fixtures (drift fails to compile).
const REASON_CAPTURE_FAILED: InkRenderErrorReason = 'capture_failed';
const REASON_EMPTY_PAGE: InkRenderErrorReason = 'empty_page';

const STROKE: InkStroke = {
  id: 'stroke-1',
  tool: 'pen',
  color: '#204a6b',
  size: 6,
  points: [100, 100, 255, 400, 300, 200, 700, 500, 128],
};

const PNG_DATA_URL_PREFIX = 'data:image/png;base64,';
const STUB_BASE64 = 'QUJD';

interface Stub2dContext {
  setTransform: jest.Mock;
  fillRect: jest.Mock;
  fill: jest.Mock;
  stroke?: jest.Mock;
  lineCap?: string;
  lineJoin?: string;
  lineWidth?: number;
  strokeStyle?: string;
  fillStyle?: string;
}

function stubCanvas(options: { context2d: Stub2dContext | null; dataUrl: string }): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    getContext: jest.fn(() => options.context2d),
    toDataURL: jest.fn(() => options.dataUrl),
  } as unknown as HTMLCanvasElement;
}

function installDocument(canvas: HTMLCanvasElement | null): void {
  (globalThis as { document?: unknown }).document = canvas === null
    ? undefined
    : { createElement: jest.fn(() => canvas) };
}

// The web implementation reads the Path2D global; node has none.
beforeAll(() => {
  (globalThis as { Path2D?: unknown }).Path2D = class StubPath2D {};
});

afterEach(() => {
  delete (globalThis as { document?: unknown }).document;
});

describe('web renderInkPageToPng error paths', () => {
  it('rejects zero strokes with empty_page before touching the DOM', async () => {
    await expect(
      renderInkPageToPng([]),
    ).rejects.toMatchObject({ name: 'InkRenderError', reason: REASON_EMPTY_PAGE });
  });

  it('rejects with capture_failed when document is unavailable', async () => {
    installDocument(null);
    await expect(
      renderInkPageToPng([STROKE]),
    ).rejects.toMatchObject({ reason: REASON_CAPTURE_FAILED });
  });

  it('rejects with capture_failed when the 2d context is unavailable', async () => {
    installDocument(stubCanvas({ context2d: null, dataUrl: '' }));
    await expect(
      renderInkPageToPng([STROKE]),
    ).rejects.toBeInstanceOf(InkRenderError);
  });

  it('rejects with capture_failed when no stroke produced drawable geometry', async () => {
    const context2d: Stub2dContext = { setTransform: jest.fn(), fillRect: jest.fn(), fill: jest.fn() };
    installDocument(stubCanvas({ context2d, dataUrl: `${PNG_DATA_URL_PREFIX}${STUB_BASE64}` }));
    await expect(
      renderInkPageToPng([{ ...STROKE, points: [] }]),
    ).rejects.toMatchObject({ reason: REASON_CAPTURE_FAILED });
  });

  it('rejects with capture_failed when the rasterizer returns a non-PNG data URL', async () => {
    const context2d: Stub2dContext = { setTransform: jest.fn(), fillRect: jest.fn(), fill: jest.fn() };
    installDocument(stubCanvas({ context2d, dataUrl: 'data:text/plain;base64,QUJD' }));
    await expect(
      renderInkPageToPng([STROKE]),
    ).rejects.toMatchObject({ reason: REASON_CAPTURE_FAILED });
  });
});

describe('web renderInkPageToPng orchestration', () => {
  it('renders at the default render size and strips the data-URL prefix', async () => {
    const backgroundFills: string[] = [];
    const context2d: Stub2dContext = {
      setTransform: jest.fn(),
      fillRect: jest.fn(function (this: Stub2dContext) { backgroundFills.push(this.fillStyle as string); }),
      fill: jest.fn(),
    };
    const canvas = stubCanvas({ context2d, dataUrl: `${PNG_DATA_URL_PREFIX}${STUB_BASE64}` });
    installDocument(canvas);

    const page = await renderInkPageToPng([STROKE]);

    expect(page).toEqual({ base64: STUB_BASE64 });
    const renderSize = inkPageRenderSize(DEFAULT_RENDER_MAX_HEIGHT_PX);
    expect(renderSize.heightPx).toBeLessThanOrEqual(DEFAULT_RENDER_MAX_HEIGHT_PX);
    // The canvas backing store is sized to the render size, not CSS pixels.
    expect(canvas.width).toBe(renderSize.widthPx);
    expect(canvas.height).toBe(renderSize.heightPx);
    // One fill per drawable stroke (outline replay, drawCommittedStrokes family).
    expect(context2d.fill).toHaveBeenCalledTimes(1);
    // The default background fills the page before strokes draw.
    expect(backgroundFills[0]).toBe('#FFFFFF');
  });

  it('honors the options: smaller ceiling, custom background, alternate format', async () => {
    const backgroundFills: string[] = [];
    const context2d: Stub2dContext = {
      setTransform: jest.fn(),
      fillRect: jest.fn(function (this: Stub2dContext) { backgroundFills.push(this.fillStyle as string); }),
      fill: jest.fn(),
    };
    const canvas = stubCanvas({ context2d, dataUrl: 'data:image/jpeg;base64,QUJD' });
    installDocument(canvas);

    const page = await renderInkPageToPng([STROKE], {
      maxHeightPx: 800,
      background: '#FDF6E3',
      format: 'image/jpeg',
    });

    expect(page).toEqual({ base64: STUB_BASE64 });
    expect(canvas.height).toBe(800);
    expect(canvas.width).toBe(Math.round(1240 * (800 / 1754)));
    expect(backgroundFills[0]).toBe('#FDF6E3');
    // toDataURL received the requested format.
    expect((canvas.toDataURL as jest.Mock)).toHaveBeenCalledWith('image/jpeg');
  });
});

// Area-eraser strokes (square brush) through the shared render plan.
describe('web renderInkPageToPng area-eraser strokes', () => {
  it('strokes square-brush eraser paths with square caps instead of filling outlines', async () => {
    const context2d: Stub2dContext = {
      setTransform: jest.fn(),
      fillRect: jest.fn(),
      fill: jest.fn(),
      stroke: jest.fn(),
    };
    installDocument(stubCanvas({ context2d, dataUrl: `${PNG_DATA_URL_PREFIX}${STUB_BASE64}` }));
    const eraserStroke: InkStroke = {
      id: 'eraser-1',
      tool: AREA_ERASER_TOOL,
      color: INK_PAGE_BACKGROUND_DEFAULT,
      size: INK_AREA_ERASER_SIZE,
      points: [100, 100, 255, 400, 300, 255],
    };
    await expect(renderInkPageToPng([eraserStroke])).resolves.toEqual({ base64: STUB_BASE64 });
    expect(context2d.stroke).toHaveBeenCalledTimes(1);
    expect(context2d.fill).not.toHaveBeenCalled();
    expect(context2d.lineCap).toBe('square');
    expect(context2d.lineJoin).toBe('miter');
    expect(context2d.lineWidth).toBe(INK_AREA_ERASER_SIZE);
    expect(context2d.strokeStyle).toBe(INK_PAGE_BACKGROUND_DEFAULT);
  });
});
