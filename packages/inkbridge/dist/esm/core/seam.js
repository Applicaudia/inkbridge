/**
 * Props contracts shared by the platform ink implementations (web canvas and
 * react-native capture/replay). ONE ink import home: the platform entries and
 * their consumers import these pure types from the package root or
 * `@applicaudia/inkbridge/core`; no second types module. Platform-neutral: no
 * react or react-native imports, so both jest suites typecheck the contract.
 */
import { DEFAULT_CAPTURE_TOOL, DEFAULT_INK_STROKE_SIZE, INK_DEFAULT_COLOR, INK_PAGE_BACKGROUND_DEFAULT, INK_PAGE_HEIGHT, INK_PAGE_WIDTH, } from './model';
/**
 * Neutral default theme. Deliberately not any product palette: neutral grays
 * and a subtle elevation-2-class shadow.
 */
export const DEFAULT_INK_THEME = {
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
export function resolveInkTheme(theme) {
    if (!theme)
        return DEFAULT_INK_THEME;
    return {
        pageBackground: theme.pageBackground ?? DEFAULT_INK_THEME.pageBackground,
        pageBorder: theme.pageBorder ?? DEFAULT_INK_THEME.pageBorder,
        pageBorderRadius: theme.pageBorderRadius ?? DEFAULT_INK_THEME.pageBorderRadius,
        pageShadow: theme.pageShadow === undefined ? DEFAULT_INK_THEME.pageShadow : theme.pageShadow,
        hostBackground: theme.hostBackground ?? DEFAULT_INK_THEME.hostBackground,
    };
}
/** Default render height ceiling (vision-input friendly). */
export const DEFAULT_RENDER_MAX_HEIGHT_PX = 3072;
/** Default rendered-page background. */
export const DEFAULT_RENDER_BACKGROUND = INK_PAGE_BACKGROUND_DEFAULT;
/** Default rendered-page mime type. */
export const DEFAULT_RENDER_FORMAT = 'image/png';
/**
 * Typed seam error for the ink-to-PNG render (degradation contract). The
 * message is diagnostic detail, never user copy.
 */
export class InkRenderError extends Error {
    constructor(reason, message) {
        super(message ?? reason);
        this.name = 'InkRenderError';
        this.reason = reason;
    }
}
/**
 * Canonical page downscaled so heightPx <= maxHeightPx (pure downscale,
 * never upscale past the canonical page; aspect ratio preserved). SSOT for
 * both platform implementations and the mobile capture-host sizing, so a
 * rendered page can never exceed the caller's height budget on either
 * platform.
 */
export function inkPageRenderSize(maxHeightPx) {
    const scale = Math.min(1, maxHeightPx / INK_PAGE_HEIGHT);
    return {
        widthPx: Math.max(1, Math.round(INK_PAGE_WIDTH * scale)),
        heightPx: Math.max(1, Math.round(INK_PAGE_HEIGHT * scale)),
    };
}
// Re-exports so package-root consumers can resolve every prop type from ONE
// import home without reaching into model internals.
export { INK_PAGE_BACKGROUND_DEFAULT as DEFAULT_PAGE_BACKGROUND, DEFAULT_CAPTURE_TOOL, DEFAULT_INK_STROKE_SIZE, INK_DEFAULT_COLOR };
