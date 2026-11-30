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

## D-009: Level-1 Unlock Baselines for Echo, Sympathy, and Floor Tremor
- **Date:** 2026-11-29
- **Context:** Spec Section 5 defines `Polish Walls` (ρ = 0.30 at level 1, then +0.07/lvl to 0.86), `Sympathetic Stone` (σ = 0.20 at level 1, then +0.05/lvl to 0.60), and `Floor Tremor` (unlocks κ, then ×1.25/lvl) as unlocking a non-zero baseline on level 1 and scaling on levels `2..max`.
- **Decision:** Store the level-1 baselines in `content/constants.json` (`echoBaseReflectivity = 0.30`, `sympathyUnlockRatio = 0.20`, `floorTremorUnlockKappa = 6.0`). In `StatSheet`, any upgrade containing both an `unlock` effect and a scaling (`add`/`mul`) effect activates the unlock baseline at level 1 and applies its scaling effect `level - 1` times.

## D-010: Sympathy Generation Inheritance & Bounded Chains
- **Date:** 2026-11-29
- **Context:** A crystal can fracture at the close of an interference window containing waves of different generations.
- **Decision:** Sympathetic re-emission sets `generation = max(windowWaveGenerations) + 1`, and only emits if `generation <= wave.max_generation` (`G_max`). This guarantees every sympathetic cascade terminates strictly within `G_max` hops.

## D-011: Seal 1 Geometry, Schema v2 Migration, and End-of-M2 State
- **Date:** 2026-11-29
- **Context:** Chamber 1 ends at Seal 1 (`sealHP = 2000`, 5 crack stages, `sealStageDropRatio = 0.04`). M1 saves (`schemaVersion: 1`) did not include Seal 1 or `sealStages`.
- **Decision:** Place Seal 1 at `(195, 665)` (radius `60 u`, `socketID = 1000`), bump `GameState.schemaVersion` to `2` with `sealStages: Record<number, number>`, and migrate `v1 → v2` saves automatically in `SaveManager` by seeding Seal 1 if absent. Breaking Seal 1 Stage 5 unlocks `discovery.seal1_broken`, sets `unlockedChambers = 2`, opens a warm Amber aperture glow at the ceiling, and keeps Chamber 1 playable until Chamber 2 & camera panning arrive in M3.


## D-012: Chamber Boundary Aperture Attenuation (`τ`) and Pylon Aperture Bypass
- **Date:** 2026-11-29
- **Context:** Spec Section 3 states that crossing a seal boundary into another chamber multiplies wave amplitude by `τ = 0.45`, and Spec Section 5.7 states that a Pylon placed in an aperture re-emits on both sides without paying `τ`.
- **Decision:** Model `transmissionFactor(originChamber, targetChamber, unlockedChambers, tau, bypassBoundary)` cleanly per boundary crossed (`0` if target chamber is locked, `τ` per boundary crossed). A Pylon positioned within the central `120 u` aperture band (`|x - 195| <= 60`, `|y - b * 700| <= 36`) sets `apertureBypassBoundary = b` on waves it emits so crossing boundary `b` does not pay `τ`.

## D-013: Prism Wall Slot Switching & Phase Lock Currency Switch
- **Date:** 2026-11-29
- **Context:** Spec Section 5.4 defines `Prism Wall` (max 2: 3k Co then 30k Co, toggle per wall) and Spec Section 5.5 defines `Phase Lock` (max 7: 2k Am × 3ⁿ, Co from level 4).
- **Decision:** Model `polish.prism_wall` with `wall.prism_slots` (`+1/level`, base `0`) and a `togglePrismWall(side)` command (at level 1, toggling the opposite wall swaps the active slot; at level 2, both walls can be active simultaneously). Extend `UpgradeDef.cost` with optional `switchAtLevel` and `switchCurrency` (`upgradeCurrencyForLevel`) so `tuning.phase_lock` switches from Amber to Cobalt at level 4 without custom code.

## D-014: Schema v3 Migration for M3 Chambers 2–3 State
- **Date:** 2026-11-29
- **Context:** M3 adds Tuning Hall retune settling (`retuneDullRemaining`), Crescendo timers, `prismWalls`, `ledgePiles`, `miteRoleTargets`, `pylons`, `MiteState.y/targetLedgeID`, and `StrikerState.offbeatOffset`.
- **Decision:** Bump `CURRENT_SCHEMA_VERSION` to `3` and migrate `v1 → v2 → v3` automatically in `SaveManager.migrateGameState`. `Simulation` constructor calls `ensureUnlockedChamberCrystals` so migrated v2 saves with Seal 1 already broken immediately seed Chamber 2 sockets and Seal 2.

## D-015: Chamber 4–5 Entry Discoveries & Dual-Currency Upgrade Costs
- **Date:** 2026-11-29
- **Context:** Spec Section 5 & 7 unlock the Forge and Chamber 4 upgrades (Twin Strike, Encore, Bellows) on entering Chamber 4, Bell Casting on `discovery.first_smelt`, Scraper Den on `discovery.first_moss`, and Peal Loom (`100 Al + 1k Vi`) + Accent on entering Chamber 5.
- **Decision:** Add `discovery.seal3_broken` and `discovery.seal4_broken` to `content/discoveries.json` so every Chamber 4–5 structure and upgrade uses the same data-driven `unlock` discovery mechanism. Extend `UpgradeDef.cost` with optional `secondaryCurrency`, `secondaryBase`, and `secondaryGrowth` (`upgradeSecondaryCostForLevel`) so dual-currency upgrades like `forge.peal_loom` remain purely data-driven in `content/upgrades.json`.

## D-016: Pre-Loom Secondary Bell Strikes & Peal Loom Accent Hum Cost
- **Date:** 2026-11-29
- **Context:** Secondary bells are cast in Chamber 4 while the Peal Loom sequencer unlocks in Chamber 5; Accent cells deal `1.5× a0` and "cost 1 Hum tick" (Spec Section 5.9).
- **Decision:** Cast secondary bells can always be tapped manually in the cavern and also auto-strike alongside the Striker beat before Peal Loom is unlocked. Once Peal Loom is unlocked and enabled, its 8-step sequencer (`Striker interval / 4` per step) drives all bell strikes while keeping True Strike active on the Great Bell's downbeats (steps 0 and 4). Accented cells apply `1.5×` amplitude and deduct `loom.accentHumCost` (`0.02` Hum) when available.

## D-017: Schema v4 Migration for M4 Chambers 4–5 State
- **Date:** 2026-11-29
- **Context:** M4 adds Damper Moss (`mossSegments`, `mossSeeded`, `mossSpreadTimer`), `CrystalState.charge`, Scraper Mite fields (`targetMossKey`, `scrapeProgress`), `forge`, `secondaryBells`, `loom`, and `pendingBellEchoes` (Twin Strike).
- **Decision:** Bump `CURRENT_SCHEMA_VERSION` to `4` and add automatic `v3 → v4` migration in `SaveManager.migrateGameState` so all historical v1/v2/v3 saves load cleanly into Chambers 4–5.

## D-018: Per-Run Timbre Calculation & Head-Start Perks on Recast
- **Date:** 2026-11-29
- **Context:** Spec Section 7 defines `Timbre earned = floor(√(lifetime Q-equivalent / 10⁶))` with colour weights `Q=1, Am=10, Co=100, Vg=10³, Vi=10⁴`. Using cumulative lifetime totals across multiple Recasts would either double-count or force exponentially harder runs just to earn 1 additional Timbre.
- **Decision:** Track `runLifetimeCurrencies` alongside all-time `lifetimeCurrencies` and compute `pendingTimbre = floor(√(runQEquivalent / 10⁶))` per run. On Recast, reset `runLifetimeCurrencies` and cavern progress, award `pendingTimbre`, scale future Seal/Lid HP by `8^recastCount`, activate a Recast variant (`inverted_gravity`, `wandering_moss`, or `mirrored_walls`), and immediately apply head-start Timbre perks (Striker, 5 Mites, Heirloom Secondary Bell, Polish Walls, Pylon, Peal Loom, Starting Quartz).

## D-019: Lid Regrowth Outside Crescendo & Procedural Ending Birdsong
- **Date:** 2026-11-29
- **Context:** Spec Section 4 requires all 5 pitch-exclusive Lid bands (`k ≥ 4`) to break within a single Crescendo, regrowing at `10%/s` once Crescendo ends; Spec Section 7 plays non-pentatonic birdsong over the daylight ending.
- **Decision:** Run `stepLidRegrow` whenever `!state.lidBroken && state.crescendoRemaining <= 0`, restoring damaged/broken Lid bands at `10% maxHP/s` and reviving them once `hp > 0`. Synthesize the ending birdsong procedurally in `WebAudioEngine.playBirdsong()` using non-pentatonic sine-glide phrases so the PWA remains lightweight with zero extra audio assets.

## D-020: Schema v5 Migration for M5 Ending, Recast & Offline Progress
- **Date:** 2026-11-29
- **Context:** M5 adds `lidBroken`, `recastCount`, `activeVariants`, `timbrePerks`, `runLifetimeCurrencies`, `savedPylonLayout`, `idleRatesByPitch`, and `stats` (`totalLidBreaks`, `fastestLidBreakSec`, `runElapsedSec`).
- **Decision:** Bump `CURRENT_SCHEMA_VERSION` to `5` and add automatic `v4 → v5` migration in `SaveManager.migrateGameState` so all historical v1–v4 saves upgrade seamlessly.

## D-021: M5 Solvability Tuning (`expireMaxRadius` & Lid Band HP)
- **Date:** 2026-11-29
- **Context:** Running the M5 Lid Solvability Bot revealed two tuning mismatches against the 6-chamber cavern (`y = 4200`) and capped `bell.heavier_clapper` (`max = 30`, `a0 = 8,078`): (1) `expireMaxRadius = 2400 u` prevented floor-level waves from ever reaching Chamber 6 (`y = 4165`); (2) `2e10` HP per Lid band exceeded max single-Crescendo Chamber 5 output by ~4 orders of magnitude.
- **Decision:** Raise `waves.expireMaxRadius` to `4500.0` in `content/constants.json` and tune `chamber.the_lid.sealHP` to `300,000` per band (`1.5M` total across 5 pitch-exclusive `k ≥ 4` bands inside a single Crescendo, scaling `×8` per Recast). Verified via the M5 Solvability Bot in `web/tests/pacing.test.ts`.

## D-022: M6 Ship Web/PWA Equivalents for iOS-Specific Spec Items
- **Date:** 2026-11-29
- **Context:** Following D-008 (retirement of Swift/Xcode prototype in favor of the WebGL/PWA client), several M6 items in Spec Sections 8–14 referenced iOS-only APIs (`String Catalog`, `Core Haptics`, `TestFlight`, `App Store`).
- **Decision:** Implement direct web/PWA equivalents with zero third-party runtime dependencies:
  - **String Catalog** → centralized typed `web/src/ui/strings.ts`.
  - **Core Haptics** → progressive `web/src/audio/WebHaptics.ts` (`navigator.vibrate` with Spec §8 pattern table, 30 events/s throttle, and Settings toggle; silent no-op on iOS Safari).
  - **Offline PWA & iOS Home Screen** → rasterized PNG icons (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`) + versioned Service Worker (`web/public/sw.js`) precaching app shell and modal `.wav` samples.
  - **TestFlight Diagnostics** → non-PII `Copy Diagnostics` button in Settings (`SaveManager.buildDiagnostics`) + CI-gated GitHub Pages release.

## D-023: M6 Performance & Accessibility Guarantees
- **Date:** 2026-11-29
- **Context:** Spec Sections 9, 10, and 14 require Hold-to-ring motor accessibility, High-contrast wave rings, optional damage numbers, Left-handed layout, 5-second screen-reader cavern summary, Battery Saver (30 fps render / 60 Hz simulation), and worst-case `step()` ≤ 2.0 ms.
- **Decision:** Add `canTriggerHoldToRingTrueStrike` in `strikerSystem.ts`, pre-allocate a zero-allocation `ringScratch` pool and `u_highContrast` uniform in `WaveWebGLRenderer`, add `DynamicsCompressorNode` master limiter + >12/s fracture shimmer bed + unlocked-pitch Hum drone in `WebAudioEngine`, and gate CI with `web/tests/perf.test.ts`, `web/tests/m6.test.ts`, and `npm run balancebot`.



