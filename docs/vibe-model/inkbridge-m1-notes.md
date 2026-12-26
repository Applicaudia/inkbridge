# inkbridge M1 notes — premise verification (M1.1, 2026-12-26)

Verified against `/Volumes/Projects/dev/closedloop_dev` (READ-ONLY) before any port. Actual paths differ from the register where noted; no premise FAILED.

## Register verification

| # | Premise | Result |
|---|---------|--------|
| 1 | seam exports InkCanvasProps/InkViewProps/InkRenderError/RenderInkPageToPng/inkPageRenderSize | CONFIRMED at `src/sharedSrc/src/ink/seam.ts:27,75,96,102,117,126` (register path `src/ink/…` = actually `src/sharedSrc/src/ink/…`) |
| 2 | Only core product coupling = closedloopColors.surface for INK_AREA_ERASER_COLOR | CONFIRMED `src/sharedSrc/src/ink/model.ts:64`. Value chain: `surface = lightTokens.bgSurface = '#FFFFFF'` (colors.ts:174, 47). Parity pinned by `strokeGeometry.test.ts:108-115` (asserts `=== closedloopColors.surface === '#FFFFFF'`) |
| 3 | Both abstractions export identical set; mobile singleton capture slot | CONFIRMED: both export InkView, InkCanvas, renderInkPageToPng, InkVisionCaptureHost. Singleton slot at mobile ink.tsx:1105-1123 (`captureHostView`, `notifyCaptureHost`, `captureChain`) |
| 4 | GLFBR Android-only, API-29 gate, events onStrokeEnd/onInitResult | CONFIRMED: GLFBR_MIN_API=29 (mobile ink.tsx:759); events in InkGlfbrViewManager.kt companion (lines 52-53) exported via getExportedCustomDirectEventTypeConstants (40-44). Lab variant keeps raw-px contract, stays product (inklab/) |
| 5 | Codec strict decode, 11 reasons, no version field | CONFIRMED codec.ts:30-41: not_json, shape, page_size, stroke_id, tool, color, size, points_shape, coord, pressure, notebook_budget. No version field |
| 6 | InkLab Kotlin imports production InkLineRenderer; MainApplication manual registration | CONFIRMED: InkLabGlfbrView.kt imports `loopcloser.ink.InkLineRenderer`; MainApplication.kt:28 (InkLabPackage), :30 (InkPackage) |
| 7 | Mobile helpers exported-for-tests only | CONFIRMED: PAGE_MARGIN_PX, nativePointerTypeToPolicy, motionEventToolTypeToPolicy, resolveStrokeGestureEnd, pageRectScaleForHost, PAN_GESTURE_TEST_ID — no screen consumers found |
| 8 | visionCaps stays product-side | CONFIRMED: shim re-exports visionCaps.mjs/d.mts (INK_VISION_MAX_PAGES, per-part/total base64 budgets, INK_VISION_PAGE_MAX_HEIGHT_PX=3072, INK_VISION_MIME_TYPE='image/png', planInkVisionPages). Lib takes defaults inline (3072 / 'image/png') as render options defaults |

## Delta findings (new, affect the port)

- **Proguard**: product `proguard-rules.pro` has NO ink/glfbr rules (debug builds unminified). The lib must SHIP consumer proguard rules keeping `InkGlfbrViewManager` + the event-emitter path (`InkGlfbrView.emitEvent` / RCTEventEmitter receiveEvent) — this is the "verify keep rules cover event emitters" item; answer = they don't exist yet, we add them in M1.6.
- **Jest mocks needed in lib**: react-native-svg stub (forwardRef Svg/Path), react-native-view-shot captureRef mock; RNGH jestSetup + jest-utils drive the Pan gesture. RN preset default platform must be flipped to android per-suite (inkGlfbr.test.tsx pattern).
- **Product styling values for the record (M2 injection source)**: surface #FFFFFF, bgRaised #F1F5F9, outline=lightTokens.lineStrong, borderRadius.small=6 / medium=8, shadow elevation 2 = RN {shadowColor #000, offset {0,2}, opacity 0.25, radius 3.84, elevation 2} / web '0px 2px 3.84px rgba(0,0,0,0.25)'. The lib's neutral theme defaults mirror the *shape*, not these values.
- **uuidUtils.generateRandomUuid** = crypto.randomUUID with hex-fallback — port INTO the lib as the stroke-id owner (locked decision).
- **Tests found**: inkCodec.test.ts (198), strokeGeometry.test.ts (155), web ink.test.ts (154), mobile ink.test.tsx (746), inkGlfbr.test.tsx (526). inkNotesStorage tests stay product (storage is product-side). Budget tests for INK_NOTEBOOK_TOTAL_MAX_CHARS + validateInkDocSize stay product-side (mirror-check vs RESTORE_MAX_PAYLOAD_JSON_BYTES lives in the backup contract).
- **Dependency versions to peer-range**: react 19.1.0, react-native 0.81.5, react-native-svg ^15.15.1, react-native-gesture-handler ^2.28.0, react-native-view-shot ^6.2.1, perfect-freehand ^1.2.2 (runtime dep).
- **Web ink.tsx uses RNW `View` only as a DOM host + RN a11y props** — replacing with plain `<div role="img" aria-label tabIndex=0>` is a clean drop (locked decision). Web renderInkPageToPng + InkVisionCaptureHost (null stub) are RN-free already apart from View host.
- **activeStrokeShape(areaEraserActive, penColor)** consumed at 4 sites (web live + commit, RNGH live + commit via liveStroke, GLFBR live props + commit). Reshape: `activeStrokeShape(tool: InkCaptureTool, color: string, eraserColor: string)`.

## Tool union split (locked decision)

- Capture prop union `InkCaptureTool = 'pen' | 'eraser' | 'areaEraser'` (default 'pen'); `tool='eraser'` = whole-stroke tap eraser (replaces eraserActive=true).
- Stored/codec union stays `InkTool = 'pen' | 'areaEraser'` (INK_TOOL_VALUES): eraser taps never commit strokes, so 'eraser' must never enter stored data. Codec strictness unchanged.

## Emulator smoke result (M1.G3, pixel_5_arm64 API 36, 2026-12-26)

- App boots via Metro (906 modules), no crashes, no RedBox after bundle load.
- InkCanvas mounts the GLFBR arm by default (API 36 >= 29 + native view resolves through autolinking); page-rect SurfaceView sized to the fitted page.
- RNGH arm: two strokes committed end-to-end through the shared gesture decision (onStrokeCountChange readout "strokes: 2"); captureArm switcher works auto -> rngh -> glfbr and back.
- KNOWN LIMITATION (pending owner device verification): the GLFBR arm mounts but its stroke-end commit is not observable on the emulator. No EGL/GL errors in logcat; hypothesis: software-GL emulator + Fabric interop legacy ViewManager events + synthetic finger input. The native interop event delivery was device-proven by the product ink lab (owner device data 2026-11-01) and the JS decision path is unit-covered (125 tests). Verify on a real Boox/pen device before M3 npm publish.
