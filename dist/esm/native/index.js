/**
 * Native (react-native) entry. Resolved through the react-native export
 * condition on the package root. Re-exports the react-native canvas
 * implementations plus every core type and helper.
 */
export * from '../core/index.js';
export { InkCanvas, InkView, InkVisionCaptureHost, renderInkPageToPng, } from './ink.js';
