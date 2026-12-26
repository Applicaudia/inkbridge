# Plan: inkbridge OSS extraction

Extract LoopCloser ink subsystem to `github.com/Applicaudia/inkbridge` (`@applicaudia/inkbridge`, MIT), full migration, zero copies. ADR 0016 = decision SSOT. Grilled decisions 2026-12-26: scope = core + canvas components; GLFBR ships in RN package; single package exports-based; Expo + web examples; InkLab stays product-only; storage stays product-side.

Consultant folds (2026-12-26, folded into checklists): `/impeccable` (API reshape, theme boundary, a11y, demo bar) + `/improve-codebase-architecture` (F1-F32: package exports shape, functions wiring, visionCaps disposition, InkLab Kotlin import direction, dep mechanics). Key deltas from first draft:
- Import the package name directly; do NOT re-point `@common/ink`/`@abstractions/ink` aliases. `@abstractions/ink` alias + jest `__mocks__/ink.tsx` passthrough are DELETED (F1, F2).
- `visionCaps.{ts,mjs,d.mts}` stays product-side (moves out of `src/ink/` to `@common/` root, never enters the lib). Lib render fn takes `options?: { maxHeightPx?, background? }` (F21, F26).
- Product-side constants move OUT of lib model: `INK_PAGE_DOC_ID`, `INK_NOTEBOOK_TOTAL_MAX_CHARS`, `validateInkDocSize` (notebook budget) go to product `@common/notebook/`; `INK_PAGE_DATA_MAX_CHARS` stays in lib codec (F27).
- Lib ships compiled `dist` for ALL entries incl. react-native; exports map + legacy `main`/`module`/`types`/`react-native` fields (F3, F14, F15). Commit dist until M3.
- peerDependencies-only (react, react-native, svg, RNGH, view-shot); only runtime dep `perfect-freehand`. Installed in BOTH package roots pinned to same ref (F23, F24).
- InkLab: only real coupling is Kotlin `InkLabGlfbrView.kt:19` importing `InkLineRenderer`; product lab imports the LIB's renderer class. TS "shared helpers" in mobile ink.tsx are exported-for-tests only; they move with the impl, tests move to lib repo. Delete manual `InkPackage()` registration in MainApplication.kt same milestone (F9-F11).
- Public API reshape (impeccable P1s): `tool?: 'pen'|'eraser'|'areaEraser'` union replaces eraser booleans; `disabled`; `strokeSize?` (default 6); `fingerDrawingEnabled?` default false; `color?` default `#1A1A1A`; single `theme: InkThemeConfig` prop (pageBackground, pageBorder, pageBorderRadius, pageShadow nullable, hostBackground); eraser color defaults to theme.pageBackground (parity test product-side); lib owns stroke-id generation (crypto.randomUUID + fallback); `onStrokeCountChange?`; `captureArm?: 'auto'|'rngh'|'glfbr'`; `einkMode?: 'auto'|'on'|'off'`; renderInkPageToPng unified signature + format option; a11y: always render image role, label required-ish for InkCanvas, a11y on InkView, focusable web canvas + documented text-alternative path; document single-host rule for InkVisionCaptureHost.

Local repo home: `/Volumes/Projects/dev/inkbridge`.

## Epic Milestone Progression

- [x] M1: inkbridge repo scaffold + library code (core, web canvas, RN canvas, GLFBR native port, examples, unit tests, CI) — landed 58b4fc1 + gates commit; jest 125/125, tsc/eslint/example gates green, Android assembleDebug green, emulator smoke: RNGH arm commits end-to-end; GLFBR arm mounts (native module autolinks, resolves, SurfaceView sized to page rect) but stroke-end commit not observable on the emulator (software GL + Fabric interop + synthetic finger input); device proof carried by the product ink lab, flagged pending owner device verification
- [ ] M2: LoopCloser full migration (delete copies, swap to package imports, sanity suites + e2e green, REQ-INK Source paths updated)
- [ ] M3: publish (@applicaudia/inkbridge npm publish, swap git dep to npm dep, drop committed dist, public repo docs) [owner-gated]

## M1: inkbridge repo scaffold + library code

Down the V:
- [x] M1.1 Verify premises from discovery + consultant findings against tree (seam exports, model constants incl. which constants split product/lib, abstractions import sets, GLFBR event contract, InkLab Kotlin import direction) before any code moves — results in docs/vibe-model/inkbridge-m1-notes.md
- [x] M1.2 Scaffold repo: pnpm workspaces (lib + examples), MIT LICENSE, README skeleton; gh repo create Applicaudia/inkbridge --public, push milestone commits to main as they land (repo PUBLIC from creation, user decision 2026-12-26) — repo pre-existed; workspace + LICENSE + README in place
- [x] M1.2b Guardrails (user directive 2026-12-26): strict tsconfig everywhere; lib-local DbC contracts module (requires/checks/ensures/softCheck ported minimal, zero product imports; codec boundary validators stay always-on); eslint flat config porting repo guardrails where practical (import boundaries core-vs-abstractions, no stray product aliases, named-constants convention); codec/geometry boundary validators enforced at public API surface
- [x] M1.2c CI (GitHub Actions, public repo): lint + tsc strict + jest on push/PR; example typecheck + web demo build; Android assembleDebug of Expo example (proves GLFBR Kotlin compiles against lib module) as PR job; all gates green = merge criterion; commit dist until M3 so consumers install without build toolchain
- [x] M1.3 Port `core/`: model.ts (eraser color parameterized; DROP INK_PAGE_DOC_ID + INK_NOTEBOOK_TOTAL_MAX_CHARS, they stay product-side), codec.ts (keep INK_PAGE_DATA_MAX_CHARS; drop validateInkDocSize notebook-budget part product-side), strokeGeometry.ts, palmRejection.ts, seam contracts reshaped per impeccable P1s (tool union, disabled, strokeSize, theme config, optional color/fingerDrawing, onStrokeCountChange, captureArm, einkMode, unified render signature). Lib owns stroke-id generation.
- [x] M1.4 Port `abstractions/web` ink.tsx: plain <div> host (F17 decided); strip closedloopColors/spacing/shadows/uuidUtils; theme prop; a11y per impeccable P1s (image role always, focusable canvas); renderInkPageToPng options param {maxHeightPx?, background?, format?}
- [x] M1.5 Port `abstractions/native` ink.tsx: RNGH+SVG arm + GLFBR wiring; strip product imports incl. visionCaps; helpers exported-for-tests moved along (PAGE_MARGIN_PX, nativePointerTypeToPolicy, motionEventToolTypeToPolicy, resolveStrokeGestureEnd, pageRectScaleForHost, strokeSampleIntervalMs, PAN_GESTURE_TEST_ID); tests moved to lib repo
- [x] M1.6 Port GLFBR Kotlin (InkGlfbrView, InkLineRenderer, InkGlfbrViewManager, InkPackage) as autolinked RN library module, renamed package `se.applicaudia.inkbridge`; proguard keep rules ADDED (consumer-rules.pro — product repo had none, premise register resolved to "lib ships its own"); EXCLUDE InkLab* native variants (they stay product) — gradle compile proof pending M1.G3 assembleDebug
- [x] M1.7 Package shape: exports map (types first, react-native before default) + legacy main/module/types/react-native fields; peerDependencies-only except perfect-freehand; compiled dist for all entries incl. react-native (CJS default + ESM import condition — rollup/vite cannot statically see named exports through CJS __exportStar, dual build is the standard fix); dist committed until M3
- [x] M1.8 Unit tests ported (codec, palmRejection via seam suite, strokeGeometry, seam/contracts, web render, mobile arm ink.test.tsx, inkGlfbr.test.tsx) green in lib repo: 125 tests / 7 suites
- [x] M1.9 Example apps: Expo example (capture with tone swatches, whole+area eraser, undo/clear, palm-rejection + pen-seen gating, InkView replay beside canvas, PNG export, codec round-trip import, GLFBR vs RNGH arm readout via captureArm, einkMode switcher, theme switcher proving injected styling, disabled state, typed InkRenderError demo, honest ~30-line AsyncStorage session persistence) + web demo (pointer/pen events, disabled state, theme switch, codec round-trip); both resolve the package by NAME via workspace dep; typecheck + vite build green
- [x] M1.10 README: install, quickstart per platform, seam explanation, format contract (codec strictness, frozen eraser color caveat), GLFBR requirements (API 29+), RN >= 0.79 peer note, a11y section (pointer-only input, text-alternative recommendation), InkVisionCaptureHost single-mount rule

Back up the V:
- [x] M1.G1 Planning gate: design summary posted to agent-bus orchestrator (async review; hub lease expired, continued per full-autonomous rules)
- [x] M1.G2 Implementation gate: diff review request posted to agent-bus (commit 58b4fc1); codex CLI not installed locally — second opinion limited to bus review + 125-test suite
- [x] M1.G3 Lib repo full gates green (typecheck strict x3, eslint 0 problems, jest 125/125, web demo build, Android assembleDebug of the Expo example incl. autolinked GLFBR module; emulator smoke as above; CI wired for push/PR)

### M1 fix round (post-review, 23 merged findings from Codex CLI + M1.G2 gate reviewer + skilled TS review)

- [x] F1 (P1) Web eraser drag crash: route the web arm through the shared strokeShapeFor mapping (eraser -> pen) + web parity test
- [x] F2 (P1) Node ESM entries unresolvable (extensionless dist/esm specifiers): emit Node-compatible specifiers + missing ./native ./web exports; node import smoke of every entry
- [x] F3 (P1) strokeSize prop ignored: thread pen size through the shared shape builder on both arms (area-eraser width fixed) + test per arm
- [x] F4 (P1) CI pnpm/action-setup version pin conflicts with packageManager: drop the version field
- [x] F5 (P1) CI jest invocation forwards --ci as a pattern: use `test --ci`
- [x] F6 (P2) Web palm rejection resets on theme change: mount-scoped policy (ref), native-session parity
- [x] F7 (P2) Native renderInkPageToPng ignores options.background: apply to the rendered page before snapshotting
- [x] F8 (P2) Eraser hit-test misses segment midpoints: distance-to-segment for consecutive points; dots keep point handling + test
- [x] F9 (P2) Disabled Android canvas still shows wet ink: gate the GLFBR overlay on disabled
- [x] F10 (P2) Web letterbox drags draw on paper edge: reject pointer-DOWN outside the fitted paper rect
- [x] F11 (P2) Web arm interaction tests: palm rejection, tap-erase rule, disabled gating, letterbox rejection, eraser-drag parity
- [x] F12 (P3) Examples linted: lint scripts + CI steps
- [x] F13 (P3) gitignore examples/*/dist, remove committed web-demo dist
- [x] F14 (P3) Commit-minimum literal 3 -> INK_POINT_STRIDE-derived constant
- [x] F15 (P3) InkVisionCaptureHost duplicate mount: softCheck instead of silent slot steal
- [x] F16 (P3) handleInitResult useCallback dep narrowed off [props]
- [x] F17 (P3) Document commit-rejection contract (README + seam docs)
- [x] F18 (P3) CI dist freshness guard after build
- [x] F19 (P3) inkPageRenderSize rejects non-positive ceilings with a typed error
- [x] F20 (P3) Drop codec reason 'notebook_budget' (budget check is product-side per ADR)
- [x] F21 (P3) Cap stroke id length (<= 128) in stroke_id validation + test
- [x] F22 (P3) Dedicated codec reason 'unknown_strokes' for unknownStrokes ordering metadata + tests
- [x] F23 (P3) Public-repo hygiene: strip closedloop_dev internal paths/line numbers/REQ ids from m1-notes + ADR
- [ ] FR Verification: typecheck/lint/test/web-demo:build green; dist rebuilt fresh; node ESM + CJS import smoke of all four entries; pushed to main with CI watched to green; emulator smoke repeat (RNGH end-to-end + arm switcher)

## M2: LoopCloser full migration

- [ ] M2.1 Add @applicaudia/inkbridge (git dep pinned to exact commit, dist committed) to BOTH package roots (root PWA + src/sharedSrc), same pinned ref both lockfiles; npm link for inner loop
- [ ] M2.2 Swap imports to package name in ~14 consumer files (InkScreen, NoteEntryRow, GrillingChat, useGrillSession, useInkPage, inkNotesStorage, repository.ts, firestoreAdapter.ts, backup/contract.ts, functions grill1on1/restoreNotebookBackup + tests, e2e/pwa-ink-vision.spec.ts); functions/package.json gets its own pinned dep
- [ ] M2.3 Product-side homes for displaced constants: INK_PAGE_DOC_ID, INK_NOTEBOOK_TOTAL_MAX_CHARS + validateInkDocSize notebook-budget logic, visionCaps (move out of src/ink/ to @common/ root); restore-budget mirror test stays single-repo
- [ ] M2.4 Inject product styling at 4 call sites (InkScreen InkCanvas, NoteEntryRow InkView, GrillingChat InkVisionCaptureHost, grill render options) via InkThemeConfig from closedLoopColors; product-side parity test: product eraserColor === closedloopColors.surface (capture-freeze guard)
- [ ] M2.5 Delete product copies: src/ink/*, both abstractions/ink.tsx, src/sharedSrc/__mocks__/ink.tsx, jest mapper entry, production GLFBR Kotlin (ink/ dir); delete manual InkPackage() registration in MainApplication.kt; rewire InkLabGlfbrView.kt to import lib renderer class; InkLab screens + inklab/ Kotlin stay product
- [ ] M2.6 Vite: conditions already fine; add perfect-freehand to resolve.dedupe; functions esbuild plugin/jest mapper need zero changes once imports use package name
- [ ] M2.7 Sanity suites green: sanity_check_build_typescript.sh, lintall.sh, testall.sh; run-e2e.sh incl. pwa-ink-notes.spec.ts + pwa-ink-vision.spec.ts; Maestro ink-reachability.yaml (verify testIDs still hit after arm-suffix constants)
- [ ] M2.8 REQ-INK rows Source paths updated (check_requirements green), REQ annotations in moved files updated, SCN-INK scenarios re-verified
- [ ] M2.G1 Iteration review with fresh subagents on changed surfaces
- [ ] M2.G2 Docs sync: ARCHITECTURE.md, ADR 0014 cross-ref to 0015, commit milestone

## M3: publish (owner-gated)

- [ ] M3.1 npm publish @applicaudia/inkbridge v0.1.0 (owner confirms; repo already public), LoopCloser dep swap git -> npm, stop committing dist
- [ ] M3.2 Public repo polish: LICENSE, CONTRIBUTING, issue templates, CI badge

## Working files

- docs/vibe-model/inkbridge-handoff.md
- docs/vibe-model/inkbridge-learnings.md
- docs/vibe-model/inkbridge-m1-notes.md

## Discovery premise register (verify at M1.1)

- seam.ts exports InkCanvasProps/InkViewProps/InkRenderError/RenderInkPageToPng/inkPageRenderSize (src/ink/seam.ts:27,75,96,117,126)
- Only product coupling in core = closedloopColors.surface for INK_AREA_ERASER_COLOR (src/ink/model.ts:64); parity pinned by strokeGeometry.test.ts:113 + inkGlfbr.test.tsx:492
- Both abstractions export identical set: InkView, InkCanvas, renderInkPageToPng, InkVisionCaptureHost; mobile singleton capture slot (mobile ink.tsx:1105-1123)
- GLFBR = Android-only, API-29 gate GLFBR_MIN_API (mobile/abstractions/ink.tsx:759), events onStrokeEnd/onInitResult (InkGlfbrViewManager.kt:52-53); lab variant event contract differs (raw px), keep separate (F12)
- Codec: strict decode, InkPageValidationError 11 reasons, no version field (codec.ts:30-41)
- InkLab Kotlin: InkLabGlfbrView.kt:19 imports production InkLineRenderer (cross-AAR import after extraction); MainApplication.kt:28,30 manual registrations
- Mobile abstractions helpers (pageRectScaleForHost :295 etc.) are exported-for-tests only, no screen consumers
- Resolvers needing change: NONE for aliases (package-name imports instead); 8 resolver sites exist but stay untouched except dedupe + functions dep (F1)
- Metro: exports enabled by default RN 0.81/0.85 (metro.config.js:41 forbids disabling), legacy fields still needed for node10 resolvers (F3)
- Verified clean of product refs in moving files: no dconsole/deploymentConfig/StorageUtils/debugMode/isWeb (F30); remaining strip list = closedloopColors, @abstractions/spacing, shadows, uuidUtils, visionCaps imports
