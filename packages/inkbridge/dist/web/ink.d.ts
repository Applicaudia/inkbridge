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
import type { InkCanvasProps, InkViewProps, InkVisionCaptureHostProps } from '../core/seam';
import { type RenderInkPageToPng } from '../core/seam';
/**
 * Letterbox margin around the canonical page inside the capture box (CSS
 * px). Exported for the interaction tests (tests import shared constants,
 * native-arm parity).
 */
export declare const PAGE_MARGIN_PX = 16;
export declare function InkView({ pageData, theme, testID, accessibilityLabel }: InkViewProps): import("react/jsx-runtime").JSX.Element;
export declare function InkCanvas(props: InkCanvasProps): import("react/jsx-runtime").JSX.Element;
export declare const renderInkPageToPng: RenderInkPageToPng;
/**
 * Seam-parity stub: the web render is imperative offscreen canvas work, so
 * no mounted capture host is needed; the component exists so consumers can
 * mount the seam's host export on both platforms with one prop contract.
 */
export declare function InkVisionCaptureHost(_props: InkVisionCaptureHostProps): null;
