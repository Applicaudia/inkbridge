"use strict";
/**
 * Props contracts shared by the platform ink implementations (web canvas and
 * react-native capture/replay). ONE ink import home: the platform entries and
 * their consumers import these pure types from the package root or
 * `@applicaudia/inkbridge/core`; no second types module. Platform-neutral: no
 * react or react-native imports, so both jest suites typecheck the contract.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.INK_DEFAULT_COLOR = exports.DEFAULT_INK_STROKE_SIZE = exports.DEFAULT_CAPTURE_TOOL = exports.DEFAULT_PAGE_BACKGROUND = exports.InkRenderError = exports.DEFAULT_RENDER_FORMAT = exports.DEFAULT_RENDER_BACKGROUND = exports.DEFAULT_RENDER_MAX_HEIGHT_PX = exports.DEFAULT_INK_THEME = void 0;
exports.resolveInkTheme = resolveInkTheme;
exports.inkPageRenderSize = inkPageRenderSize;
exports.strokeShapeFor = strokeShapeFor;
const model_1 = require("./model");
Object.defineProperty(exports, "DEFAULT_CAPTURE_TOOL", { enumerable: true, get: function () { return model_1.DEFAULT_CAPTURE_TOOL; } });
Object.defineProperty(exports, "DEFAULT_INK_STROKE_SIZE", { enumerable: true, get: function () { return model_1.DEFAULT_INK_STROKE_SIZE; } });
Object.defineProperty(exports, "INK_DEFAULT_COLOR", { enumerable: true, get: function () { return model_1.INK_DEFAULT_COLOR; } });
Object.defineProperty(exports, "DEFAULT_PAGE_BACKGROUND", { enumerable: true, get: function () { return model_1.INK_PAGE_BACKGROUND_DEFAULT; } });
/**
 * Neutral default theme. Deliberately not any product palette: neutral grays
 * and a subtle elevation-2-class shadow.
 */
exports.DEFAULT_INK_THEME = {
    pageBackground: model_1.INK_PAGE_BACKGROUND_DEFAULT,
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
function resolveInkTheme(theme) {
    if (!theme)
        return exports.DEFAULT_INK_THEME;
    return {
        pageBackground: theme.pageBackground ?? exports.DEFAULT_INK_THEME.pageBackground,
        pageBorder: theme.pageBorder ?? exports.DEFAULT_INK_THEME.pageBorder,
        pageBorderRadius: theme.pageBorderRadius ?? exports.DEFAULT_INK_THEME.pageBorderRadius,
        pageShadow: theme.pageShadow === undefined ? exports.DEFAULT_INK_THEME.pageShadow : theme.pageShadow,
        hostBackground: theme.hostBackground ?? exports.DEFAULT_INK_THEME.hostBackground,
    };
}
/** Default render height ceiling (vision-input friendly). */
exports.DEFAULT_RENDER_MAX_HEIGHT_PX = 3072;
/** Default rendered-page background. */
exports.DEFAULT_RENDER_BACKGROUND = model_1.INK_PAGE_BACKGROUND_DEFAULT;
/** Default rendered-page mime type. */
exports.DEFAULT_RENDER_FORMAT = 'image/png';
/**
 * Typed seam error for the ink-to-PNG render (degradation contract). The
 * message is diagnostic detail, never user copy.
 */
class InkRenderError extends Error {
    constructor(reason, message) {
        super(message ?? reason);
        this.name = 'InkRenderError';
        this.reason = reason;
    }
}
exports.InkRenderError = InkRenderError;
/**
 * Canonical page downscaled so heightPx <= maxHeightPx (pure downscale,
 * never upscale past the canonical page; aspect ratio preserved). SSOT for
 * both platform implementations and the mobile capture-host sizing, so a
 * rendered page can never exceed the caller's height budget on either
 * platform. Non-positive or non-finite ceilings are a caller bug, not a
 * clamping case (they would silently render a 1x1 PNG): rejected with the
 * typed InkRenderError reason 'invalid_max_height_px'.
 */
function inkPageRenderSize(maxHeightPx) {
    if (!Number.isFinite(maxHeightPx) || maxHeightPx <= 0) {
        throw new InkRenderError('invalid_max_height_px', `maxHeightPx must be a positive finite number, got ${String(maxHeightPx)}`);
    }
    const scale = Math.min(1, maxHeightPx / model_1.INK_PAGE_HEIGHT);
    return {
        widthPx: Math.max(1, Math.round(model_1.INK_PAGE_WIDTH * scale)),
        heightPx: Math.max(1, Math.round(model_1.INK_PAGE_HEIGHT * scale)),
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
function strokeShapeFor(props, eraserColor) {
    const tool = props.tool ?? model_1.DEFAULT_CAPTURE_TOOL;
    return (0, model_1.activeStrokeShape)(tool === 'eraser' ? 'pen' : tool, props.color ?? model_1.INK_DEFAULT_COLOR, eraserColor, props.strokeSize ?? model_1.DEFAULT_INK_STROKE_SIZE);
}
