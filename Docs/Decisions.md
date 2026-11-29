# Tollworks — Architectural & Spec Decisions Log

Per Spec Section 13 ("If a spec rule is ambiguous, choose the simplest reading, record it in `Docs/Decisions.md`, and continue."), this log tracks M0+ decisions.

---

## D-001: XcodeGen (`project.yml`) as Source of Truth
- **Date:** 2026-11-28
- **Context:** Multi-agent development and Linux CI/VM workflows suffer from merge conflicts in `.pbxproj` files.
- **Decision:** `project.yml` is the source of truth for the iOS app project; `Tollworks.xcodeproj` is generated via `xcodegen generate` in CI and local macOS setups and excluded in `.gitignore`.

## D-002: Single Root `Package.swift` for `Content`, `GameCore`, and `BalanceBot`
- **Date:** 2026-11-28
- **Context:** The spec places `GameCore`, `Content`, and `tools/balancebot` as pure-Swift modules that must run headless on Linux/macOS while `Content` and `GameCore` link into the iOS app.
- **Decision:** Host `Content`, `GameCore`, and `BalanceBot` as separate targets in root `Package.swift` (`Sources/Content`, `Sources/GameCore`, `Sources/BalanceBot`). `project.yml` links only `Content` and `GameCore` into the iOS app so `BalanceBot` never ships in the app.

## D-003: Single Source of Truth for `content/*.json`
- **Date:** 2026-11-28
- **Context:** JSON content files must be loaded by both the iOS app bundle and headless SwiftPM tests / `BalanceBot`.
- **Decision:** Keep all JSON definitions in repo-root `content/`. XcodeGen copies `content/` as a folder reference into the iOS app bundle; `ContentLoader.load(from:)` accepts a directory `URL` for CLI and tests.

## D-004: `StatSheet` Operation Ordering and Compounding
- **Date:** 2026-11-28
- **Context:** Spec Section 10 states ops are `add`, `mul`, `set`, `unlock` applied in that order. For multi-level upgrades (`level = n`), `add` adds `value * Double(n)` and `mul` multiplies by `pow(value, Double(n))`; `set` sets the value when `n > 0` (last applied in upgrade-ID order wins); `unlock` sets a boolean unlock flag when `n > 0`.
- **Decision:** Apply all `add` ops across active upgrades, then all `mul` ops, then `set` ops, then `unlock` ops. Guard every derived `Double` stat with debug `assert(value.isFinite)` and release clamp to last finite value.

## D-005: Deterministic State Hash
- **Date:** 2026-11-28
- **Context:** Spec Section 14 requires a determinism test proving 100,000 ticks with identical seed and command log produce an identical `GameState` hash.
- **Decision:** Use canonical JSON encoding (`JSONEncoder` with `.sortedKeys`) hashed with FNV-1a 64-bit (`GameState.deterministicHash()`) so hashes are stable across process launches, debug/release builds, and platforms without third-party dependencies.

## D-006: `CodingKeyRepresentable` for Enum Dictionary Keys
- **Date:** 2026-11-28
- **Context:** Swift encodes `Dictionary<Enum, Value>` as an unordered alternating JSON array unless the key conforms to `CodingKeyRepresentable`, which breaks `.sortedKeys` determinism and byte-identical save round-trips.
- **Decision:** Any enum used as a `Dictionary` key in `GameState` (`Currency`, `Pitch`, etc.) must conform to `CodingKeyRepresentable`.

## D-007: M1 iOS Module Layout Under `App/Tollworks/`
- **Date:** 2026-11-29
- **Context:** Spec Section 10 defines `Scene`, `UI`, `Audio`, and `Haptics` as separate modules alongside pure-Swift `Content` and `GameCore`, while CI runs `swift test` on Linux (`swift:6.0-noble`) where `SpriteKit`, `SwiftUI`, `AVFoundation`, and `CoreHaptics` are unavailable.
- **Decision:** Keep pure-Swift targets (`Content`, `GameCore`, `BalanceBot`) in root `Package.swift` for cross-platform headless builds/tests, and organize iOS-framework modules as dedicated directories under `App/Tollworks/` (`Audio/`, `Haptics/`, `Scene/`, `UI/`, plus `Resources/Audio/`) built via XcodeGen (`project.yml`) and `xcodebuild` on macOS CI while strictly obeying the `Docs/Interfaces.md` module dependency rules.

## D-008: Chute Bin 91 Boundary, Floor Friction, & True Strike Pre/Post-Beat Consumption
- **Date:** 2026-11-29
- **Context:** Three M1 physics/rhythm boundary cases needed unambiguous deterministic rules: (1) With `world.width = 390 u`, `binWidth = 4 u` (98 bins, `0...97`), and `rightChuteX = 366 u`, bin 91 spans `[364, 368)` with center `366.0`, straddling `x > 366`. (2) Without tangential floor friction on bounce, `linearDrag = 0.4/s` lets shards slide across the cavern floor into opposite chutes. (3) Spec Section 5.3 defines True Strike as a tap within `±80 ms` of a beat that replaces that beat's strike, covering both pre-beat and post-beat taps without delaying on-beat audio/haptics.
- **Decision:** (1) Chute bins are classified by bin center (`xCenter < 24.0` → bins `0...5`; `xCenter > 366.0` → bins `92...97`), giving 6 symmetric chute bins per side and treating bin 91 (`xCenter = 366.0`) as the rightmost floor bin; airborne shards settling at `x < 24.0` or `x > 366.0` bank immediately prior to heightmap insertion. (2) On floor impact (`y <= 0, vy < 0`), tangential velocity is damped by `0.5` so shards settle naturally in 2–3 bounces within ~1 s. (3) Pre-beat taps (`!beatConsumed && interval - beatTimer <= window + 1e-9`) fire a True Strike immediately, set `beatConsumed = true`, suppress the upcoming auto-strike (while still emitting `.beat`), and set `timeSinceLastBeat = 1000.0` (finite JSON-safe sentinel) so a follow-up post-beat tap cannot double-fire on the same beat. Unconsumed beats emit `.beat`, fire the on-beat auto-strike, and set `timeSinceLastBeat = 0.0`; a post-beat tap (`timeSinceLastBeat <= window + 1e-9`) fires a True Strike and immediately resets `timeSinceLastBeat = 1000.0` so each beat yields at most one True Strike.

## D-008: Pivot Primary Playable Client to WebGL / PWA on GitHub Pages
- **Date:** 2026-11-29
- **Context:** Testing native iOS builds on a physical iPhone requires a Mac + Xcode or a paid Apple Developer account for TestFlight. To enable zero-friction iPhone testing without a Mac, we are pivoting active gameplay development to a mobile-first WebGL + Web Audio PWA hosted on GitHub Pages.
- **Decision:** Add `web/` (TypeScript + Vite + WebGL 64-ring fragment shader + Web Audio + `localStorage` auto-save & base64 export/import) reading directly from repo-root `content/*.json` and reusing the pre-rendered modal bell/ping `.wav` samples from `tools/render_audio.py`. Core Haptics and Dynamic Island Live Activities are deferred until an optional Capacitor/native wrapper pass.
