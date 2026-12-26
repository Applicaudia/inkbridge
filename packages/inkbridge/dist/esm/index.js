/**
 * Package root (web/default entry). Re-exports the web canvas
 * implementations plus every core type and helper, so web consumers import
 * everything from '@applicaudia/inkbridge'. React-native consumers resolve
 * './native/index.js' through the react-native export condition.
 */
export * from './core/index.js';
export { InkCanvas, InkView, InkVisionCaptureHost, renderInkPageToPng, } from './web/ink.js';
