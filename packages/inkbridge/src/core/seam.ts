/**
 * Props contracts shared by the platform ink implementations (web canvas and
 * react-native capture/replay). ONE ink import home: the platform entries and
 * their consumers import these pure types from the package root or
 * `@applicaudia/inkbridge/core`; no second types module. Platform-neutral: no
 * react or react-native imports, so both jest suites typecheck the contract.
 */

import {
  DEFAULT_CAPTURE_TOOL,
  DEFAULT_INK_STROKE_SIZE,
  INK_DEFAULT_COLOR,
  INK_PAGE_BACKGROUND_DEFAULT,
  INK_PAGE_HEIGHT,
  INK_PAGE_WIDTH,
  activeStrokeShape,
  type ActiveStrokeShape,
  type InkCaptureTool,
  type InkPageData,
  type InkStroke,
} from './model';

/**
 * Injected page styling (the library never imports a design system). All
 * fields optional with neutral defaults; see DEFAULT_INK_THEME. Colors are
 * '#RRGGBB' tokens.
 */
export interface InkThemeConfig {
  /** Page (paper sheet) background; also the default area-eraser color. */
  pageBackground?: string;
  /** Border color of the page sheet. */
  pageBorder?: string;
  /** Corner radius of the page sheet and capture host (device px). */
  pageBorderRadius?: number;
  /**
   * Sheet shadow, in react-native ViewStyle shape (both entries consume it;
   * web converts to a CSS box-shadow). `null` renders no shadow at all.
   */
  pageShadow?: InkPageShadow | null;
  /** Background of the capture host surrounding the page sheet. */
  hostBackground?: string;
}

/**
 * Shadow style for the page sheet, structurally a react-native ViewStyle
 * subset so the native entry spreads it directly and the web entry converts
 * it. `elevation` is the Android elevation in dp; iOS/web derive the visual
 * from the other fields.
 */
export interface InkPageShadow {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  elevation?: number;
}

/** Resolved (all-fields-present) theme every implementation consumes. */
export type ResolvedInkTheme = Required<InkThemeConfig>;

/**
 * Neutral default theme. Deliberately not any product palette: neutral grays
 * and a subtle elevation-2-class shadow.
 */
export const DEFAULT_INK_THEME: ResolvedInkTheme = {
  pageBackground: INK_PAGE_BACKGROUND_DEFAULT,
  pageBorder: '#E5E7EB',
  pageBorderRadius: 8,
  pageShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 2,
  },
  hostBackground: '#F3F4F6',
};

/**
 * Resolves the partial InkThemeConfig prop into the full theme the platform
 * implementations consume. ONE merge SSOT so a missing field can never fall
 * back to different values on different platforms.
 */
export function resolveInkTheme(theme?: InkThemeConfig | null): ResolvedInkTheme {
  if (!theme) return DEFAULT_INK_THEME;
  return {
    pageBackground: theme.pageBackground ?? DEFAULT_INK_THEME.pageBackground,
    pageBorder: theme.pageBorder ?? DEFAULT_INK_THEME.pageBorder,
    pageBorderRadius: theme.pageBorderRadius ?? DEFAULT_INK_THEME.pageBorderRadius,
    pageShadow: theme.pageShadow === undefined ? DEFAULT_INK_THEME.pageShadow : theme.pageShadow,
    hostBackground: theme.hostBackground ?? DEFAULT_INK_THEME.hostBackground,
  };
}

/** Capture arms of the react-native entry ('auto' is the default choice). */
export type InkCaptureArm = 'auto' | 'rngh' | 'glfbr';

/** E-ink optimization mode ('auto' detects Onyx/BOOX devices). */
export type InkEinkMode = 'auto' | 'on' | 'off';

/**
 * Capture canvas contract. The implementation owns pointer handling, palm
 * rejection, live stroke drawing, and canonical-page quantization; the
 * screen owns persistence via onStrokeCommit. Strokes already on the page
 * arrive through pageData (replay); the canvas never mutates it.
 */
export interface InkCanvasProps {
  /** Committed strokes to replay behind the live stroke. */
  pageData: InkPageData | null;
  /**
   * A completed stroke to persist (the screen appends it and saves).
   * Commit-rejection contract: the canvas paints the stroke optimistically
   * on its committed layer, so a host that REJECTS the commit (does not
   * persist it) leaves a ghost stroke on screen until the next pageData
   * round trip — a rejecting host must push a pageData update (its own
   * state, unchanged or rolled back) to flush the optimistic paint.
   */
  onStrokeCommit(stroke: InkStroke): void;
  /**
   * Whole-stroke eraser hit at page coordinates: remove the whole stroke
   * under the point. Consulted when `tool` is 'eraser'.
   */
  onDeleteStrokeAt?(pageX: number, pageY: number): void;
  /**
   * Active capture tool (default 'pen'). 'eraser' = whole-stroke tap eraser:
   * a tap (at most TAP_MAX_MOVEMENT_PX of movement) landing on a committed
   * stroke reports onDeleteStrokeAt and never draws a dot. 'areaEraser' =
   * square-brush strokes committed with the areaEraser tool, painted in the
   * page background color (eraser color) at eraser width.
   */
  tool?: InkCaptureTool;
  /**
   * Disables capture: the canvas replays pageData only; every pointer
   * gesture is ignored and nothing commits (replay/read-only mode).
   */
  disabled?: boolean;
  /** Ink color for pen strokes (default #1A1A1A). */
  color?: string;
  /** Pen width in canonical page units (default 6). */
  strokeSize?: number;
  /** Finger-drawing toggle; false = touch rejected once a pen is seen. */
  fingerDrawingEnabled?: boolean;
  /**
   * Fired once per mounted session when a pen pointer passes palm rejection
   * (the screen shows the finger-drawing toggle only after this, since it
   * has no effect on finger-only devices).
   */
  onPenSeen?: () => void;
  /**
   * Fired whenever the number of strokes the canvas sees on the page changes
   * (pageData updates). Useful for enabling undo/clear affordances without
   * mirroring the page state.
   */
  onStrokeCountChange?: (strokeCount: number) => void;
  /**
   * react-native entry only. 'auto' (default) picks the Android front
   * -buffered wet-ink arm on API 29+ when available and the gesture-handler
   * arm otherwise; 'rngh' forces the gesture-handler arm; 'glfbr' requests
   * the wet-ink arm (still gated by availability + runtime init).
   */
  captureArm?: InkCaptureArm;
  /**
   * react-native entry only. E-ink optimization: 'auto' (default) coarsens
   * the live-path throttle on detected Onyx/BOOX panels and omits the page
   * shadow; 'on' forces that behavior on any device; 'off' disables it.
   */
  einkMode?: InkEinkMode;
  /** Injected page/host styling; see InkThemeConfig. */
  theme?: InkThemeConfig;
  /**
   * Screen-reader name for the drawing surface. The capture host always
   * renders an image role; without a label screen readers announce an
   * unnamed image, so prefer providing one.
   */
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Replay-only ink view contract: deterministic stroke replay from stored
 * page data; no interaction, no callbacks. Implementations scale the
 * canonical page to the full available width (responsive; a fixed-width
 * variant returns when a caller exists).
 */
export interface InkViewProps {
  pageData: InkPageData | null;
  /** Injected page styling (pageBackground, pageBorderRadius). */
  theme?: InkThemeConfig;
  /** Screen-reader name; the view always renders an image role. */
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Ink-page-to-PNG render contract for AI-vision paths. One PNG per ink
 * page, request-transient (never persisted). Pure types plus one pure
 * sizing helper: the platform implementations live in the platform entries,
 * and no React or react-native import reaches this module.
 */

/** Options for renderInkPageToPng; all optional. */
export interface RenderInkPageToPngOptions {
  /**
   * Downscale ceiling for the rendered page height in px (pure downscale,
   * never upscale past the canonical page). Default DEFAULT_RENDER_MAX_HEIGHT_PX.
   */
  maxHeightPx?: number;
  /** Page background fill (default DEFAULT_RENDER_BACKGROUND). */
  background?: string;
  /** Output mime type (default DEFAULT_RENDER_FORMAT; PNG recommended). */
  format?: string;
}

/** Default render height ceiling (vision-input friendly). */
export const DEFAULT_RENDER_MAX_HEIGHT_PX = 3072;

/** Default rendered-page background. */
export const DEFAULT_RENDER_BACKGROUND = INK_PAGE_BACKGROUND_DEFAULT;

/** Default rendered-page mime type. */
export const DEFAULT_RENDER_FORMAT = 'image/png';

/**
 * Typed reasons a page render can fail: a failed render SKIPS the page with
 * a visible notice and never hard-fails the caller. The caller catches the
 * class, never branching on the reason; the reason exists so the failure is
 * typed and diagnostic, and tsc pins the members at the throw sites.
 */
export type InkRenderErrorReason = 'capture_failed' | 'empty_page' | 'invalid_max_height_px';

/**
 * Typed seam error for the ink-to-PNG render (degradation contract). The
 * message is diagnostic detail, never user copy.
 */
export class InkRenderError extends Error {
  readonly reason: InkRenderErrorReason;

  constructor(reason: InkRenderErrorReason, message?: string) {
    super(message ?? reason);
    this.name = 'InkRenderError';
    this.reason = reason;
  }
}

/** One rendered ink page: raw base64 (no data-URL prefix). */
export interface InkRenderedPage {
  base64: string;
}

export type RenderInkPageToPng = (strokes: InkStroke[], options?: RenderInkPageToPngOptions) => Promise<InkRenderedPage>;

/**
 * Props for InkVisionCaptureHost: the mounted off-screen host the native
 * renderInkPageToPng snapshots through. The web entry accepts the same
 * contract (its render is imperative offscreen canvas work, so the host is
 * a parity stub). Both entries always render an image role.
 */
export interface InkVisionCaptureHostProps {
  /** Injected page styling for the rendered page (pageBackground). */
  theme?: InkThemeConfig;
}

/**
 * Canonical page downscaled so heightPx <= maxHeightPx (pure downscale,
 * never upscale past the canonical page; aspect ratio preserved). SSOT for
 * both platform implementations and the mobile capture-host sizing, so a
 * rendered page can never exceed the caller's height budget on either
 * platform. Non-positive or non-finite ceilings are a caller bug, not a
 * clamping case (they would silently render a 1x1 PNG): rejected with the
 * typed InkRenderError reason 'invalid_max_height_px'.
 */
export function inkPageRenderSize(maxHeightPx: number): { widthPx: number; heightPx: number } {
  if (!Number.isFinite(maxHeightPx) || maxHeightPx <= 0) {
    throw new InkRenderError(
      'invalid_max_height_px',
      `maxHeightPx must be a positive finite number, got ${String(maxHeightPx)}`,
    );
  }
  const scale = Math.min(1, maxHeightPx / INK_PAGE_HEIGHT);
  return {
    widthPx: Math.max(1, Math.round(INK_PAGE_WIDTH * scale)),
    heightPx: Math.max(1, Math.round(INK_PAGE_HEIGHT * scale)),
  };
}

/**
 * Stroke-shape SSOT for BOTH capture arms (web + native): the active tool +
 * pen color + configured pen width + themed eraser color resolve to the
 * stroke shape a capture arm previews and commits. The whole-stroke eraser
 * previews and commits PEN ink for drags (its tap case resolves to an
 * eraseTap before any shape is needed), so it maps to 'pen' here; the
 * stored-shape function (activeStrokeShape) rejects 'eraser' by contract.
 * The pen width follows the `strokeSize` prop; the area eraser keeps its
 * fixed brush width regardless of it.
 */
export function strokeShapeFor(
  props: Pick<InkCanvasProps, 'tool' | 'color' | 'strokeSize'>,
  eraserColor: string,
): ActiveStrokeShape {
  const tool: InkCaptureTool = props.tool ?? DEFAULT_CAPTURE_TOOL;
  return activeStrokeShape(
    tool === 'eraser' ? 'pen' : tool,
    props.color ?? INK_DEFAULT_COLOR,
    eraserColor,
    props.strokeSize ?? DEFAULT_INK_STROKE_SIZE,
  );
}

// Re-exports so package-root consumers can resolve every prop type from ONE
// import home without reaching into model internals.
export { INK_PAGE_BACKGROUND_DEFAULT as DEFAULT_PAGE_BACKGROUND, DEFAULT_CAPTURE_TOOL, DEFAULT_INK_STROKE_SIZE, INK_DEFAULT_COLOR };
