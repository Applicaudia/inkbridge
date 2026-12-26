# ADR 0016: Extract ink subsystem to OSS library `@applicaudia/inkbridge`

- Status: Accepted (decisions grilled 2026-12-26)
- Deciders: Chris, LoopCloser agent
- Related: the source product repo's ink-notes storage decision record and its ink capture requirements

## Context

LoopCloser's ink/sketching subsystem (capture canvas, replay view, PNG render for AI vision, codec, palm rejection, Android GLFBR wet-ink native layer) is ~8.9k LOC spanning its shared ink core, the web and mobile ink abstractions, InkScreen controller UI, storage/Firestore adapters, and Android Kotlin. The same capability is wanted in other projects (RN and PWA). The seam contract in the source product repo's ink module already documents the intended split: framework-free contracts + per-platform bindings implementing one export set.

## Decision

1. **Extract, not copy.** New repo `github.com/Applicaudia/inkbridge`, MIT. The source product repo deletes its ink core, both ink abstraction implementations, and the Android GLFBR Kotlin, and depends on the published package (git/file dependency until first npm publish). No duplicate ink code exists anywhere at any milestone end.
2. **Library scope = core + canvas components.** Ships: model, codec, stroke geometry (perfect-freehand), palm rejection, seam contracts, and the platform canvas implementations `InkCanvas`, `InkView`, `renderInkPageToPng`, `InkVisionCaptureHost` (web + RN + optional Android GLFBR arm). Does NOT ship: editor screen UI, storage/Firestore adapters, backup contract, ink-lab diagnostic screens (stay LoopCloser-only), i18n, design-system styling.
3. **Product styling is injected, not imported.** Library takes colors (ink tones, eraser color), radii, shadow styles as props/config. No import of the product design system.
4. **Single package, exports-based platform split.** Internal `core/`, `web/`, `native/`; `package.json` exports with `react-native` condition serve the native build. This internalizes the product's platform seam: consumers (LoopCloser included) import `@applicaudia/inkbridge` by package name in every file; the product's ink import aliases are NOT re-pointed, they are deleted along with the product's jest ink passthrough mock.
5. **GLFBR wet-ink native module ships in the RN package** (Kotlin, autolinked, API-29+ runtime gate, RNGH+SVG fallback). No iOS native code (RNGH+SVG arm only).
6. **Examples in-repo:** Expo app (iOS/Android) + static web demo, serving as living docs and CI typecheck targets.
7. **Storage stays product-side.** LoopCloser keeps its ink-notes storage, repository/Firestore adapter, and backup contract (bundle shape unchanged). The library never touches persistence. The notebook-wide payload budget is likewise a product-side check: hosts declare their own budget errors.

## Consequences

- The source product repo's ink requirement rows' Source paths must be updated at migration (its requirement tooling gates drift).
- LoopCloser carries a cross-repo dependency; releases of inkbridge must be tagged before product bumps.
- Repo is PUBLIC from creation (owner decision 2026-12-26); maintenance (issues, docs) is new overhead, accepted for reuse value. First release version 0.1.0. npm publish remains owner-gated at M3.
- Fail-to-load codec semantics (strict stored-tool validation) become a public format contract; format changes now need library versioning discipline (the codec's forward-compat is strictness-based, no version field).
