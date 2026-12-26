// Requirements coverage: Android GLFBR capture arm.
/**
 * Android GLFBR capture-arm tests. The default jest platform is iOS, so this
 * suite flips Platform to android per describe and stubs
 * requireNativeComponent surgically so the lazy production resolver finds a
 * mock host component whose event props the tests drive directly
 * (onStrokeEnd / onInitResult / onLayout). Covers: the MotionEvent toolType
 * mapping, the shared end-of-gesture decision, arm selection + degrade flip
 * + the captureArm prop, px->dp->page commit conversion incl. decimation,
 * eraser tap rule, cancel discard, pen-seen from stroke-end toolType
 * (canceled pen strokes included), retention clearToken bumps, disabled
 * gating, and the ARGB packer's Int32 saturating-cast guard.
 */

import React from 'react';
import ReactTestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { Platform, PixelRatio } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  InkCanvas,
  PAGE_MARGIN_PX,
  motionEventToolTypeToPolicy,
  resolveStrokeGestureEnd,
} from '../ink';
import {
  AREA_ERASER_TOOL,
  DEFAULT_INK_STROKE_SIZE,
  INK_AREA_ERASER_SIZE,
  INK_PAGE_BACKGROUND_DEFAULT,
  INK_PAGE_HEIGHT,
  INK_PAGE_WIDTH,
  MOTION_EVENT_TOOL_ERASER,
  MOTION_EVENT_TOOL_FINGER,
  MOTION_EVENT_TOOL_MOUSE,
  MOTION_EVENT_TOOL_STYLUS,
  MOTION_EVENT_TOOL_UNKNOWN,
  PEN_TOOL,
  hexToPackedArgbInt,
} from '../../core/model';
import {
  MOUSE_POINTER_TYPE,
  PEN_POINTER_TYPE,
  TOUCH_POINTER_TYPE,
} from '../../core/palmRejection';
import type { InkStroke } from '../../core/model';
import * as strokeGeometry from '../../core/strokeGeometry';

/**
 * The mock native InkGlfbrView the production lazy resolver finds: a plain
 * component rendering a View with its props, so tests can find it by type
 * and drive its event props (onStrokeEnd / onInitResult) directly. The
 * `mock` prefix satisfies the babel-jest out-of-scope-variable rule for
 * jest.mock factories.
 */
/**
 * Renders a real host View (RNGH's NativeViewGestureHandler must obtain a
 * child view to attach); tests address the ELEMENT type for event props.
 * react-native is resolved lazily inside the component body so the
 * jest.mock factory scope stays clean.
 */
const mockInkGlfbrView = (props: Record<string, unknown>) => {
  const View = (jest.requireActual('react-native') as typeof import('react-native')).View;
  return <View testID="mock-ink-glfbr-view" {...props} />;
};

/**
 * Getter-preserving Proxy override of ONLY the requireNativeComponent
 * export: spreading the react-native module eagerly evaluates its lazy
 * getters and crashes on native-module-backed exports, and a plain property
 * assignment never reaches modules that captured the binding at import.
 * Every other export forwards to the real (jest-preset) implementation.
 */
jest.mock('react-native', () => {
  const actual = jest.requireActual('react-native');
  return new Proxy(actual, {
    get(target: Record<string | symbol, unknown>, property: string | symbol) {
      if (property === 'requireNativeComponent') {
        // Function-typed (not a named arrow type): babel-jest's hoist guard
        // rejects out-of-scope identifiers even inside type annotations.
        // babel-jest's jest.mock hoist guard rejects ANY out-of-scope identifier
        // appearing inside the factory, including in type annotations; params are
        // prefixed `mock` to satisfy the allowlist.
        const delegate = target.requireNativeComponent as (mockName: string) => unknown;
        return (mockName: string) => (mockName === 'InkGlfbrView' ? mockInkGlfbrView : delegate(mockName));
      }
      return target[property];
    },
  });
});

const CANVAS_TEST_ID = 'ink-screen-canvas-draw';
const GLFBR_ARM_TEST_ID = `${CANVAS_TEST_ID}-glfbr`;
const RNGH_ARM_TEST_ID = `${CANVAS_TEST_ID}-rngh`;

/** Deterministic capture box (dp): exactly the canonical page scale 1:1. */
const BOX_WIDTH_DP = INK_PAGE_WIDTH;
const BOX_HEIGHT_DP = INK_PAGE_HEIGHT;

/**
 * Host dims for the default 1:1 page-rect fit: page + the margin pair per
 * axis, so the fit scale is exactly 1 and every stroke fixture maps
 * dp == page units.
 */
const HOST_WIDTH_DP = INK_PAGE_WIDTH + 2 * PAGE_MARGIN_PX;
const HOST_HEIGHT_DP = INK_PAGE_HEIGHT + 2 * PAGE_MARGIN_PX;

/** Jest PixelRatio.get() is 2: raw px = dp * 2 in these fixtures. */
const PIXEL_RATIO = PixelRatio.get();

/**
 * Aspect-class hosts for the page-rect tests: the tablet is height-limited,
 * the phone width-limited. Expected values derive from the shared constants,
 * never re-typed literals.
 */
const TABLET_HOST = { width: 800, height: 1030 };
const TABLET_SCALE = (TABLET_HOST.height - 2 * PAGE_MARGIN_PX) / INK_PAGE_HEIGHT;
const PHONE_HOST = { width: 360 + 2 * PAGE_MARGIN_PX, height: 640 + 2 * PAGE_MARGIN_PX };
const PHONE_SCALE = (PHONE_HOST.width - 2 * PAGE_MARGIN_PX) / INK_PAGE_WIDTH;

interface CaptureHarness {
  renderer: ReactTestRenderer.ReactTestRenderer;
  commits: InkStroke[];
  eraseTaps: Array<{ x: number; y: number }>;
  penSeenCount: () => number;
  nativeInstance(): ReactTestInstance;
  fireStrokeEnd(dpiTriplets: number[], toolType: number, canceled?: boolean): void;
  rerender(props: Partial<InkCanvasHarnessProps>): void;
}

type InkCanvasHarnessProps = Parameters<typeof InkCanvas>[0];

function baseHarnessProps(): InkCanvasHarnessProps {
  return {
    pageData: null,
    onStrokeCommit: () => undefined,
    color: '#204a6b',
    fingerDrawingEnabled: false,
    testID: CANVAS_TEST_ID,
  };
}

function renderHarness(
  overrides: Partial<InkCanvasHarnessProps> = {},
  hostLayout: { width: number; height: number } = { width: HOST_WIDTH_DP, height: HOST_HEIGHT_DP },
): CaptureHarness {
  const props = { ...baseHarnessProps(), ...overrides };
  const commits: InkStroke[] = [];
  const eraseTaps: Array<{ x: number; y: number }> = [];
  let penSeenCount = 0;
  props.onStrokeCommit = (stroke) => commits.push(stroke);
  props.onDeleteStrokeAt = (x, y) => eraseTaps.push({ x, y });
  props.onPenSeen = () => {
    penSeenCount += 1;
  };

  let renderer!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <GestureHandlerRootView>
        <InkCanvas {...props} />
      </GestureHandlerRootView>
    );
  });

  const findNativeInstance = (): ReactTestInstance => {
    const matches = renderer.root.findAll((node) => node.type === mockInkGlfbrView);
    expect(matches.length).toBeGreaterThan(0);
    return matches[0];
  };

  // Drive the page-rect layout: the host measures first, then the drawable
  // page-rect view with the dims the fit computed. GLFBR arm only; the
  // RNGH-arm tests do not need a measured box. The default 1:1 host keeps
  // every stroke fixture in the exact 1:1 scale.
  const hostNode = renderer.root.find((node) => typeof node.props.onLayout === 'function');
  ReactTestRenderer.act(() => {
    hostNode.props.onLayout({ nativeEvent: { layout: hostLayout } });
  });
  const glfbrArmViews = renderer.root.findAllByProps({ testID: GLFBR_ARM_TEST_ID });
  if (glfbrArmViews.length > 0) {
    ReactTestRenderer.act(() => {
      glfbrArmViews[0].props.onLayout({
        nativeEvent: {
          layout: {
            width: glfbrArmViews[0].props.style.width,
            height: glfbrArmViews[0].props.style.height,
          },
        },
      });
    });
  }

  return {
    renderer,
    commits,
    eraseTaps,
    penSeenCount: () => penSeenCount,
    nativeInstance: findNativeInstance,
    fireStrokeEnd(dpiTriplets: number[], toolType: number, canceled = false) {
      const rawPx: number[] = [];
      for (let offset = 0; offset + 2 < dpiTriplets.length; offset += 3) {
        rawPx.push(dpiTriplets[offset] * PIXEL_RATIO, dpiTriplets[offset + 1] * PIXEL_RATIO, dpiTriplets[offset + 2]);
      }
      ReactTestRenderer.act(() => {
        findNativeInstance().props.onStrokeEnd({
          nativeEvent: { points: rawPx, toolType, canceled },
        });
      });
    },
    rerender(propsOverride: Partial<InkCanvasHarnessProps>) {
      ReactTestRenderer.act(() => {
        renderer.update(
          <GestureHandlerRootView>
            <InkCanvas {...props} {...propsOverride} />
          </GestureHandlerRootView>
        );
      });
    },
  };
}

describe('motionEventToolTypeToPolicy (MotionEvent toolType space)', () => {
  it('maps all five SDK constants (FINGER=1 must NOT read as pen)', () => {
    // FINGER=1 collides with RNGH STYLUS=1 in the other numeric space: this
    // mapping must send it to the touch arm.
    expect(motionEventToolTypeToPolicy(MOTION_EVENT_TOOL_STYLUS)).toBe(PEN_POINTER_TYPE);
    expect(motionEventToolTypeToPolicy(MOTION_EVENT_TOOL_MOUSE)).toBe(MOUSE_POINTER_TYPE);
    expect(motionEventToolTypeToPolicy(MOTION_EVENT_TOOL_FINGER)).toBe(TOUCH_POINTER_TYPE);
    expect(motionEventToolTypeToPolicy(MOTION_EVENT_TOOL_ERASER)).toBe(TOUCH_POINTER_TYPE);
    expect(motionEventToolTypeToPolicy(MOTION_EVENT_TOOL_UNKNOWN)).toBe(TOUCH_POINTER_TYPE);
  });
});

describe('resolveStrokeGestureEnd (shared decision, both arms)', () => {
  const baseInput = {
    pointerAccepted: true,
    canceled: false,
    gestureMovedDp: 50,
    endPageX: 100,
    endPageY: 100,
    pagePoints: [10, 10, 200, 40, 40, 200],
    commitShape: { tool: PEN_TOOL, color: '#204a6b', size: DEFAULT_INK_STROKE_SIZE },
    eraserActive: false,
    hasStrokeDeletion: true,
  };

  it('commits a moved stroke', () => {
    const resolution = resolveStrokeGestureEnd(baseInput);
    expect(resolution.kind).toBe('commit');
    if (resolution.kind === 'commit') {
      expect(resolution.stroke.points).toBe(baseInput.pagePoints);
      expect(resolution.stroke.tool).toBe('pen');
    }
  });

  it('erase tap: eraser active + tap movement + deletion wired', () => {
    const resolution = resolveStrokeGestureEnd({ ...baseInput, eraserActive: true, gestureMovedDp: 5 });
    expect(resolution).toEqual({ kind: 'eraseTap', pageX: 100, pageY: 100 });
  });

  it('a drag with the eraser active still commits (parity with the RNGH arm)', () => {
    const resolution = resolveStrokeGestureEnd({ ...baseInput, eraserActive: true, gestureMovedDp: 50 });
    expect(resolution.kind).toBe('commit');
  });

  it('discards canceled, rejected, and sub-triplet gestures', () => {
    expect(resolveStrokeGestureEnd({ ...baseInput, canceled: true }).kind).toBe('discard');
    expect(resolveStrokeGestureEnd({ ...baseInput, pointerAccepted: false }).kind).toBe('discard');
    expect(resolveStrokeGestureEnd({ ...baseInput, pagePoints: [] }).kind).toBe('discard');
  });
});

describe('hexToPackedArgbInt (Int32 saturating-cast guard)', () => {
  it('packs #RRGGBB opaque with | 0 (white packs to -1, never MAX_VALUE)', () => {
    // 0xffffffff as signed Int32 is -1; the unsigned form (4294967295)
    // saturates to Integer.MAX_VALUE on the Java narrowing cast and every
    // stroke paints white.
    expect(hexToPackedArgbInt('#ffffff')).toBe(-1);
    expect(hexToPackedArgbInt('#204a6b')).toBe(-14661013);
  });

  it('falls back to opaque black for non-#RRGGBB input', () => {
    expect(hexToPackedArgbInt('red')).toBe(0xff000000 | 0);
  });
});

describe('android platform (API 33)', () => {
  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true, writable: true });
    Object.defineProperty(Platform, 'Version', { value: 33, configurable: true, writable: true });
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true, writable: true });
    Object.defineProperty(Platform, 'Version', { value: undefined, configurable: true, writable: true });
  });

  it('mounts the GLFBR arm on API 29+ with the arm testID', () => {
    const harness = renderHarness();
    expect(harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID })).toBeDefined();
    expect(() => harness.renderer.root.findByProps({ testID: RNGH_ARM_TEST_ID })).toThrow();
    harness.renderer.unmount();
  });

  it('pins the RNGH arm when captureArm="rngh" even on eligible devices', () => {
    const harness = renderHarness({ captureArm: 'rngh' });
    expect(harness.renderer.root.findByProps({ testID: RNGH_ARM_TEST_ID })).toBeDefined();
    expect(() => harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID })).toThrow();
    harness.renderer.unmount();
  });

  it('sizes the native wet-layer surface exactly to the fitted page rect', () => {
    const harness = renderHarness();
    const arm = harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID });
    // Default 1:1 host: the drawable page rect IS the page at scale 1, so
    // the native surface covers the page exactly and nothing else.
    expect(arm.props.style.width).toBe(BOX_WIDTH_DP);
    expect(arm.props.style.height).toBe(BOX_HEIGHT_DP);
    harness.renderer.unmount();
  });

  it('shrinks the drawable surface to the page rect on a width-limited phone host', () => {
    const harness = renderHarness({}, PHONE_HOST);
    const arm = harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID });
    expect(arm.props.style.width).toBeCloseTo(PHONE_HOST.width - 2 * PAGE_MARGIN_PX, 6);
    expect(arm.props.style.height).toBeCloseTo(PHONE_SCALE * INK_PAGE_HEIGHT, 6);
    expect(arm.props.style.height).toBeLessThan(PHONE_HOST.height - 2 * PAGE_MARGIN_PX);
    act(() => { harness.renderer.unmount(); });
  });

  it('commits a stroke crossing the former phone Y-band without the clamp jump (live == committed)', () => {
    const harness = renderHarness({}, PHONE_HOST);
    const pageX = Math.round(100 / PHONE_SCALE);
    harness.fireStrokeEnd([100, 5, 255, 100, 30, 255, 100, 250, 255], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(1);
    expect(harness.commits[0].points).toEqual([
      pageX, Math.round(5 / PHONE_SCALE), 255,
      pageX, Math.round(30 / PHONE_SCALE), 255,
      pageX, Math.round(250 / PHONE_SCALE), 255,
    ]);
    expect(harness.commits[0].points[1]).toBeGreaterThan(0);
    act(() => { harness.renderer.unmount(); });
  });

  it('shrinks the drawable surface to the page rect on a height-limited tablet host', () => {
    const harness = renderHarness({}, TABLET_HOST);
    const arm = harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID });
    expect(arm.props.style.width).toBeCloseTo(INK_PAGE_WIDTH * TABLET_SCALE, 6);
    expect(arm.props.style.height).toBeCloseTo(TABLET_HOST.height - 2 * PAGE_MARGIN_PX, 6);
    expect(arm.props.style.width).toBeLessThan(TABLET_HOST.width - 2 * PAGE_MARGIN_PX);
    expect(harness.nativeInstance().props.strokeWidthDp).toBeCloseTo(DEFAULT_INK_STROKE_SIZE * TABLET_SCALE, 6);
    act(() => { harness.renderer.unmount(); });
  });

  it('commits a stroke crossing the former tablet X-band without the clamp jump (live == committed)', () => {
    const harness = renderHarness({}, TABLET_HOST);
    const pageX = Math.round(20 / TABLET_SCALE);
    const pageY = Math.round(500 / TABLET_SCALE);
    harness.fireStrokeEnd([20, 500, 255, 40, 500, 255, 100, 500, 255], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(1);
    expect(harness.commits[0].points).toEqual([
      pageX, pageY, 255,
      Math.round(40 / TABLET_SCALE), pageY, 255,
      Math.round(100 / TABLET_SCALE), pageY, 255,
    ]);
    expect(harness.commits[0].points[0]).toBeGreaterThan(0);
    act(() => { harness.renderer.unmount(); });
  });

  it('commits a native stroke-end through the shared px->dp->page conversion', () => {
    const harness = renderHarness();
    // dp == page units (scale 1:1 box): committed points equal the dp input
    // rounded + clamped, pressures quantized to 0-255.
    harness.fireStrokeEnd([100, 100, 1, 300, 240, 1], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(1);
    const committed = harness.commits[0];
    expect(committed.tool).toBe('pen');
    expect(committed.color).toBe('#204a6b');
    expect(committed.size).toBe(DEFAULT_INK_STROKE_SIZE);
    expect(committed.points).toEqual([100, 100, 255, 300, 240, 255]);
    harness.renderer.unmount();
  });

  it('decimates dense native samples but always keeps the final sample', () => {
    const harness = renderHarness();
    // Sub-min-distance samples (2 canonical units) drop; the final sample
    // stays exact so tap positions are never quantized away.
    harness.fireStrokeEnd(
      [100, 100, 1, 100.5, 100.4, 1, 101, 100.9, 1, 400, 320, 1],
      MOTION_EVENT_TOOL_STYLUS
    );
    expect(harness.commits.length).toBe(1);
    expect(harness.commits[0].points).toEqual([100, 100, 255, 400, 320, 255]);
    harness.renderer.unmount();
  });

  it('cancel discards without commit and bumps the retention clearToken', () => {
    const harness = renderHarness();
    const tokenBefore = harness.nativeInstance().props.clearToken;
    harness.fireStrokeEnd([100, 100, 1, 300, 240, 1], MOTION_EVENT_TOOL_STYLUS, true);
    expect(harness.commits.length).toBe(0);
    expect(harness.nativeInstance().props.clearToken).toBe(tokenBefore + 1);
    harness.renderer.unmount();
  });

  it('eraser tap reports the page point, never draws, and clears retention', () => {
    const harness = renderHarness({ tool: 'eraser' });
    const tokenBefore = harness.nativeInstance().props.clearToken;
    harness.fireStrokeEnd([100, 100, 1, 102, 101, 1], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(0);
    expect(harness.eraseTaps).toEqual([{ x: 102, y: 101 }]);
    expect(harness.nativeInstance().props.clearToken).toBe(tokenBefore + 1);
    harness.renderer.unmount();
  });

  it('discards every stroke while disabled and clears retention', () => {
    const harness = renderHarness({ disabled: true });
    const tokenBefore = harness.nativeInstance().props.clearToken;
    harness.fireStrokeEnd([100, 100, 1, 300, 240, 1], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(0);
    expect(harness.nativeInstance().props.clearToken).toBe(tokenBefore + 1);
    harness.renderer.unmount();
  });

  it('drops touch capture on the overlay while disabled so no wet ink renders, and restores it when re-enabled', () => {
    const harness = renderHarness({ disabled: true });
    const findOverlays = (pointerEvents: string) => harness.renderer.root.findAll(
      (node) => node.props.pointerEvents === pointerEvents,
    );
    // The overlay is the only view in the canvas that sets pointerEvents.
    expect(findOverlays('none').length).toBeGreaterThan(0);
    expect(findOverlays('auto')).toHaveLength(0);
    // The gate flips on the same render the prop changes.
    harness.rerender({ disabled: false });
    expect(findOverlays('auto').length).toBeGreaterThan(0);
    expect(findOverlays('none')).toHaveLength(0);
    harness.renderer.unmount();
  });

  it('pen-seen fires once from the stroke-end toolType, canceled pen strokes included', () => {
    const harness = renderHarness();
    harness.fireStrokeEnd([100, 100, 1, 300, 240, 1], MOTION_EVENT_TOOL_STYLUS, true);
    expect(harness.penSeenCount()).toBe(1);
    harness.fireStrokeEnd([120, 100, 1, 300, 240, 1], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.penSeenCount()).toBe(1);
    harness.renderer.unmount();
  });

  it('a finger after pen-seen is rejected (commit-time JS policy) and clears retention', () => {
    const harness = renderHarness();
    harness.fireStrokeEnd([100, 100, 1, 300, 240, 1], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(1);
    const tokenBefore = harness.nativeInstance().props.clearToken;
    harness.fireStrokeEnd([200, 200, 1, 400, 340, 1], MOTION_EVENT_TOOL_FINGER);
    expect(harness.commits.length).toBe(1);
    expect(harness.nativeInstance().props.clearToken).toBe(tokenBefore + 1);
    harness.renderer.unmount();
  });

  it('retention clearToken bumps on any pageData change', () => {
    const harness = renderHarness();
    const tokenBefore = harness.nativeInstance().props.clearToken;
    harness.rerender({ pageData: { strokes: [] } });
    expect(harness.nativeInstance().props.clearToken).toBe(tokenBefore + 1);
    harness.renderer.unmount();
  });

  it('keeps existing stroke geometry and retention on unrelated renders', () => {
    const first: InkStroke = {
      id: 'first', tool: PEN_TOOL, color: '#204a6b', size: DEFAULT_INK_STROKE_SIZE,
      points: [100, 100, 255, 400, 300, 200],
    };
    const second: InkStroke = { ...first, id: 'second' };
    const strokes = [first];
    const renderSpy = jest.spyOn(strokeGeometry, 'strokeToRender');
    try {
      const harness = renderHarness({ pageData: { strokes } });
      const callsAfterMount = renderSpy.mock.calls.length;
      const tokenBefore = harness.nativeInstance().props.clearToken;

      harness.rerender({ pageData: { strokes }, color: '#305a7b' });
      expect(renderSpy).toHaveBeenCalledTimes(callsAfterMount);
      expect(harness.nativeInstance().props.clearToken).toBe(tokenBefore);

      harness.rerender({ pageData: { strokes: [first, second] } });
      expect(renderSpy).toHaveBeenCalledTimes(callsAfterMount + 1);
      expect(harness.nativeInstance().props.clearToken).toBe(tokenBefore + 1);
      harness.renderer.unmount();
    } finally {
      renderSpy.mockRestore();
    }
  });

  it('degrades to the RNGH arm when the renderer reports init failure', () => {
    const harness = renderHarness();
    ReactTestRenderer.act(() => {
      harness.nativeInstance().props.onInitResult({ nativeEvent: { ok: false } });
    });
    expect(harness.renderer.root.findByProps({ testID: RNGH_ARM_TEST_ID })).toBeDefined();
    expect(() => harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID })).toThrow();
    harness.renderer.unmount();
  });

  it('commits area-eraser strokes with the themed eraser color and wide live props', () => {
    const harness = renderHarness({ tool: 'areaEraser' });
    const native = harness.nativeInstance();
    // Live layer: the eraser's page-background color (packed Int32) and its
    // wide square brush at scale 1:1 ride the native props (quad path
    // natively). Unthemed, the eraser color is the neutral default.
    expect(native.props.colorInt).toBe(hexToPackedArgbInt(INK_PAGE_BACKGROUND_DEFAULT));
    expect(native.props.strokeWidthDp).toBe(INK_AREA_ERASER_SIZE);
    harness.fireStrokeEnd([100, 100, 1, 400, 320, 1], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(1);
    expect(harness.commits[0].tool).toBe(AREA_ERASER_TOOL);
    expect(harness.commits[0].color).toBe(INK_PAGE_BACKGROUND_DEFAULT);
    expect(harness.commits[0].size).toBe(INK_AREA_ERASER_SIZE);
    harness.renderer.unmount();
  });

  it('area-eraser live props follow an INJECTED theme page background', () => {
    const harness = renderHarness({ tool: 'areaEraser', theme: { pageBackground: '#FDF6E3' } });
    expect(harness.nativeInstance().props.colorInt).toBe(hexToPackedArgbInt('#FDF6E3'));
    harness.renderer.unmount();
  });

  it('pen live props keep the pen constants when the area eraser is off', () => {
    const harness = renderHarness();
    expect(harness.nativeInstance().props.colorInt).toBe(hexToPackedArgbInt('#204a6b'));
    expect(harness.nativeInstance().props.strokeWidthDp).toBe(DEFAULT_INK_STROKE_SIZE);
    harness.renderer.unmount();
  });

  it('threads strokeSize into the live wet-ink width and the committed stroke', () => {
    // 1:1 fit host: dp width == canonical size.
    const harness = renderHarness({ strokeSize: 11 });
    expect(harness.nativeInstance().props.strokeWidthDp).toBe(11);
    harness.fireStrokeEnd([100, 100, 1, 400, 320, 1], MOTION_EVENT_TOOL_STYLUS);
    expect(harness.commits.length).toBe(1);
    expect(harness.commits[0].size).toBe(11);
    harness.renderer.unmount();
  });

  it('strokeSize never changes the area-eraser brush width', () => {
    const harness = renderHarness({ tool: 'areaEraser', strokeSize: 11 });
    expect(harness.nativeInstance().props.strokeWidthDp).toBe(INK_AREA_ERASER_SIZE);
    harness.renderer.unmount();
  });
});

describe('android platform (API 28)', () => {
  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true, writable: true });
    Object.defineProperty(Platform, 'Version', { value: 28, configurable: true, writable: true });
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true, writable: true });
    Object.defineProperty(Platform, 'Version', { value: undefined, configurable: true, writable: true });
  });

  it('never mounts the native view below API 29 (synchronous gate)', () => {
    const harness = renderHarness();
    expect(harness.renderer.root.findByProps({ testID: RNGH_ARM_TEST_ID })).toBeDefined();
    expect(() => harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID })).toThrow();
    harness.renderer.unmount();
  });

  it('captureArm="glfbr" below API 29 still falls back to the RNGH arm', () => {
    const harness = renderHarness({ captureArm: 'glfbr' });
    expect(harness.renderer.root.findByProps({ testID: RNGH_ARM_TEST_ID })).toBeDefined();
    expect(() => harness.renderer.root.findByProps({ testID: GLFBR_ARM_TEST_ID })).toThrow();
    harness.renderer.unmount();
  });
});
