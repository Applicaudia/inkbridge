# inkbridge M1 notes — premise verification (M1.1, 2026-12-26)

Verified against the source product repo (READ-ONLY) before any port. Actual
paths differ from the register where noted; no premise FAILED. Internal
product paths, line numbers, and requirement ids are intentionally kept out
of this public repo (public-repo hygiene, M1 fix round); the descriptions
below name surfaces, not file locations.

## Register verification

| # | Premise | Result |
|---|---------|--------|
| 1 | seam exports InkCanvasProps/InkViewProps/InkRenderError/RenderInkPageToPng/inkPageRenderSize | CONFIRMED in the source product's shared ink seam module (register path shallower than actual) |
| 2 | Only core product coupling = the product surface color token for the area-eraser color | CONFIRMED in the source product's ink model. Value chain resolves to plain white ('#FFFFFF'). Parity is now pinned lib-side by the eraser-color derivation tests (strokeGeometry suite); the product pins its own parity test product-side |
| 3 | Both platform abstractions export identical set; mobile singleton capture slot | CONFIRMED: both export InkView, InkCanvas, renderInkPageToPng, InkVisionCaptureHost. The mobile capture host keeps a module-level singleton slot (host view + notification callback + serialization chain), ported into the native entry |
| 4 | GLFBR Android-only, API-29 gate, events onStrokeEnd/onInitResult | CONFIRMED: GLFBR_MIN_API=29 in the source mobile abstraction; both events exported through the view manager's custom direct event types. The lab variant keeps a raw-px contract and stays product-side |
| 5 | Codec strict decode, fixed reason set, no version field | CONFIRMED in the source codec. Reasons at M1: not_json, shape, page_size, stroke_id, tool, color, size, points_shape, coord, pressure, notebook_budget. The M1 fix round dropped 'notebook_budget' (budget check is product-side per ADR) and added 'unknown_strokes' + the 128-char stroke-id cap — the format is pre-release, so the cheapest moment to change the reason set |
| 6 | InkLab Kotlin imports the production ink line renderer; manual package registration | CONFIRMED: the lab view imports the production renderer class; the product app registers the ink packages manually in its main application class. Migration deletes the manual registrations and points the lab view at the LIB's renderer class |
| 7 | Mobile helpers exported-for-tests only | CONFIRMED: PAGE_MARGIN_PX, the pointer-type mappers, the shared gesture-end resolution, the page-rect scale helper, and the gesture test id have no screen consumers |
| 8 | visionCaps stays product-side | CONFIRMED: the product keeps a vision-caps module (page budgets, per-part/total base64 budgets, max page height, mime type, page planning). The lib takes its render defaults inline (3072 px height ceiling / 'image/png') as render options defaults |

## Delta findings (new, affect the port)

- **Proguard**: the product's proguard rules have NO ink/glfbr rules (debug builds unminified). The lib must SHIP consumer proguard rules keeping the GLFBR view manager + the event-emitter path — this is the "verify keep rules cover event emitters" item; answer = they didn't exist, we added them in M1.6.
- **Jest mocks needed in lib**: react-native-svg stub (forwardRef Svg/Path), react-native-view-shot captureRef mock; the gesture-handler jest setup + jest utils drive the Pan gesture. The RN preset default platform must be flipped to android per-suite (the GLFBR suite pattern).
- **Product styling values for the record (M2 injection source)**: surface white; raised background #F1F5F9; outline = the product's strong line token; small radius 6 / medium radius 8; shadow elevation 2 = RN {shadowColor #000, offset {0,2}, opacity 0.25, radius 3.84, elevation 2} / web '0px 2px 3.84px rgba(0,0,0,0.25)'. The lib's neutral theme defaults mirror the *shape*, not these values.
- **Uuid generation** in the product = crypto.randomUUID with a hex fallback — ported INTO the lib as the stroke-id owner (locked decision).
- **Tests found**: codec (198), stroke geometry (155), web ink (154), mobile ink (746), GLFBR (526). Storage tests stay product (storage is product-side). Budget tests for the notebook total cap stay product-side (mirror-check vs the backup contract's restore cap).
- **Web ink uses the RN-web View only as a DOM host + RN a11y props** — replacing with plain `<div role="img" aria-label tabIndex=0>` is a clean drop (locked decision). Web renderInkPageToPng + InkVisionCaptureHost (null stub) are RN-free already apart from the View host.
- **Shape builder consumed at 4 sites** (web live + commit, RNGH live + commit, GLFBR live props + commit). Reshape: one seam-level `strokeShapeFor(props, eraserColor)` SSOT (M1 fix round moved it out of the native entry into core, both arms consume it).

## Tool union split (locked decision)

- Capture prop union `InkCaptureTool = 'pen' | 'eraser' | 'areaEraser'` (default 'pen'); `tool='eraser'` = whole-stroke tap eraser (replaces eraserActive=true).
- Stored/codec union stays `InkTool = 'pen' | 'areaEraser'` (INK_TOOL_VALUES): eraser taps never commit strokes, so 'eraser' must never enter stored data. Codec strictness unchanged.

## Emulator smoke result (M1.G3, pixel_5_arm64 API 36, 2026-12-26)

- App boots via Metro (906 modules), no crashes, no RedBox after bundle load.
- InkCanvas mounts the GLFBR arm by default (API 36 >= 29 + native view resolves through autolinking); page-rect SurfaceView sized to the fitted page.
- RNGH arm: two strokes committed end-to-end through the shared gesture decision (onStrokeCountChange readout "strokes: 2"); captureArm switcher works auto -> rngh -> glfbr and back.
- KNOWN LIMITATION (pending owner device verification): the GLFBR arm mounts but its stroke-end commit is not observable on the emulator. No EGL/GL errors in logcat; hypothesis: software-GL emulator + Fabric interop legacy ViewManager events + synthetic finger input. The native interop event delivery was device-proven by the product ink lab (owner device data 2026-11-01) and the JS decision path is unit-covered (162 tests after the fix round). Verify on a real Boox/pen device before M3 npm publish.

## M1 fix round — review evidence (2026-12-26)

Three independent reviews of the M1 build returned FIX-FIRST and their merged
findings (23) were fixed in this round:

- **Codex CLI review** (3 P1): web eraser drag crash (PreconditionError — the
  web arm bypassed the eraser->pen mapping the native arm had), Node ESM
  entries unresolvable (extensionless dist/esm specifiers), strokeSize prop
  ignored by both capture arms.
- **M1.G2 gate reviewer** (CI): the pnpm setup action pinned a second pnpm
  version alongside packageManager (setup refused everywhere), and the jest
  invocation forwarded `--ci` as a positional test pattern ("No tests
  found") — CI never went green once.
- **Skilled TS review** (P2/P3): web arm had zero interaction tests; palm
  rejection reset on theme change; native PNG render ignored
  options.background; eraser hit-test missed segment midpoints; disabled
  Android canvas still showed wet ink; letterbox downs drew on the paper
  edge; plus codec reason/id-cap/render-size nits, examples never linted,
  committed example dist, and a duplicate-host singleton steal.

Fix-round verification: tsc strict green, eslint green (lib + examples now
linted), jest 162/162 (8 suites, +37 tests incl. the new jsdom web
interaction suite), web-demo build green, fresh dist committed with a
Node ESM/CJS import smoke of every entry, and a CI dist-freshness guard.

## Emulator smoke repeat (M1 fix round, pixel_5_arm64 API 36, 2026-12-26)

- Fresh install of the same debug APK + Metro bundle (906 modules), boot clean.
- RNGH arm (pinned via the captureArm switcher): a deliberate stroke commits
  END-TO-END — visible on the capture canvas AND replayed by InkView from
  the committed pageData.
- Arm switcher: auto -> rngh -> glfbr all took effect (active-pill state
  observed on each switch); committed strokes survive every switch.
- GLFBR arm: five synthetic-input swipes committed early in the boot (while
  the arm readout showed captureArm=auto -> glfbr), but a later deliberate
  GLFBR swipe did not commit — the delivery is flaky on the emulator and
  consistent with the recorded M1.G3 limitation above. GLFBR stroke-end
  device verification stays the recorded M3 owner-device gate; nothing in
  this round claims it.
- One system-process ANR occurred under heavy host load (CI watch + Metro +
  emulator concurrently on one machine); the app recovered and was fully
  responsive afterwards (the RNGH end-to-end proof ran after recovery).
  Not attributed to the app.
