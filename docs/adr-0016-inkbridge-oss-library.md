# ADR 0016: Extract ink subsystem to OSS library `@applicaudia/inkbridge`

- Status: Accepted (decisions grilled 2026-12-26)
- Deciders: Chris, LoopCloser agent
- Related: ADR 0014 (ink notes storage), REQ-INK-001..011

## Context

LoopCloser's ink/sketching subsystem (capture canvas, replay view, PNG render for AI vision, codec, palm rejection, Android GLFBR wet-ink native layer) is ~8.9k LOC spanning `@common/ink/*`, `@abstractions/ink` (web+mobile), InkScreen controller UI, Firestore storage, and Android Kotlin. The same capability is wanted in other projects (RN and PWA). The seam contract in `src/ink/seam.ts` already documents the intended split: framework-free contracts + per-platform bindings implementing one export set.

## Decision

1. **Extract, not copy.** New repo `github.com/Applicaudia/inkbridge`, MIT. closedloop_dev deletes `src/ink/` core + both `@abstractions/ink` implementations + Android GLFBR Kotlin and depends on the published package (git/file dependency until first npm publish). No duplicate ink code exists anywhere at any milestone end.
2. **Library scope = core + canvas components.** Ships: model, codec, stroke geometry (perfect-freehand), palm rejection, seam contracts, and the platform canvas implementations `InkCanvas`, `InkView`, `renderInkPageToPng`, `InkVisionCaptureHost` (web + RN + optional Android GLFBR arm). Does NOT ship: editor screen UI, storage/Firestore adapters, backup contract, InkLab diagnostic screens (stay LoopCloser-only), i18n, design-system styling.
3. **Product styling is injected, not imported.** Library takes colors (ink tones, eraser color), radii, shadow styles as props/config. No import of `closedloopColors` or product design system.
4. **Single package, exports-based platform split.** Internal `core/` (framework-free), `abstractions/web`, `abstractions/native`; `package.json` exports with `react-native` condition serve the native build. This internalizes the `@abstractions/ink` platform seam: consumers (LoopCloser included) import `@applicaudia/inkbridge` by package name in every file; the product aliases `@common/ink` and `@abstractions/ink` are NOT re-pointed, they are deleted along with the jest `__mocks__/ink.tsx` passthrough.
5. **GLFBR wet-ink native module ships in the RN package** (Kotlin, autolinked, API-29+ runtime gate, RNGH+SVG fallback). No iOS native code (RNGH+SVG arm only).
6. **Examples in-repo:** Expo app (iOS/Android) + static web demo, serving as living docs and CI typecheck targets.
7. **Storage stays product-side.** LoopCloser keeps `inkNotesStorage`, repository/Firestore adapter, backup contract (bundle v1.3.0 shape unchanged). The library never touches persistence.

## Consequences

- REQ-INK rows' Source paths must be updated at migration (check_requirements gates drift).
- LoopCloser carries a cross-repo dependency; releases of inkbridge must be tagged before product bumps.
- Repo is PUBLIC from creation (owner decision 2026-12-26); maintenance (issues, docs) is new overhead, accepted for reuse value. First release version 0.1.0. npm publish remains owner-gated at M3.
- Fail-to-load codec semantics (REQ-INK-011 strict tool validation) become a public format contract; format changes now need library versioning discipline (the codec's forward-compat is strictness-based, no version field).
