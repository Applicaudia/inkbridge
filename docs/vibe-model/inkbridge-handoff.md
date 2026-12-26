Active: M1 Phase 2 | Item: /grill-me plan stress-test, then ZCode idle-task delegation for M1 build
Epic: docs/plan-for-inkbridge-oss-extraction.md (SSOT). ADR: docs/adr/0016-inkbridge-oss-library.md.
Learnings: docs/vibe-model/inkbridge-learnings.md.
Decisions locked 2026-12-26 (grilled): scope = core + canvas components; GLFBR Kotlin ships in RN package; single package exports-based (core/ + abstractions/web + abstractions/native); Expo + web examples; LoopCloser full migration zero copies via PACKAGE-NAME imports (aliases deleted, never re-pointed); @applicaudia/inkbridge MIT Applicaudia org; InkLab screens + inklab/ Kotlin stay product (lab imports lib renderer); visionCaps + INK_PAGE_DOC_ID + notebook budget stay product-side; lib ships compiled dist for all entries until M3.
Consultants done 2026-12-26: /impeccable (40 findings, P1s folded: tool union, disabled, strokeSize, theme config, a11y, demo bar), /improve-codebase-architecture (F1-F32 folded). Codex review done: ADR renumbered 0016 (0015 collision), decision 4 wording aligned.
Next actions: /grill-me with user; then create ZCode idle task (M1 build, /vibe-model autonomous mode, verify premises M1.1 first, planning gate M1.G1 in-prompt).
Gates: M1.G1 planning, M1.G2 implementation, M1.G3 lib-repo suite green. Orchestrator-only sanity scripts.
