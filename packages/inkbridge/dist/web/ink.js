"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderInkPageToPng = exports.PAGE_MARGIN_PX = void 0;
exports.InkView = InkView;
exports.InkCanvas = InkCanvas;
exports.InkVisionCaptureHost = InkVisionCaptureHost;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * Web ink capture canvas and replay view (React DOM). The web entry hosts
 * everything in a plain <div> — never react-native's View — so the package
 * root serves browser builds without react-native on the module graph.
 *
 * InkCanvas mounts two stacked HTML <canvas> elements inside a plain div
 * host: the bottom canvas holds committed strokes through the shared
 * strokeToRender render plan (perfect-freehand outlines for pen strokes, the
 * shared square-stroke path for area-eraser strokes), the top canvas holds
 * the live stroke as a fast polyline that is replaced by its outline on
 * pointerup. PointerEvents with setPointerCapture drive input;
 * getCoalescedEvents is feature-detected (Safari 18) for stroke density;
 * e.pressure carries Apple Pencil pressure. Coordinates quantize at capture
 * to the canonical 1240x1754 page through the letterbox fit transform. Palm
 * rejection uses ONE createPalmRejectionPolicy instance per mounted session.
 * During an active stroke the committed layer is never cleared (e-ink
 * -friendly bias: incremental paint only). Tool behavior comes through the
 * single `tool` prop: 'eraser' turns taps into whole-stroke erase hits,
 * 'areaEraser' commits square-brush strokes painted in the page background
 * color, 'pen' (default) draws ink. `disabled` gates all input; the canvas
 * then replays pageData only. Styling is injected through `theme`; nothing
 * here imports a design system. Mobile counterpart: the native entry.
 */
const react_1 = require("react");
const model_1 = require("../core/model");
const strokeGeometry_1 = require("../core/strokeGeometry");
const palmRejection_1 = require("../core/palmRejection");
const seam_1 = require("../core/seam");
/**
 * Letterbox margin around the canonical page inside the capture box (CSS
 * px). Exported for the interaction tests (tests import shared constants,
 * native-arm parity).
 */
exports.PAGE_MARGIN_PX = 16;
/** Visual paper-sheet border width (CSS px) delineating the A4 drawable area. */
const PAPER_BORDER_WIDTH_PX = 1;
/** Canonical page aspect ratio (A4), shared by both replay surfaces. */
const PAGE_ASPECT_RATIO = model_1.INK_PAGE_WIDTH / model_1.INK_PAGE_HEIGHT;
function fitPageTransform(cssWidth, cssHeight, marginPx) {
    const usableWidth = cssWidth - marginPx * 2;
    const usableHeight = cssHeight - marginPx * 2;
    if (usableWidth <= 0 || usableHeight <= 0)
        return null;
    const scale = Math.min(usableWidth / model_1.INK_PAGE_WIDTH, usableHeight / model_1.INK_PAGE_HEIGHT);
    return {
        scale,
        offsetX: (cssWidth - model_1.INK_PAGE_WIDTH * scale) / 2,
        offsetY: (cssHeight - model_1.INK_PAGE_HEIGHT * scale) / 2,
    };
}
/**
 * InkPageShadow object to a CSS box-shadow string (the theme carries the
 * react-native ViewStyle shape; web converts it).
 */
function toCssBoxShadow(shadow) {
    const { shadowColor, shadowOffset, shadowOpacity, shadowRadius } = shadow;
    return `${shadowOffset.width}px ${shadowOffset.height}px ${shadowRadius}px ${cssRgba(shadowColor, shadowOpacity)}`;
}
/** '#RRGGBB' + alpha to an rgba() color string. */
function cssRgba(hexColor, alpha) {
    const match = /^#([0-9a-fA-F]{6})$/.exec(hexColor);
    if (match === null)
        return hexColor;
    const value = parseInt(match[1], 16);
    const red = (value >> 16) & 0xff;
    const green = (value >> 8) & 0xff;
    const blue = value & 0xff;
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
/**
 * Backing store sized in device pixels for crisp strokes; the ctx transform
 * then works in canonical page units, so all drawing math is device-free.
 */
function sizeCanvasBackingStore(canvas, cssWidth, cssHeight) {
    const devicePixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(cssWidth * devicePixelRatio));
    canvas.height = Math.max(1, Math.round(cssHeight * devicePixelRatio));
}
/** Page-unit transform for a 2d context: draw in canonical coordinates. */
function applyPageTransform(canvas, transform) {
    const ctx = canvas.getContext('2d');
    if (!ctx)
        return null;
    const devicePixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    ctx.setTransform(devicePixelRatio * transform.scale, 0, 0, devicePixelRatio * transform.scale, devicePixelRatio * transform.offsetX, devicePixelRatio * transform.offsetY);
    return ctx;
}
/**
 * Draw one committed stroke through the shared render plan: fillPath strokes
 * fill their path; squareStrokePath strokes render as a constant-width
 * square-capped stroked path (the area eraser's square brush). Geometry
 * decisions live in core/strokeGeometry; this is pure Canvas2D application.
 */
function applyStrokeRender(ctx, stroke) {
    const render = (0, strokeGeometry_1.strokeToRender)(stroke);
    if (render === null)
        return false;
    const path = new Path2D(render.d);
    if (render.kind === 'fillPath') {
        ctx.fillStyle = stroke.color;
        ctx.fill(path);
        return true;
    }
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.stroke(path);
    return true;
}
/** Full committed-layer redraw: clear, then draw every stroke. */
function drawCommittedStrokes(canvas, strokes, transform) {
    const ctx = canvas.getContext('2d');
    if (!ctx)
        return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    applyPageTransform(canvas, transform);
    for (const stroke of strokes) {
        applyStrokeRender(ctx, stroke);
    }
}
/** Incrementally draw one stroke onto the committed layer (no clear). */
function drawCommittedStroke(canvas, stroke, transform) {
    const ctx = applyPageTransform(canvas, transform);
    if (!ctx)
        return;
    applyStrokeRender(ctx, stroke);
}
function InkView({ pageData, theme, testID, accessibilityLabel }) {
    // Memoized on the serialized config so an inline object literal prop does
    // not re-run the canvas mount effect every parent render.
    const themeKey = JSON.stringify(theme ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on the serialized theme config
    const resolvedTheme = (0, react_1.useMemo)(() => (0, seam_1.resolveInkTheme)(theme), [themeKey]);
    const hostRef = (0, react_1.useRef)(null);
    const pageDataRef = (0, react_1.useRef)(pageData);
    const redrawRef = (0, react_1.useRef)(() => undefined);
    (0, react_1.useEffect)(() => {
        pageDataRef.current = pageData;
        redrawRef.current();
    }, [pageData]);
    (0, react_1.useEffect)(() => {
        const host = hostRef.current;
        if (!host)
            return;
        const canvas = document.createElement('canvas');
        canvas.style.position = 'absolute';
        canvas.style.left = '0';
        canvas.style.top = '0';
        canvas.setAttribute('aria-hidden', 'true');
        host.appendChild(canvas);
        const redraw = () => {
            const cssWidth = host.clientWidth;
            if (cssWidth <= 0)
                return;
            const cssHeight = cssWidth / PAGE_ASPECT_RATIO;
            sizeCanvasBackingStore(canvas, cssWidth, cssHeight);
            canvas.style.width = `${cssWidth}px`;
            canvas.style.height = `${cssHeight}px`;
            const transform = { scale: cssWidth / model_1.INK_PAGE_WIDTH, offsetX: 0, offsetY: 0 };
            drawCommittedStrokes(canvas, pageDataRef.current?.strokes ?? [], transform);
        };
        redrawRef.current = redraw;
        redraw();
        const observer = new ResizeObserver(redraw);
        observer.observe(host);
        return () => {
            observer.disconnect();
            canvas.remove();
            redrawRef.current = () => undefined;
        };
    }, [resolvedTheme]);
    // Replay-only: container width, height from the page ratio.
    const containerStyle = {
        width: '100%',
        aspectRatio: `${model_1.INK_PAGE_WIDTH} / ${model_1.INK_PAGE_HEIGHT}`,
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: resolvedTheme.pageBackground,
        borderRadius: resolvedTheme.pageBorderRadius,
        boxShadow: resolvedTheme.pageShadow ? toCssBoxShadow(resolvedTheme.pageShadow) : undefined,
    };
    return ((0, jsx_runtime_1.jsx)("div", { ref: hostRef, style: containerStyle, "data-testid": testID, role: "img", "aria-label": accessibilityLabel }));
}
function InkCanvas(props) {
    // Memoized on the serialized config so an inline object literal prop does
    // not re-run the canvas mount effect every parent render.
    const themeKey = JSON.stringify(props.theme ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on the serialized theme config
    const resolvedTheme = (0, react_1.useMemo)(() => (0, seam_1.resolveInkTheme)(props.theme), [themeKey]);
    const { pageData, testID, accessibilityLabel } = props;
    const hostRef = (0, react_1.useRef)(null);
    // Latest props for the imperative pointer handlers (mount-once DOM below).
    const propsRef = (0, react_1.useRef)(props);
    (0, react_1.useEffect)(() => {
        propsRef.current = props;
    });
    // The palm policy is created once per mounted session and reads the
    // finger-drawing toggle live from this synced options object.
    const palmOptionsRef = (0, react_1.useRef)({ fingerDrawingEnabled: props.fingerDrawingEnabled === true });
    (0, react_1.useEffect)(() => {
        palmOptionsRef.current.fingerDrawingEnabled = props.fingerDrawingEnabled === true;
    }, [props.fingerDrawingEnabled]);
    // Stroke-count reporting: fire whenever the page's stroke count changes.
    const reportedStrokeCountRef = (0, react_1.useRef)(null);
    const onStrokeCountChange = props.onStrokeCountChange;
    (0, react_1.useEffect)(() => {
        if (!onStrokeCountChange)
            return;
        const strokeCount = pageData?.strokes.length ?? 0;
        if (reportedStrokeCountRef.current !== strokeCount) {
            reportedStrokeCountRef.current = strokeCount;
            onStrokeCountChange(strokeCount);
        }
    }, [pageData, onStrokeCountChange]);
    // Once-per-session pen-seen notification (the screen reveals the
    // finger-drawing toggle only after a real pen pointer).
    const penSeenRef = (0, react_1.useRef)(false);
    // The palm policy is created once per MOUNTED SESSION and survives theme
    // re-mounts of the DOM effect below: pen-seen is session state, so a theme
    // switch after a pen was seen must not re-arm touch drawing (native
    // session parity). The DOM effect lazily takes the ref instance; a FULL
    // component unmount clears it (own effect, never the theme effect's
    // cleanup — that would reset the session on every theme change), so a
    // remount re-arms an empty session.
    const palmPolicyRef = (0, react_1.useRef)(null);
    (0, react_1.useEffect)(() => () => {
        palmPolicyRef.current = null;
    }, []);
    const surfacesRef = (0, react_1.useRef)(null);
    // Committed layer follows the page doc (replay of the stored state).
    const redrawCommittedRef = (0, react_1.useRef)(() => undefined);
    (0, react_1.useEffect)(() => {
        redrawCommittedRef.current();
    }, [pageData]);
    (0, react_1.useEffect)(() => {
        const host = hostRef.current;
        if (!host)
            return;
        // Purely visual A4 paper sheet behind the 100%-sized canvases so the
        // canonical page edges stay clearly bounded on landscape viewports without
        // altering canvas dimensions or pointer-to-page coordinate math.
        const paperSheet = document.createElement('div');
        paperSheet.style.position = 'absolute';
        paperSheet.style.pointerEvents = 'none';
        paperSheet.style.boxSizing = 'border-box';
        paperSheet.style.backgroundColor = resolvedTheme.pageBackground;
        paperSheet.style.border = `${PAPER_BORDER_WIDTH_PX}px solid ${resolvedTheme.pageBorder}`;
        paperSheet.style.borderRadius = `${resolvedTheme.pageBorderRadius}px`;
        paperSheet.style.boxShadow = resolvedTheme.pageShadow
            ? toCssBoxShadow(resolvedTheme.pageShadow)
            : 'none';
        paperSheet.style.display = 'none';
        const committed = document.createElement('canvas');
        const live = document.createElement('canvas');
        for (const canvas of [committed, live]) {
            canvas.style.position = 'absolute';
            canvas.style.left = '0';
            canvas.style.top = '0';
            canvas.style.width = '100%';
            canvas.style.height = '100%';
            // Pointer capture and custom gestures need this on the element itself.
            canvas.style.touchAction = 'none';
            canvas.setAttribute('aria-hidden', 'true');
        }
        host.appendChild(paperSheet);
        host.appendChild(committed);
        host.appendChild(live);
        // Mount-scoped palm policy (see the ref above): created once per
        // mounted session, not per theme change.
        if (palmPolicyRef.current === null) {
            palmPolicyRef.current = (0, palmRejection_1.createPalmRejectionPolicy)(palmOptionsRef.current);
        }
        const palmPolicy = palmPolicyRef.current;
        // Live-stroke session state: one stroke at a time; a second contact while
        // drawing (potential palm) never steals the active pen gesture.
        let activePointerId = null;
        let strokePoints = [];
        let gestureStartClient = null;
        const redrawCommitted = () => {
            const surfaces = surfacesRef.current;
            if (!surfaces)
                return;
            drawCommittedStrokes(surfaces.committed, propsRef.current.pageData?.strokes ?? [], surfaces.transform);
        };
        redrawCommittedRef.current = redrawCommitted;
        const clearLiveSurface = () => {
            const surfaces = surfacesRef.current;
            const ctx = surfaces?.live.getContext('2d');
            if (!surfaces || !ctx)
                return;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, surfaces.live.width, surfaces.live.height);
        };
        const resizeSurfaces = () => {
            const transform = fitPageTransform(host.clientWidth, host.clientHeight, exports.PAGE_MARGIN_PX);
            if (!transform) {
                paperSheet.style.display = 'none';
                surfacesRef.current = null;
                return;
            }
            paperSheet.style.display = 'block';
            paperSheet.style.left = `${transform.offsetX}px`;
            paperSheet.style.top = `${transform.offsetY}px`;
            paperSheet.style.width = `${model_1.INK_PAGE_WIDTH * transform.scale}px`;
            paperSheet.style.height = `${model_1.INK_PAGE_HEIGHT * transform.scale}px`;
            sizeCanvasBackingStore(committed, host.clientWidth, host.clientHeight);
            sizeCanvasBackingStore(live, host.clientWidth, host.clientHeight);
            surfacesRef.current = { committed, live, transform };
            redrawCommitted();
            clearLiveSurface();
        };
        resizeSurfaces();
        const observer = new ResizeObserver(resizeSurfaces);
        observer.observe(host);
        // Raw (unclamped) page-space position of a client point. Used by the
        // pointer-DOWN drawable-area gate; in-stroke moves take the clamped
        // toPagePoint instead.
        const toRawPagePoint = (clientX, clientY) => {
            const surfaces = surfacesRef.current;
            if (!surfaces)
                return null;
            const rect = live.getBoundingClientRect();
            return {
                x: (clientX - rect.left - surfaces.transform.offsetX) / surfaces.transform.scale,
                y: (clientY - rect.top - surfaces.transform.offsetY) / surfaces.transform.scale,
            };
        };
        const toPagePoint = (clientX, clientY) => {
            const surfaces = surfacesRef.current;
            if (!surfaces)
                return null;
            const rect = live.getBoundingClientRect();
            // Clamp to the canonical page: pointers in the letterbox margin or a
            // host wider than the A4 box must not quantize outside [0, page]
            // (out-of-bounds coords make decodeInkPage reject the save).
            const clamp = (value, max) => Math.min(max, Math.max(0, Math.round(value)));
            return {
                x: clamp((clientX - rect.left - surfaces.transform.offsetX) / surfaces.transform.scale, model_1.INK_PAGE_WIDTH),
                y: clamp((clientY - rect.top - surfaces.transform.offsetY) / surfaces.transform.scale, model_1.INK_PAGE_HEIGHT),
            };
        };
        const drawLiveSegment = (fromX, fromY, toX, toY) => {
            const surfaces = surfacesRef.current;
            const ctx = surfaces ? applyPageTransform(surfaces.live, surfaces.transform) : null;
            if (!surfaces || !ctx)
                return;
            // Live style follows the active tool through the SHARED stroke-shape
            // SSOT (the seam's strokeShapeFor, the same mapping the native arm
            // consumes): the area eraser previews its square brush; the whole
            // -stroke eraser previews pen ink for drags (its tap case resolves to
            // an erase at commit); pen keeps the round polyline and the
            // configured strokeSize.
            const liveShape = (0, seam_1.strokeShapeFor)(propsRef.current, resolvedTheme.pageBackground);
            const squareBrush = liveShape.tool === model_1.AREA_ERASER_TOOL;
            ctx.strokeStyle = liveShape.color;
            ctx.lineWidth = liveShape.size;
            ctx.lineCap = squareBrush ? 'square' : 'round';
            ctx.lineJoin = squareBrush ? 'miter' : 'round';
            ctx.beginPath();
            ctx.moveTo(fromX, fromY);
            ctx.lineTo(toX, toY);
            ctx.stroke();
        };
        const handlePointerDown = (event) => {
            // Disabled canvas: replay only, no capture.
            if (propsRef.current.disabled === true)
                return;
            if (activePointerId !== null)
                return;
            if (!palmPolicy.shouldDraw(event.pointerType))
                return;
            if (event.pointerType === palmRejection_1.PEN_POINTER_TYPE && !penSeenRef.current) {
                penSeenRef.current = true;
                propsRef.current.onPenSeen?.();
            }
            // Drawable-area gate (native parity: the RNGH arm's gesture box IS the
            // fitted page rect, so downs outside it never start a stroke). A
            // pointer-DOWN outside the fitted paper rect is rejected outright;
            // in-stroke moves still clamp to the page edge.
            const rawPage = toRawPagePoint(event.clientX, event.clientY);
            if (rawPage === null
                || rawPage.x < 0
                || rawPage.x > model_1.INK_PAGE_WIDTH
                || rawPage.y < 0
                || rawPage.y > model_1.INK_PAGE_HEIGHT) {
                return;
            }
            const page = toPagePoint(event.clientX, event.clientY);
            if (!page)
                return;
            activePointerId = event.pointerId;
            try {
                live.setPointerCapture(event.pointerId);
            }
            catch {
                // A stale pointer id must not break the gesture; move events keep
                // flowing while the pointer stays over the canvas.
            }
            gestureStartClient = { x: event.clientX, y: event.clientY };
            strokePoints = [page.x, page.y, (0, model_1.quantizePointerPressure)(event.pressure)];
        };
        const handlePointerMove = (event) => {
            if (event.pointerId !== activePointerId)
                return;
            const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
            const samples = coalesced.length > 0 ? coalesced : [event];
            for (const sample of samples) {
                const page = toPagePoint(sample.clientX, sample.clientY);
                if (!page)
                    continue;
                const lastIndex = strokePoints.length - 3;
                const lastX = strokePoints[lastIndex];
                const lastY = strokePoints[lastIndex + 1];
                if (lastX === page.x && lastY === page.y)
                    continue;
                strokePoints.push(page.x, page.y, (0, model_1.quantizePointerPressure)(sample.pressure));
                drawLiveSegment(lastX, lastY, page.x, page.y);
            }
        };
        const finishStroke = (event, commitGesture) => {
            if (event.pointerId !== activePointerId)
                return;
            activePointerId = null;
            clearLiveSurface();
            const points = strokePoints;
            strokePoints = [];
            const gestureStart = gestureStartClient;
            gestureStartClient = null;
            // Tap-dot minimum: at least one full (x, y, pressure) triplet.
            if (!commitGesture || points.length < model_1.INK_POINT_STRIDE)
                return;
            const { onDeleteStrokeAt, onStrokeCommit, tool } = propsRef.current;
            const tapPage = toPagePoint(event.clientX, event.clientY);
            const gestureMovedPx = gestureStart
                ? Math.hypot(event.clientX - gestureStart.x, event.clientY - gestureStart.y)
                : Number.POSITIVE_INFINITY;
            // Whole-stroke eraser tool active: a tap on an existing stroke erases
            // the whole stroke and never draws a dot (the screen resolves the
            // nearest stroke from the page point this callback reports).
            if (tool === 'eraser'
                && onDeleteStrokeAt
                && tapPage
                && gestureMovedPx <= model_1.TAP_MAX_MOVEMENT_PX) {
                onDeleteStrokeAt(tapPage.x, tapPage.y);
                return;
            }
            // Active tool decides the committed stroke's shape through the shared
            // strokeShapeFor SSOT (same mapping the native arm consumes; the
            // eraser maps to pen ink for drags). The eraser color follows the
            // injected theme's page background, never a white literal, and the
            // pen width follows the strokeSize prop.
            const commitShape = (0, seam_1.strokeShapeFor)(propsRef.current, resolvedTheme.pageBackground);
            const stroke = {
                id: (0, model_1.generateStrokeId)(),
                ...commitShape,
                points,
            };
            // Replace the fast polyline with its outline on the committed layer
            // immediately (no full redraw; the pageData round trip re-renders it).
            const surfaces = surfacesRef.current;
            if (surfaces)
                drawCommittedStroke(surfaces.committed, stroke, surfaces.transform);
            onStrokeCommit(stroke);
        };
        const handlePointerUp = (event) => finishStroke(event, true);
        // pointercancel (OS palm rejection, incoming call): discard, no commit.
        const handlePointerCancel = (event) => finishStroke(event, false);
        live.addEventListener('pointerdown', handlePointerDown);
        live.addEventListener('pointermove', handlePointerMove);
        live.addEventListener('pointerup', handlePointerUp);
        live.addEventListener('pointercancel', handlePointerCancel);
        return () => {
            observer.disconnect();
            live.removeEventListener('pointerdown', handlePointerDown);
            live.removeEventListener('pointermove', handlePointerMove);
            live.removeEventListener('pointerup', handlePointerUp);
            live.removeEventListener('pointercancel', handlePointerCancel);
            paperSheet.remove();
            committed.remove();
            live.remove();
            surfacesRef.current = null;
            redrawCommittedRef.current = () => undefined;
        };
    }, [resolvedTheme]);
    return ((0, jsx_runtime_1.jsx)("div", { ref: hostRef, style: {
            width: '100%',
            flex: 1,
            position: 'relative',
            overflow: 'hidden',
            borderRadius: resolvedTheme.pageBorderRadius,
            backgroundColor: resolvedTheme.hostBackground,
        }, "data-testid": testID, 
        // A11y: the drawing surface always renders an image role so screen
        // readers announce it instead of skipping the raw DOM canvases inside;
        // the canvas is focusable so keyboard users can reach it (the drawing
        // input itself is pointer-only; pair the canvas with a text
        // alternative for keyboard-only authors).
        role: "img", "aria-label": accessibilityLabel, tabIndex: 0 }));
}
/**
 * Web ink-page-to-PNG render. Offscreen canvas replay of the
 * drawCommittedStrokes geometry at the shared inkPageRenderSize downscale,
 * then a data URL stripped to raw base64. Degradation contract:
 * InkRenderError only; the caller skips the page with a visible notice and
 * never hard-fails. Pages are request-transient: nothing here touches
 * persistence.
 */
/**
 * Data-URL prefix for the requested format, stripped to hand the model raw
 * base64.
 */
function dataUrlPrefix(format) {
    return `data:${format};base64,`;
}
const renderInkPageToPng = async (strokes, options) => {
    if (strokes.length === 0)
        throw new seam_1.InkRenderError('empty_page');
    // No DOM here is the same capture_failed family as every other rasterizer
    // unavailability.
    if (typeof document === 'undefined') {
        throw new seam_1.InkRenderError('capture_failed', 'document is unavailable');
    }
    const maxHeightPx = options?.maxHeightPx ?? seam_1.DEFAULT_RENDER_MAX_HEIGHT_PX;
    const background = options?.background ?? seam_1.DEFAULT_RENDER_BACKGROUND;
    const format = options?.format ?? seam_1.DEFAULT_RENDER_FORMAT;
    const { widthPx, heightPx } = (0, seam_1.inkPageRenderSize)(maxHeightPx);
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        throw new seam_1.InkRenderError('capture_failed');
    const pageScale = widthPx / model_1.INK_PAGE_WIDTH;
    ctx.setTransform(pageScale, 0, 0, pageScale, 0, 0);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, model_1.INK_PAGE_WIDTH, model_1.INK_PAGE_HEIGHT);
    let drewAnyStroke = false;
    for (const stroke of strokes) {
        drewAnyStroke = applyStrokeRender(ctx, stroke) || drewAnyStroke;
    }
    const dataUrl = canvas.toDataURL(format);
    // Blank-canvas guard: strokes existed but none produced drawable outline
    // geometry, or the rasterizer produced no data (capture_failed family).
    if (!drewAnyStroke || !dataUrl.startsWith(dataUrlPrefix(format))) {
        throw new seam_1.InkRenderError('capture_failed');
    }
    const base64 = dataUrl.slice(dataUrlPrefix(format).length);
    if (base64.length === 0)
        throw new seam_1.InkRenderError('capture_failed');
    return { base64 };
};
exports.renderInkPageToPng = renderInkPageToPng;
/**
 * Seam-parity stub: the web render is imperative offscreen canvas work, so
 * no mounted capture host is needed; the component exists so consumers can
 * mount the seam's host export on both platforms with one prop contract.
 */
function InkVisionCaptureHost(_props) {
    return null;
}
