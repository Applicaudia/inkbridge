/**
 * WEB InkCanvas interaction tests (jsdom: real DOM host, synthetic
 * PointerEvents). The native arm has the deep gesture suite; this suite
 * covers the web arm's interaction contracts over the same seams: the
 * eraser-drag parity (eraser maps to pen ink through the shared
 * strokeShapeFor), the strokeSize prop threading, palm rejection with a
 * mount-scoped policy (theme changes must not re-arm touch), the tap-erase
 * rule, disabled gating, and the letterbox drawable-area gate (pointer-DOWN
 * outside the fitted paper rect is rejected; in-stroke moves clamp).
 * Canvas rasterization itself is stubbed at the 2d context; pixel truth
 * stays on-device.
 *
 * @jest-environment jsdom
 */

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { InkCanvas, InkView, PAGE_MARGIN_PX } from '../ink';
import {
  INK_AREA_ERASER_SIZE,
  INK_PAGE_BACKGROUND_DEFAULT,
  INK_PAGE_HEIGHT,
  INK_PAGE_WIDTH,
  type InkStroke,
  type InkPageData,
} from '../../core/model';
import type { InkCanvasProps } from '../../core/seam';

// ---------------------------------------------------------------------------
// DOM polyfills jsdom 20 lacks: PointerEvent, ResizeObserver, Path2D, and a
// recording 2d context (jsdom has no canvas rasterizer).
// ---------------------------------------------------------------------------

interface MockPointerEventInit {
  pointerId: number;
  pointerType: string;
  pressure: number;
  clientX: number;
  clientY: number;
}

class MockPointerEvent extends Event {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly pressure: number;
  readonly clientX: number;
  readonly clientY: number;
  getCoalescedEvents(): Event[] {
    return [];
  }
  constructor(type: string, init: MockPointerEventInit) {
    super(type);
    this.pointerId = init.pointerId;
    this.pointerType = init.pointerType;
    this.pressure = init.pressure;
    this.clientX = init.clientX;
    this.clientY = init.clientY;
  }
}
(globalThis as { PointerEvent?: unknown }).PointerEvent = MockPointerEvent;

/** Captured ResizeObserver instances so tests fire the observed resize. */
const resizeObservers: Array<{ callback: () => void }> = [];

class MockResizeObserver {
  constructor(callback: () => void) {
    resizeObservers.push({ callback });
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = MockResizeObserver;

class MockPath2D {
  constructor(public readonly d?: string) {}
}
(globalThis as { Path2D?: unknown }).Path2D = MockPath2D;

interface Recording2dContext {
  setTransform: jest.Mock;
  clearRect: jest.Mock;
  fillRect: jest.Mock;
  beginPath: jest.Mock;
  moveTo: jest.Mock;
  lineTo: jest.Mock;
  stroke: jest.Mock;
  fill: jest.Mock;
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
}

let recording2d: Recording2dContext;

function resetRecording2d(): Recording2dContext {
  recording2d = {
    setTransform: jest.fn(),
    clearRect: jest.fn(),
    fillRect: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    fill: jest.fn(),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    lineCap: 'butt',
    lineJoin: 'miter',
  };
  return recording2d;
}

beforeAll(() => {
  // jsdom returns null from getContext (no rasterizer): one recording
  // context serves every canvas the component creates.
  HTMLCanvasElement.prototype.getContext = (() => recording2d) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  // The capture canvases fill the host box; a single rect serves all of them.
  HTMLCanvasElement.prototype.getBoundingClientRect = function getBoundingClientRect(this: HTMLCanvasElement) {
    return {
      left: 0,
      top: 0,
      width: HOST_WIDTH_PX,
      height: HOST_HEIGHT_PX,
      right: HOST_WIDTH_PX,
      bottom: HOST_HEIGHT_PX,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  };
});

beforeEach(() => {
  resizeObservers.length = 0;
  resetRecording2d();
});

afterEach(() => {
  for (const mounted of mountedHarnesses.splice(0)) {
    mounted.unmount();
  }
  document.body.innerHTML = '';
});

// ---------------------------------------------------------------------------
// Geometry helpers: the same fit math as the component, from shared
// constants (the drawable paper rect sits centered in the host with the
// letterbox margin per side).
// ---------------------------------------------------------------------------

const HOST_WIDTH_PX = 800;
const HOST_HEIGHT_PX = 1030;

const FIT_SCALE = Math.min(
  (HOST_WIDTH_PX - 2 * PAGE_MARGIN_PX) / INK_PAGE_WIDTH,
  (HOST_HEIGHT_PX - 2 * PAGE_MARGIN_PX) / INK_PAGE_HEIGHT,
);
const FIT_OFFSET_X = (HOST_WIDTH_PX - INK_PAGE_WIDTH * FIT_SCALE) / 2;
const FIT_OFFSET_Y = (HOST_HEIGHT_PX - INK_PAGE_HEIGHT * FIT_SCALE) / 2;

/** Client coordinates for a canonical page point under the test fit. */
function clientForPage(pageX: number, pageY: number): { clientX: number; clientY: number } {
  return {
    clientX: Math.round(FIT_OFFSET_X + pageX * FIT_SCALE),
    clientY: Math.round(FIT_OFFSET_Y + pageY * FIT_SCALE),
  };
}

// ---------------------------------------------------------------------------
// Harness: render through react-dom into jsdom, size the host, fire the
// ResizeObserver, and dispatch pointer sequences on the live canvas.
// ---------------------------------------------------------------------------

interface CanvasHarness {
  commits: InkStroke[];
  deletes: Array<{ x: number; y: number }>;
  penSeenCount: () => number;
  liveCanvas: HTMLCanvasElement;
  rerender(props: Partial<InkCanvasProps>): void;
  unmount(): void;
}
const mountedHarnesses: Array<{ unmount(): void }> = [];

function mountCanvas(overrides: Partial<InkCanvasProps> = {}): CanvasHarness {
  const commits: InkStroke[] = [];
  const deletes: Array<{ x: number; y: number }> = [];
  let penSeenCount = 0;
  const baseProps: InkCanvasProps = {
    pageData: null,
    onStrokeCommit: (stroke) => commits.push(stroke),
    onDeleteStrokeAt: (pageX, pageY) => deletes.push({ x: pageX, y: pageY }),
    onPenSeen: () => {
      penSeenCount += 1;
    },
    testID: 'web-canvas',
    accessibilityLabel: 'ink canvas',
    ...overrides,
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const renderProps = (next: Partial<InkCanvasProps>) => (
    <InkCanvas {...baseProps} {...next} />
  );
  act(() => {
    root.render(renderProps({}));
  });

  const host = container.querySelector('[data-testid="web-canvas"]') as HTMLElement;
  if (!host) throw new Error('capture host did not mount');
  Object.defineProperty(host, 'clientWidth', { value: HOST_WIDTH_PX, configurable: true });
  Object.defineProperty(host, 'clientHeight', { value: HOST_HEIGHT_PX, configurable: true });
  // The component measures on ResizeObserver; fire the latest observer so
  // resizeSurfaces runs with the stubbed host size.
  const observer = resizeObservers[resizeObservers.length - 1];
  if (!observer) throw new Error('ResizeObserver was not observed');
  act(() => {
    observer.callback();
  });

  const canvases = host.querySelectorAll('canvas');
  if (canvases.length !== 2) throw new Error(`expected committed + live canvases, got ${canvases.length}`);
  const liveCanvas = canvases[1] as HTMLCanvasElement;

  const harness: CanvasHarness = {
    commits,
    deletes,
    penSeenCount: () => penSeenCount,
    liveCanvas,
    rerender(next: Partial<InkCanvasProps>) {
      act(() => {
        root.render(renderProps(next));
      });
      // A theme change re-runs the mount effect, which replaces BOTH
      // canvases: re-resolve the live canvas, then re-size through the new
      // ResizeObserver the fresh effect created.
      const freshCanvases = host.querySelectorAll('canvas');
      if (freshCanvases.length === 2) {
        harness.liveCanvas = freshCanvases[1] as HTMLCanvasElement;
        act(() => {
          resizeObservers[resizeObservers.length - 1]?.callback();
        });
      }
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
  mountedHarnesses.push(harness);
  return harness;
}

interface PointerSample {
  pageX: number;
  pageY: number;
  pointerType?: string;
  pointerId?: number;
  pressure?: number;
}

function firePointer(
  harness: CanvasHarness,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  sample: PointerSample,
): void {
  const { clientX, clientY } = clientForPage(sample.pageX, sample.pageY);
  act(() => {
    harness.liveCanvas.dispatchEvent(new MockPointerEvent(type, {
      pointerId: sample.pointerId ?? 1,
      pointerType: sample.pointerType ?? 'mouse',
      pressure: sample.pressure ?? 0.5,
      clientX,
      clientY,
    }));
  });
}

/** Down -> move through the page points -> up, one pointer id. */
function dragStroke(
  harness: CanvasHarness,
  points: Array<{ pageX: number; pageY: number }>,
  options: { pointerType?: string; pointerId?: number } = {},
): void {
  firePointer(harness, 'pointerdown', { ...points[0], ...options });
  for (const point of points.slice(1)) {
    firePointer(harness, 'pointermove', { ...point, ...options });
  }
  firePointer(harness, 'pointerup', { ...points[points.length - 1], ...options });
}

// ---------------------------------------------------------------------------

describe('web InkCanvas eraser-drag parity (shared strokeShapeFor)', () => {
  it('a drag with the eraser tool still commits pen ink (native-arm parity)', () => {
    const harness = mountCanvas({ tool: 'eraser', color: '#000000' });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 300, pageY: 200 },
      { pageX: 500, pageY: 300 },
    ]);
    expect(harness.commits).toHaveLength(1);
    expect(harness.commits[0].tool).toBe('pen');
    expect(harness.commits[0].color).toBe('#000000');
  });

  it('an eraser tap erases instead of committing (deletion wired)', () => {
    const harness = mountCanvas({ tool: 'eraser', color: '#000000' });
    const tapPoint = { pageX: 200, pageY: 150 };
    firePointer(harness, 'pointerdown', tapPoint);
    // A tap: under TAP_MAX_MOVEMENT_PX of client movement.
    firePointer(harness, 'pointerup', { pageX: tapPoint.pageX + 1, pageY: tapPoint.pageY });
    expect(harness.deletes).toHaveLength(1);
    expect(harness.commits).toHaveLength(0);
  });

  it('an eraser tap without deletion wiring still resolves to a pen stroke (native parity)', () => {
    const harness = mountCanvas({ tool: 'eraser', color: '#000000', onDeleteStrokeAt: undefined });
    const tapPoint = { pageX: 200, pageY: 150 };
    firePointer(harness, 'pointerdown', tapPoint);
    firePointer(harness, 'pointerup', { pageX: tapPoint.pageX + 1, pageY: tapPoint.pageY });
    expect(harness.deletes).toHaveLength(0);
    expect(harness.commits).toHaveLength(1);
    expect(harness.commits[0].tool).toBe('pen');
  });
});

describe('web InkCanvas strokeSize prop', () => {
  it('a non-default strokeSize reaches the committed stroke', () => {
    const harness = mountCanvas({ color: '#204a6b', strokeSize: 11 });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 400, pageY: 300 },
    ]);
    expect(harness.commits).toHaveLength(1);
    expect(harness.commits[0].size).toBe(11);
  });

  it('the default stroke size applies when the prop is omitted', () => {
    const harness = mountCanvas({ color: '#204a6b' });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 400, pageY: 300 },
    ]);
    expect(harness.commits).toHaveLength(1);
    expect(harness.commits[0].size).toBe(6);
  });
});

describe('web InkCanvas palm rejection (mount-scoped policy)', () => {
  it('touch draws until a pen is seen, then is rejected; finger drawing lifts the guard live', () => {
    const harness = mountCanvas({ fingerDrawingEnabled: false });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 200, pageY: 150 },
    ], { pointerType: 'touch' });
    expect(harness.commits).toHaveLength(1);

    dragStroke(harness, [
      { pageX: 300, pageY: 100 },
      { pageX: 400, pageY: 150 },
    ], { pointerType: 'pen' });
    expect(harness.commits).toHaveLength(2);
    expect(harness.penSeenCount()).toBe(1);

    dragStroke(harness, [
      { pageX: 500, pageY: 100 },
      { pageX: 600, pageY: 150 },
    ], { pointerType: 'touch' });
    expect(harness.commits).toHaveLength(2);

    harness.rerender({ fingerDrawingEnabled: true });
    dragStroke(harness, [
      { pageX: 700, pageY: 100 },
      { pageX: 800, pageY: 150 },
    ], { pointerType: 'touch' });
    expect(harness.commits).toHaveLength(3);
  });

  it('a theme change after pen-seen does NOT re-arm touch drawing (mount-scoped policy)', () => {
    const harness = mountCanvas({
      fingerDrawingEnabled: false,
      theme: { pageBackground: '#FDF6E3' },
    });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 200, pageY: 150 },
    ], { pointerType: 'pen' });
    expect(harness.commits).toHaveLength(1);
    expect(harness.penSeenCount()).toBe(1);

    // Theme switch: the DOM effect re-mounts; the palm policy must survive.
    harness.rerender({ theme: { pageBackground: '#F1F5F9' } });

    dragStroke(harness, [
      { pageX: 500, pageY: 100 },
      { pageX: 600, pageY: 150 },
    ], { pointerType: 'touch' });
    expect(harness.commits).toHaveLength(1);

    dragStroke(harness, [
      { pageX: 700, pageY: 100 },
      { pageX: 800, pageY: 150 },
    ], { pointerType: 'pen' });
    expect(harness.commits).toHaveLength(2);
  });
});

describe('web InkCanvas disabled gating', () => {
  it('ignores every gesture while disabled, then captures when re-enabled', () => {
    const harness = mountCanvas({ disabled: true });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 400, pageY: 300 },
    ]);
    expect(harness.commits).toHaveLength(0);
    expect(harness.penSeenCount()).toBe(0);

    harness.rerender({ disabled: false });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 400, pageY: 300 },
    ]);
    expect(harness.commits).toHaveLength(1);
    expect(harness.penSeenCount()).toBe(0); // mouse pointer, not a pen
  });
});

describe('web InkCanvas letterbox drawable-area gate', () => {
  it('rejects a pointer-DOWN outside the fitted paper rect (native drawable-area parity)', () => {
    const harness = mountCanvas();
    // Down in the letterbox margin left of the paper sheet (client 10px is
    // left of FIT_OFFSET_X ~ 47px), then into the page: the whole gesture
    // must be ignored because the DOWN was outside the drawable area.
    dragStroke(harness, [
      { pageX: -50, pageY: 300 },
      { pageX: 200, pageY: 300 },
      { pageX: 400, pageY: 300 },
    ]);
    expect(harness.commits).toHaveLength(0);
  });

  it('accepts downs on the paper and keeps in-stroke moves clamped to the page', () => {
    const harness = mountCanvas();
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 1200, pageY: 900 },
      // Beyond the page edges: in-stroke moves clamp, the stroke commits.
      { pageX: INK_PAGE_WIDTH + 200, pageY: -100 },
    ]);
    expect(harness.commits).toHaveLength(1);
    const points = harness.commits[0].points;
    for (let index = 0; index < points.length; index += 3) {
      expect(points[index]).toBeGreaterThanOrEqual(0);
      expect(points[index]).toBeLessThanOrEqual(INK_PAGE_WIDTH);
      expect(points[index + 1]).toBeGreaterThanOrEqual(0);
      expect(points[index + 1]).toBeLessThanOrEqual(INK_PAGE_HEIGHT);
    }
  });
});

describe('web InkCanvas area-eraser commits', () => {
  it('commits the areaEraser tool with the themed page background at the eraser width', () => {
    const harness = mountCanvas({ tool: 'areaEraser', theme: { pageBackground: '#FDF6E3' } });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 400, pageY: 300 },
    ]);
    expect(harness.commits).toHaveLength(1);
    expect(harness.commits[0].tool).toBe('areaEraser');
    expect(harness.commits[0].color).toBe('#FDF6E3');
    expect(harness.commits[0].size).toBe(INK_AREA_ERASER_SIZE);
  });

  it('the unthemed eraser color is the neutral page background (never a white literal)', () => {
    const harness = mountCanvas({ tool: 'areaEraser' });
    dragStroke(harness, [
      { pageX: 100, pageY: 100 },
      { pageX: 400, pageY: 300 },
    ]);
    expect(harness.commits[0].color).toBe(INK_PAGE_BACKGROUND_DEFAULT);
    expect(INK_PAGE_BACKGROUND_DEFAULT).toBe('#FFFFFF');
  });
});

describe('web InkView replay', () => {
  const REPLAY_STROKE: InkStroke = {
    id: 'replay-1',
    tool: 'pen',
    color: '#204a6b',
    size: 6,
    points: [100, 100, 255, 700, 500, 128],
  };

  interface ViewHarness {
    root: Root;
    container: HTMLElement;
    host: HTMLElement;
    canvas: () => HTMLCanvasElement | null;
    rerender(pageData: InkPageData | null): void;
    unmount(): void;
  }

  function mountInkView(pageData: InkPageData | null): ViewHarness {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const renderProps = (next: InkPageData | null) => (
      <InkView pageData={next} testID="web-view" accessibilityLabel="ink replay" />
    );
    act(() => {
      root.render(renderProps(pageData));
    });
    const host = container.querySelector('[data-testid="web-view"]') as HTMLElement;
    if (!host) throw new Error('replay host did not mount');
    Object.defineProperty(host, 'clientWidth', { value: 400, configurable: true });
    const observer = resizeObservers[resizeObservers.length - 1];
    if (!observer) throw new Error('ResizeObserver was not observed');
    act(() => {
      observer.callback();
    });
    const canvas = () => host.querySelector('canvas');
    const harness: ViewHarness = {
      root,
      container,
      host,
      canvas,
      rerender(next: InkPageData | null) {
        act(() => {
          root.render(renderProps(next));
        });
      },
      unmount() {
        act(() => {
          root.unmount();
        });
        container.remove();
      },
    };
    mountedHarnesses.push(harness);
    return harness;
  }

  it('sizes the backing store to the width-driven page height and replays strokes', () => {
    const harness = mountInkView({ strokes: [REPLAY_STROKE] });
    const canvas = harness.canvas();
    expect(canvas).not.toBeNull();
    // devicePixelRatio is 1 in jsdom; height derives from the A4 ratio.
    expect(canvas!.width).toBe(400);
    expect(canvas!.height).toBe(Math.round(400 * (INK_PAGE_HEIGHT / INK_PAGE_WIDTH)));
    const clears = recording2d.clearRect.mock.calls.length;
    const fills = recording2d.fill.mock.calls.length;
    expect(clears).toBeGreaterThan(0);
    // The pen stroke replays through its perfect-freehand outline fill.
    expect(fills).toBeGreaterThan(0);
    harness.unmount();
  });

  it('redraws in place when pageData changes (no canvas remount)', () => {
    const harness = mountInkView({ strokes: [REPLAY_STROKE] });
    const before = harness.canvas();
    const clearsBefore = recording2d.clearRect.mock.calls.length;
    harness.rerender({ strokes: [REPLAY_STROKE, { ...REPLAY_STROKE, id: 'replay-2' }] });
    expect(harness.canvas()).toBe(before);
    expect(recording2d.clearRect.mock.calls.length).toBeGreaterThan(clearsBefore);
    harness.unmount();
  });

  it('removes the replay canvas on unmount', () => {
    const harness = mountInkView({ strokes: [REPLAY_STROKE] });
    expect(harness.canvas()).not.toBeNull();
    harness.unmount();
    expect(harness.canvas()).toBeNull();
  });
});
