"use strict";
/**
 * Package root (web/default entry). Re-exports the web canvas
 * implementations plus every core type and helper, so web consumers import
 * everything from '@applicaudia/inkbridge'. React-native consumers resolve
 * './native/index.js' through the react-native export condition.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderInkPageToPng = exports.InkVisionCaptureHost = exports.InkView = exports.InkCanvas = void 0;
__exportStar(require("./core"), exports);
var ink_1 = require("./web/ink");
Object.defineProperty(exports, "InkCanvas", { enumerable: true, get: function () { return ink_1.InkCanvas; } });
Object.defineProperty(exports, "InkView", { enumerable: true, get: function () { return ink_1.InkView; } });
Object.defineProperty(exports, "InkVisionCaptureHost", { enumerable: true, get: function () { return ink_1.InkVisionCaptureHost; } });
Object.defineProperty(exports, "renderInkPageToPng", { enumerable: true, get: function () { return ink_1.renderInkPageToPng; } });
