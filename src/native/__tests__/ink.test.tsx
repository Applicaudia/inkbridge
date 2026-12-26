// Requirements coverage: capture canvas + replay view.
/**
 * Native ink tests through the native seam (react-native-svg jest stubs in
 * jest/mocks; react-native-gesture-handler jestSetup registered in
 * jest/jest.config.cjs). Covers: deterministic stroke replay (InkView), the
 * InkCanvas render surface (committed outline Paths behind the gesture
 * detector, no live path until a gesture starts), the NATIVE numeric
 * pointerType -> palm-policy mapping (native emits OTHER=3 and never KEY, so
 * all five native values are pinned, not the TS enum), pen-seen, the
 * page-rect fit transform, disabled gating, and the themed eraser color.
 * Host-element queries use findAll by element type because the stub
 * components and their host elements carry identical props.
 */

import React from 'react';
import ReactTestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { GestureHandlerRootView, PointerType, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import type { PanGesture } from 'react-native-gesture-handler';
import {
  InkCanvas,
  InkVisionCaptureHost,
  InkView,
  PAN_GESTURE_TEST_ID,
  PAGE_MARGIN_PX,
  captureHostTheme,
  nativePointerTypeToPolicy,
  pageRectScaleForHost,
  renderInkPageToPng,
} from '../ink';
import {
  AREA_ERASER_TOOL,
  INK_AREA_ERASER_SIZE,
  INK_PAGE_BACKGROUND_DEFAULT,
  INK_PAGE_HEIGHT,
  INK_PAGE_WIDTH,
  type InkPageData,
  type InkStroke,
} from '../../core/model';
import {
  DEFAULT_RENDER_MAX_HEIGHT_PX,
  inkPageRenderSize,
  type InkRenderErrorReason,
} from '../../core/seam';
import { captureRef } from 'react-native-view-shot';
import { resetSoftViolationHandler, setSoftViolationHandler } from '../../core/contracts';
import {
  MOUSE_POINTER_TYPE,
  PEN_POINTER_TYPE,
  TOUCH_POINTER_TYPE,
} from '../../core/palmRejection';
import { strokeToOutlineD } from '../../core/strokeGeometry';

const STROKE = {
  id: 'stroke-1',
  tool: 'pen' as const,
  color: '#204a6b',
  size: 6,
  points: [100, 100, 255, 400, 300, 200, 700, 500, 128],
};

const PAGE_DATA: InkPageData = { strokes: [STROKE] };
const EXPECTED_VIEWBOX = `0 0 ${INK_PAGE_WIDTH} ${INK_PAGE_HEIGHT}`;

function renderInk(element: React.ReactElement): ReactTestRenderer.ReactTestRenderer {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(element);
  });
  return renderer;
}

function hostPaths(renderer: ReactTestRenderer.ReactTestRenderer): ReactTestInstance[] {
  return renderer.root.findAll((node) => (node.type as unknown as string) === 'Path');
}

function hostSvgs(renderer: ReactTestRenderer.ReactTestRenderer): ReactTestInstance[] {
  return renderer.root.findAll((node) => (node.type as unknown as string) === 'Svg');
}

const CANVAS_TEST_ID = 'ink-screen-canvas-draw';
const RNGH_ARM_TEST_ID = `${CANVAS_TEST_ID}-rngh`;

/**
 * Page-rect layout drivers: onLayout does not fire on its own in jest, so
 * tests drive the host measurement first, then the drawable page-rect view
 * with the dims the fit computed (what Yoga reports for the styled size).
 */
function fireHostLayout(
  renderer: ReactTestRenderer.ReactTestRenderer,
  hostLayout: { width: number; height: number },
): void {
  const host = renderer.root.find((node) => typeof node.props.onLayout === 'function');
  act(() => {
    host.props.onLayout({ nativeEvent: { layout: hostLayout } });
  });
}

function firePageRectLayout(renderer: ReactTestRenderer.ReactTestRenderer, armTestId: string): void {
  const pageRect = renderer.root.find((node) => node.props.testID === armTestId);
  act(() => {
    pageRect.props.onLayout({
      nativeEvent: { layout: { width: pageRect.props.style.width, height: pageRect.props.style.height } },
    });
  });
}

function fireRnghPageRectLayouts(
  renderer: ReactTestRenderer.ReactTestRenderer,
  hostLayout: { width: number; height: number },
): void {
  fireHostLayout(renderer, hostLayout);
  firePageRectLayout(renderer, RNGH_ARM_TEST_ID);
}

describe('native InkView replay', () => {
  it('renders one outline path per stroke scaled by the canonical viewBox', () => {
    const renderer = renderInk(<InkView pageData={PAGE_DATA} testID="ink-view" />);
    const svgs = hostSvgs(renderer);
    expect(svgs).toHaveLength(1);
    const svg = svgs[0];
    expect(svg.props.viewBox).toBe(EXPECTED_VIEWBOX);
    expect(svg.props.preserveAspectRatio).toBe('xMidYMid meet');
    // testID + a11y land on the host View wrapping the Svg (match the host
    // node, not the component node that also carries the testID prop).
    const host = renderer.root.find(
      (node) => node.props.testID === 'ink-view' && node.props.accessibilityRole === 'image',
    );
    expect(host.props.accessible).toBe(true);
    const paths = hostPaths(renderer);
    expect(paths).toHaveLength(1);
    expect(paths[0].props.d).toBe(strokeToOutlineD(STROKE));
    expect(paths[0].props.fill).toBe(STROKE.color);
    // The page background Rect carries the themed page background.
    const rects = renderer.root.findAll((node) => (node.type as unknown as string) === 'Rect');
    expect(rects).toHaveLength(1);
    expect(rects[0].props.fill).toBe('#FFFFFF');
  });

  it('renders only the page background for an empty page', () => {
    const renderer = renderInk(<InkView pageData={null} />);
    expect(hostPaths(renderer)).toHaveLength(0);
    const rects = renderer.root.findAll((node) => (node.type as unknown as string) === 'Rect');
    expect(rects).toHaveLength(1);
  });

  it('renders an image role with an optional label (a11y)', () => {
    const renderer = renderInk(<InkView pageData={PAGE_DATA} accessibilityLabel="Stored sketch" />);
    const host = renderer.root.find((node) => node.props.accessibilityRole === 'image');
    expect(host.props.accessible).toBe(true);
    expect(host.props.accessibilityLabel).toBe('Stored sketch');
  });
});

describe('native InkCanvas capture surface', () => {
  it('renders committed strokes as filled outline paths inside the canvas host', () => {
    const renderer = renderInk(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <InkCanvas
          pageData={PAGE_DATA}
          onStrokeCommit={() => undefined}
          color="#000000"
          fingerDrawingEnabled={false}
          accessibilityLabel="Sketch canvas"
          testID="ink-screen-canvas-draw"
        />
      </GestureHandlerRootView>,
    );
    // The committed stroke replays from its outline (same replay geometry as
    // InkView), and the a11y/testID seam props land on the gesture host.
    const paths = hostPaths(renderer);
    expect(paths).toHaveLength(1);
    expect(paths[0].props.d).toBe(strokeToOutlineD(STROKE));
    expect(paths[0].props.fill).toBe(STROKE.color);
    // GestureDetector mirrors the testID onto its internal handler wrapper,
    // so match on the seam props of HOST nodes (the component node also
    // carries the props) rather than a unique node count.
    const hosts = renderer.root.findAll(
      (node) => node.props.testID === 'ink-screen-canvas-draw' && node.props.accessibilityRole === 'image',
    );
    expect(hosts.length).toBeGreaterThanOrEqual(1);
    for (const host of hosts) {
      expect(host.props.accessibilityLabel).toBe('Sketch canvas');
      // A11y: the capture host ALWAYS renders an image role.
      expect(host.props.accessible).toBe(true);
    }
  });

  it('renders the page with no live path before any gesture', () => {
    const renderer = renderInk(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <InkCanvas
          pageData={null}
          onStrokeCommit={() => undefined}
          color="#000000"
          fingerDrawingEnabled={false}
        />
      </GestureHandlerRootView>,
    );
    expect(hostPaths(renderer)).toHaveLength(0);
  });

  it('reports the stroke count through onStrokeCountChange', () => {
    const onStrokeCountChange = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={() => undefined}
            onStrokeCountChange={onStrokeCountChange}
            color="#000000"
            fingerDrawingEnabled={false}
          />
        </GestureHandlerRootView>,
      );
    });
    expect(onStrokeCountChange).toHaveBeenCalledWith(0);
    act(() => {
      renderer.update(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={PAGE_DATA}
            onStrokeCommit={() => undefined}
            onStrokeCountChange={onStrokeCountChange}
            color="#000000"
            fingerDrawingEnabled={false}
          />
        </GestureHandlerRootView>,
      );
    });
    expect(onStrokeCountChange).toHaveBeenLastCalledWith(1);
    renderer.unmount();
  });
});

describe('native pointerType to palm-policy mapping', () => {
  // Native values 0-3 (not the package TS enum): native emits OTHER=3 and
  // never KEY. Stylus is pen, mouse is mouse; touch, OTHER, and any
  // unrecognized value ride the touch arm. Assertions use the shared policy
  // -string constants, never re-typed literals.
  it('maps touch to the touch arm', () => {
    expect(nativePointerTypeToPolicy(0)).toBe(TOUCH_POINTER_TYPE);
  });

  it('maps stylus to pen', () => {
    expect(nativePointerTypeToPolicy(1)).toBe(PEN_POINTER_TYPE);
  });

  it('maps mouse to mouse', () => {
    expect(nativePointerTypeToPolicy(2)).toBe(MOUSE_POINTER_TYPE);
  });

  it('maps native OTHER to the touch arm', () => {
    expect(nativePointerTypeToPolicy(3)).toBe(TOUCH_POINTER_TYPE);
  });

  it('maps the TS-enum OTHER arm to the touch arm', () => {
    expect(nativePointerTypeToPolicy(4)).toBe(TOUCH_POINTER_TYPE);
  });
});

// Pen-seen seam signal: the canvas fires onPenSeen once per mounted session
// when a stylus gesture passes palm rejection; touch input never fires it.
// Drives the real Gesture.Pan through RNGH's jest-utils (gesture test id
// registered in test environments only).
describe('native InkCanvas pen-seen signal', () => {
  // Capture-host dims for the page-rect layout.
  const HOST_LAYOUT = { width: 800, height: 1030 };

  function renderCanvas(onPenSeen: () => void): ReactTestRenderer.ReactTestRenderer {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={() => undefined}
            onPenSeen={onPenSeen}
            color="#000000"
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    return renderer;
  }

  function firePanGesture(pointerType: PointerType): void {
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType, x: 10, y: 10 },
        { state: State.ACTIVE, pointerType, x: 40, y: 40 },
        { state: State.END, pointerType, x: 80, y: 80 },
      ]);
    });
  }

  it('fires onPenSeen once for repeated pen strokes', () => {
    const onPenSeen = jest.fn();
    renderCanvas(onPenSeen);
    firePanGesture(PointerType.STYLUS);
    firePanGesture(PointerType.STYLUS);
    expect(onPenSeen).toHaveBeenCalledTimes(1);
  });

  it('does not fire onPenSeen for touch-only input', () => {
    const onPenSeen = jest.fn();
    renderCanvas(onPenSeen);
    firePanGesture(PointerType.TOUCH);
    firePanGesture(PointerType.TOUCH);
    expect(onPenSeen).not.toHaveBeenCalled();
  });
});

// Offset regression: RNGH reports event.x/y relative to the DEEPEST touched
// view (the drawable page-rect box), so the fit transform must be measured on
// that box.
describe('native InkCanvas page-rect-measured fit transform (offset regression)', () => {
  // Height-limited capture host (tablet class): the host height minus the
  // page margin pair binds the fit, so the drawable box is the page rect.
  const HOST_LAYOUT = { width: 800, height: 1030 };
  const EXPECTED_SCALE = (HOST_LAYOUT.height - 2 * PAGE_MARGIN_PX) / INK_PAGE_HEIGHT;

  it('commits pen points through the fit of the page-rect drawable box', () => {
    const onStrokeCommit = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={onStrokeCommit}
            color="#000000"
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 150 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 300, y: 200 },
      ]);
    });
    expect(onStrokeCommit).toHaveBeenCalledTimes(1);
    const stroke = onStrokeCommit.mock.calls[0][0] as InkStroke;

    // Expected page point through the page-rect fit: the same math the Svg
    // meet-render applies to the same box. The stroke's first point is the
    // first ACTIVE sample (RNGH fires onStart at ACTIVE, not BEGAN), so
    // anchor there. The drawable box IS the page rect, so the letterbox
    // offsets are 0 and the pen maps 1:1 onto the page.
    const anchorX = 200;
    const anchorY = 150;
    expect(stroke.points[0]).toBe(Math.round(anchorX / EXPECTED_SCALE));
    expect(stroke.points[1]).toBe(Math.round(anchorY / EXPECTED_SCALE));

    // Inverse check: the committed page point renders back onto the pen.
    expect(Math.abs(stroke.points[0] * EXPECTED_SCALE - anchorX)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(stroke.points[1] * EXPECTED_SCALE - anchorY)).toBeLessThanOrEqual(0.5);
  });

  it('carries the default color and stroke size when the props are omitted', () => {
    const onStrokeCommit = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={onStrokeCommit} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 150 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 300, y: 200 },
      ]);
    });
    const stroke = onStrokeCommit.mock.calls[0][0] as InkStroke;
    // Omitted props fall back to the documented lib defaults.
    expect(stroke.color).toBe('#1A1A1A');
    expect(stroke.size).toBe(6);
  });

  it('discards every gesture while disabled (replay-only mode)', () => {
    const onStrokeCommit = jest.fn();
    const onDeleteStrokeAt = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={onStrokeCommit}
            onDeleteStrokeAt={onDeleteStrokeAt}
            tool="eraser"
            disabled={true}
            color="#000000"
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 150 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 300, y: 200 },
      ]);
    });
    expect(onStrokeCommit).not.toHaveBeenCalled();
    expect(onDeleteStrokeAt).not.toHaveBeenCalled();
    renderer.unmount();
  });
});

// Page-rect drawable box: the capture host keeps the SAME min() meet fit,
// but the drawable inner box is sized to EXACTLY the fitted page rect
// (centered), so the former letterbox bands stop being drawable and the
// commit-time clamp never engages.
describe('native InkCanvas page-rect drawable box (both aspect classes)', () => {
  const TABLET_HOST = { width: 800, height: 1030 };
  const TABLET_SCALE = (TABLET_HOST.height - 2 * PAGE_MARGIN_PX) / INK_PAGE_HEIGHT;
  const PHONE_HOST = { width: 360 + 2 * PAGE_MARGIN_PX, height: 640 + 2 * PAGE_MARGIN_PX };
  const PHONE_SCALE = (PHONE_HOST.width - 2 * PAGE_MARGIN_PX) / INK_PAGE_WIDTH;

  it('computes the page-rect fit for both aspect classes and rejects degenerate hosts', () => {
    expect(pageRectScaleForHost(TABLET_HOST.width, TABLET_HOST.height)).toBeCloseTo(TABLET_SCALE, 12);
    expect(pageRectScaleForHost(PHONE_HOST.width, PHONE_HOST.height)).toBeCloseTo(PHONE_SCALE, 12);
    expect(pageRectScaleForHost(0, TABLET_HOST.height)).toBeNull();
    expect(pageRectScaleForHost(2 * PAGE_MARGIN_PX - 1, TABLET_HOST.height)).toBeNull();
    expect(pageRectScaleForHost(-5, TABLET_HOST.height)).toBeNull();
  });

  it('sizes the drawable box to the page rect on a height-limited tablet host', () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={() => undefined} color="#000000" fingerDrawingEnabled={false} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireHostLayout(renderer, TABLET_HOST);
    const pageRect = renderer.root.find((node) => node.props.testID === RNGH_ARM_TEST_ID);
    expect(pageRect.props.style.width).toBeCloseTo(INK_PAGE_WIDTH * TABLET_SCALE, 6);
    expect(pageRect.props.style.height).toBeCloseTo(TABLET_HOST.height - 2 * PAGE_MARGIN_PX, 6);
    act(() => { renderer.unmount(); });
  });

  it('sizes the drawable box to the page rect on a width-limited phone host', () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={() => undefined} color="#000000" fingerDrawingEnabled={false} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireHostLayout(renderer, PHONE_HOST);
    const pageRect = renderer.root.find((node) => node.props.testID === RNGH_ARM_TEST_ID);
    expect(pageRect.props.style.width).toBeCloseTo(PHONE_HOST.width - 2 * PAGE_MARGIN_PX, 6);
    expect(pageRect.props.style.height).toBeCloseTo(PHONE_SCALE * INK_PAGE_HEIGHT, 6);
    act(() => { renderer.unmount(); });
  });

  it('renders no drawable surface for a degenerate host and never commits', () => {
    const onStrokeCommit = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={onStrokeCommit} color="#000000" fingerDrawingEnabled={false} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireHostLayout(renderer, { width: 0, height: 0 });
    const pageRect = renderer.root.find((node) => node.props.testID === RNGH_ARM_TEST_ID);
    expect(pageRect.props.style).toBeNull();
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 10, y: 10 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 40, y: 40 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 80, y: 80 },
      ]);
    });
    expect(onStrokeCommit).not.toHaveBeenCalled();
    act(() => { renderer.unmount(); });
  });

  it('drops the transform on host resize until the page rect re-measures (no stale-scale commit)', () => {
    const onStrokeCommit = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={onStrokeCommit} color="#000000" fingerDrawingEnabled={false} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, TABLET_HOST);
    // Host RESIZE (tablet -> phone) with a stroke-end in the SAME React
    // batch: the reset must clear the transform SYNCHRONOUSLY, so the stroke
    // cannot commit against the old tablet scale.
    act(() => {
      fireHostLayout(renderer, PHONE_HOST);
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 150 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 300, y: 200 },
      ]);
    });
    expect(onStrokeCommit).not.toHaveBeenCalled();
    // The page rect re-measures at the phone scale: commits resume there.
    firePageRectLayout(renderer, RNGH_ARM_TEST_ID);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 150 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 300, y: 200 },
      ]);
    });
    expect(onStrokeCommit).toHaveBeenCalledTimes(1);
    const stroke = onStrokeCommit.mock.calls[0][0] as InkStroke;
    expect(stroke.points[0]).toBe(Math.round(200 / PHONE_SCALE));
    // Host shrink to DEGENERATE: the drawable style goes null and the
    // transform stays dropped: still no commit.
    fireHostLayout(renderer, { width: 0, height: 0 });
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 10, y: 10 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 40, y: 40 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 80, y: 80 },
      ]);
    });
    expect(onStrokeCommit).toHaveBeenCalledTimes(1);
    act(() => { renderer.unmount(); });
  });

  it('keeps the measured transform through a position-only host layout (same size)', () => {
    const onStrokeCommit = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={onStrokeCommit} color="#000000" fingerDrawingEnabled={false} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, TABLET_HOST);
    // RN fires onLayout for POSITION-ONLY host moves with identical
    // width/height. The inner page rect keeps its frame inside the host, so
    // its onLayout never re-fires: resetting the transform here would leave
    // a silently dead canvas until an actual resize.
    fireHostLayout(renderer, TABLET_HOST);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 150 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 300, y: 200 },
      ]);
    });
    // The stroke still commits through the SURVIVING tablet-fit transform.
    expect(onStrokeCommit).toHaveBeenCalledTimes(1);
    const stroke = onStrokeCommit.mock.calls[0][0] as InkStroke;
    expect(stroke.points[0]).toBe(Math.round(200 / TABLET_SCALE));
    act(() => { renderer.unmount(); });
  });

  it('commits strokes crossing the former tablet X-band without the clamp jump', () => {
    const onStrokeCommit = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={onStrokeCommit} color="#000000" fingerDrawingEnabled={false} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, TABLET_HOST);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 5, y: 500 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 20, y: 500 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 100, y: 500 },
      ]);
    });
    expect(onStrokeCommit).toHaveBeenCalledTimes(1);
    const stroke = onStrokeCommit.mock.calls[0][0] as InkStroke;
    expect(stroke.points[0]).toBe(Math.round(20 / TABLET_SCALE));
    expect(stroke.points[0]).toBeGreaterThan(0);
    expect(Math.abs(stroke.points[0] * TABLET_SCALE - 20)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(stroke.points[1] * TABLET_SCALE - 500)).toBeLessThanOrEqual(0.5);
    act(() => { renderer.unmount(); });
  });

  it('commits strokes crossing the former phone Y-band without the clamp jump', () => {
    const onStrokeCommit = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas pageData={null} onStrokeCommit={onStrokeCommit} color="#000000" fingerDrawingEnabled={false} testID={CANVAS_TEST_ID} />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, PHONE_HOST);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 5 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 100, y: 30 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 100, y: 250 },
      ]);
    });
    expect(onStrokeCommit).toHaveBeenCalledTimes(1);
    const stroke = onStrokeCommit.mock.calls[0][0] as InkStroke;
    expect(stroke.points[1]).toBe(Math.round(30 / PHONE_SCALE));
    expect(stroke.points[1]).toBeGreaterThan(0);
    expect(Math.abs(stroke.points[0] * PHONE_SCALE - 100)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(stroke.points[1] * PHONE_SCALE - 30)).toBeLessThanOrEqual(0.5);
    act(() => { renderer.unmount(); });
  });
});

// The capture host's InkView theme derivation: the requested capture
// background overrides the themed page background so the rendered page (an
// opaque SVG page rect) carries it (web render parity).
describe('captureHostTheme (capture background override)', () => {
  it('overrides the page background with the requested capture background', () => {
    expect(captureHostTheme({ pageBackground: '#F1F5F9' }, '#FDF6E3'))
      .toEqual({ pageBackground: '#FDF6E3' });
    expect(captureHostTheme(undefined, '#FDF6E3')).toEqual({ pageBackground: '#FDF6E3' });
  });

  it('keeps the host theme when no background was requested', () => {
    const theme = { pageBackground: '#F1F5F9' };
    expect(captureHostTheme(theme, null)).toBe(theme);
    expect(captureHostTheme(theme, undefined)).toBe(theme);
    expect(captureHostTheme(undefined, null)).toBeUndefined();
  });
});

// Native ink-page-to-PNG render through the seam with react-native-view-shot
// mocked (the real package needs the native snapshot renderer). Covers the
// typed error paths and the capture orchestration contract.
describe('native renderInkPageToPng (vision path)', () => {
  const REASON_CAPTURE_FAILED: InkRenderErrorReason = 'capture_failed';
  const REASON_EMPTY_PAGE: InkRenderErrorReason = 'empty_page';

  const CAPTURE_BASE64 = 'QUJD';

  let mountedRenderers: ReactTestRenderer.ReactTestRenderer[] = [];

  afterEach(() => {
    for (const renderer of mountedRenderers) {
      ReactTestRenderer.act(() => {
        renderer.unmount();
      });
    }
    mountedRenderers = [];
    jest.clearAllMocks();
  });

  function renderCaptureHost(theme?: Parameters<typeof InkVisionCaptureHost>[0]['theme']): ReactTestRenderer.ReactTestRenderer {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkVisionCaptureHost theme={theme} />
        </GestureHandlerRootView>,
      );
    });
    mountedRenderers.push(renderer);
    return renderer;
  }

  it('applies options.background to the rendered page (the opaque page rect hides the captureRef background)', async () => {
    renderCaptureHost();
    (captureRef as jest.Mock).mockResolvedValueOnce(CAPTURE_BASE64);

    await ReactTestRenderer.act(async () => {
      await renderInkPageToPng([STROKE], { background: '#FDF6E3' });
    });

    // captureRef carries the background for capture formats that honor
    // transparency; the host's InkView page rect paints it too, derived
    // through captureHostTheme (pinned below — the mid-capture host paint
    // itself is not observable under react-test-renderer act batching).
    expect(captureRef).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ backgroundColor: '#FDF6E3' }),
    );
  });

  it('keeps the themed page background when no options.background is requested', async () => {
    const host = renderCaptureHost({ pageBackground: '#FDF6E3' });
    (captureRef as jest.Mock).mockResolvedValueOnce(CAPTURE_BASE64);

    await ReactTestRenderer.act(async () => {
      await renderInkPageToPng([STROKE]);
    });

    const rects = host.root.findAll((node) => (node.type as unknown as string) === 'Rect');
    expect(rects.length).toBeGreaterThan(0);
    expect(rects[0].props.fill).toBe('#FDF6E3');
  });

  it('soft-checks a second host mounting instead of silently stealing the singleton capture slot', () => {
    renderCaptureHost();
    const violations: string[] = [];
    setSoftViolationHandler((violation) => violations.push(violation.message));
    try {
      renderCaptureHost();
    } finally {
      resetSoftViolationHandler();
    }
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('InkVisionCaptureHost');
  });

  it('rejects zero strokes with empty_page', async () => {
    await expect(
      renderInkPageToPng([]),
    ).rejects.toMatchObject({ name: 'InkRenderError', reason: REASON_EMPTY_PAGE });
  });

  it('rejects with capture_failed when the capture host is not mounted', async () => {
    // Runs before any host is mounted in this describe: the module-level
    // host registration is still unset.
    await expect(
      renderInkPageToPng([STROKE]),
    ).rejects.toMatchObject({ reason: REASON_CAPTURE_FAILED });
  });

  it('captures the mounted host and returns raw base64 at the shared render size', async () => {
    renderCaptureHost();
    (captureRef as jest.Mock).mockResolvedValueOnce(CAPTURE_BASE64);

    let page!: { base64: string };
    await ReactTestRenderer.act(async () => {
      page = await renderInkPageToPng([STROKE]);
    });

    expect(page).toEqual({ base64: CAPTURE_BASE64 });
    const renderSize = inkPageRenderSize(DEFAULT_RENDER_MAX_HEIGHT_PX);
    expect(renderSize.heightPx).toBeLessThanOrEqual(DEFAULT_RENDER_MAX_HEIGHT_PX);
    expect(captureRef).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        format: 'png',
        result: 'base64',
        width: renderSize.widthPx,
        height: renderSize.heightPx,
      }),
    );
  });

  it('serializes overlapping calls: each capture resolves with ITS OWN strokes', async () => {
    renderCaptureHost();
    const strokeA = { ...STROKE, id: 'stroke-a' };
    const strokeB = { ...STROKE, id: 'stroke-b' };
    const pendingResolvers: Array<(value: string) => void> = [];
    (captureRef as jest.Mock)
      .mockImplementationOnce(() => new Promise<string>((resolve) => { pendingResolvers.push(resolve); }))
      .mockImplementationOnce(() => new Promise<string>((resolve) => { pendingResolvers.push(resolve); }));

    const captureA = renderInkPageToPng([strokeA]);
    const captureB = renderInkPageToPng([strokeB]);
    await ReactTestRenderer.act(async () => {
      // First capture's settle elapsed: its snapshot is the only one in flight.
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(pendingResolvers).toHaveLength(1);
      pendingResolvers[0]('QUpB');
      await expect(captureA).resolves.toEqual({ base64: 'QUpB' });
      // Second capture only now reaches the host and settles with ITS strokes.
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(pendingResolvers).toHaveLength(2);
      pendingResolvers[1]('QlFC');
      await expect(captureB).resolves.toEqual({ base64: 'QlFC' });
    });
  });

  it('clears the slot and the host strokes after capture and after failure', async () => {
    const host = renderCaptureHost();
    (captureRef as jest.Mock).mockResolvedValueOnce(CAPTURE_BASE64);

    await ReactTestRenderer.act(async () => {
      await renderInkPageToPng([STROKE]);
    });
    // Retention: after capture the host renders no strokes (slot cleared and
    // the host's rendered strokes state reset to null; only the page
    // background Rect remains).
    expect(hostPaths(host)).toHaveLength(0);

    (captureRef as jest.Mock).mockRejectedValueOnce(new Error('snapshot failed'));
    await ReactTestRenderer.act(async () => {
      await expect(renderInkPageToPng([STROKE])).rejects.toMatchObject({
        reason: REASON_CAPTURE_FAILED,
      });
    });
    expect(hostPaths(host)).toHaveLength(0);
  });

  it('maps a captureRef rejection to capture_failed', async () => {
    renderCaptureHost();
    (captureRef as jest.Mock).mockRejectedValueOnce(new Error('snapshot failed'));

    await ReactTestRenderer.act(async () => {
      await expect(
        renderInkPageToPng([STROKE]),
      ).rejects.toMatchObject({ reason: REASON_CAPTURE_FAILED });
    });
  });

  it('maps an empty capture result to capture_failed', async () => {
    renderCaptureHost();
    (captureRef as jest.Mock).mockResolvedValueOnce('');

    await ReactTestRenderer.act(async () => {
      await expect(
        renderInkPageToPng([STROKE]),
      ).rejects.toMatchObject({ reason: REASON_CAPTURE_FAILED });
    });
  });
});

// Whole-stroke eraser tool (tap-to-remove) through the shared decision.
describe('native InkCanvas whole-stroke eraser (tool=eraser)', () => {
  const HOST_LAYOUT = { width: 800, height: 1030 };

  it('a tap with the eraser tool reports the page point and never draws', () => {
    const commits: InkStroke[] = [];
    const eraseTaps: Array<{ x: number; y: number }> = [];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={(stroke) => commits.push(stroke)}
            onDeleteStrokeAt={(x, y) => eraseTaps.push({ x, y })}
            tool="eraser"
            color="#000000"
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      // fireGestureHandler synthesizes the ACTIVE transition between BEGAN
      // and END; the explicit ACTIVE sample anchors the gesture start so the
      // 2dp movement classifies as a tap.
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 102, y: 101 },
      ]);
    });
    expect(commits).toHaveLength(0);
    expect(eraseTaps).toEqual([{ x: expect.any(Number), y: expect.any(Number) }]);
    renderer.unmount();
  });

  it('a drag with the eraser tool still commits pen ink', () => {
    const commits: InkStroke[] = [];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={(stroke) => commits.push(stroke)}
            tool="eraser"
            color="#000000"
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 10, y: 10 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 300 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 400, y: 500 },
      ]);
    });
    expect(commits).toHaveLength(1);
    expect(commits[0].tool).toBe('pen');
    renderer.unmount();
  });
});

// Area-eraser commits through the themed eraser color.
describe('native InkCanvas area-eraser commits', () => {
  const HOST_LAYOUT = { width: 800, height: 1030 };

  it('commits strokes with the areaEraser tool and the themed page-background color', () => {
    const commits: InkStroke[] = [];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={(stroke) => commits.push(stroke)}
            color="#000000"
            tool="areaEraser"
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 10, y: 10 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 300 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 400, y: 500 },
      ]);
    });
    expect(commits.length).toBe(1);
    expect(commits[0].tool).toBe(AREA_ERASER_TOOL);
    // Unthemed: the eraser color is the neutral default page background.
    expect(commits[0].color).toBe(INK_PAGE_BACKGROUND_DEFAULT);
    expect(commits[0].color).toBe('#FFFFFF');
    expect(commits[0].size).toBe(INK_AREA_ERASER_SIZE);
    renderer.unmount();
  });

  it('commits strokes with the eraser color of an INJECTED theme (never a white literal)', () => {
    const commits: InkStroke[] = [];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={(stroke) => commits.push(stroke)}
            color="#000000"
            tool="areaEraser"
            theme={{ pageBackground: '#FDF6E3' }}
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 10, y: 10 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 300 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 400, y: 500 },
      ]);
    });
    expect(commits.length).toBe(1);
    expect(commits[0].color).toBe('#FDF6E3');
    renderer.unmount();
  });
});

// strokeSize prop threading through the shared shape SSOT (RNGH arm).
describe('native InkCanvas strokeSize prop', () => {
  const HOST_LAYOUT = { width: 800, height: 1030 };

  it('a non-default strokeSize reaches the committed stroke', () => {
    const commits: InkStroke[] = [];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={(stroke) => commits.push(stroke)}
            color="#000000"
            strokeSize={11}
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 100, y: 100 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 300 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 400, y: 500 },
      ]);
    });
    expect(commits).toHaveLength(1);
    expect(commits[0].size).toBe(11);
    renderer.unmount();
  });

  it('strokeSize never changes the area-eraser brush width', () => {
    const commits: InkStroke[] = [];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <InkCanvas
            pageData={null}
            onStrokeCommit={(stroke) => commits.push(stroke)}
            color="#000000"
            tool="areaEraser"
            strokeSize={11}
            fingerDrawingEnabled={false}
            testID={CANVAS_TEST_ID}
          />
        </GestureHandlerRootView>,
      );
    });
    fireRnghPageRectLayouts(renderer, HOST_LAYOUT);
    act(() => {
      fireGestureHandler<PanGesture>(getByGestureTestId(PAN_GESTURE_TEST_ID), [
        { state: State.BEGAN, pointerType: PointerType.STYLUS, x: 10, y: 10 },
        { state: State.ACTIVE, pointerType: PointerType.STYLUS, x: 200, y: 300 },
        { state: State.END, pointerType: PointerType.STYLUS, x: 400, y: 500 },
      ]);
    });
    expect(commits.length).toBe(1);
    expect(commits[0].tool).toBe(AREA_ERASER_TOOL);
    expect(commits[0].size).toBe(INK_AREA_ERASER_SIZE);
    renderer.unmount();
  });
});
