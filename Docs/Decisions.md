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
