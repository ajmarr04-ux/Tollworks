# Tollworks

*Every sound is a hammer. Make the cavern sing until the stone gives way.*

Tollworks is a portrait-only iOS 17+ incremental game written in Swift 6 (SwiftUI + SpriteKit) with a pure-Swift deterministic simulation core (`GameCore`).

See [Tollworks — iOS Incremental Game Spec.md](Tollworks%20—%20iOS%20Incremental%20Game%20Spec.md) for the full design specification, [Docs/Interfaces.md](Docs/Interfaces.md) for cross-module contracts, and [Docs/Decisions.md](Docs/Decisions.md) for architectural decisions.

## Repository Layout

- `content/` — Validated JSON definitions (`constants.json`, `chambers.json`, `crystals.json`, `upgrades.json`, `discoveries.json`, `island.json`)
- `Sources/Content` — Typed content models, JSON loader, and schema/referential validator
- `Sources/GameCore` — Pure-Swift 60 Hz deterministic simulation engine, `StatSheet`, `SplitMix64` RNG
- `Sources/BalanceBot` — Headless CLI runner for balance & pacing verification (not shipped in the iOS app)
- `App/Tollworks` — iOS 17+ SwiftUI/SpriteKit app shell and String Catalog (`Localizable.xcstrings`)
- `project.yml` — XcodeGen specification for generating `Tollworks.xcodeproj`

## Quick Start

### Run pure-Swift tests & BalanceBot (macOS or Linux, Swift 6.0+)

```bash
swift test
swift run BalanceBot --content content --policy active --seed 42 --ticks 3600
```

### Generate & open the iOS Xcode project (macOS)

```bash
brew install xcodegen swiftlint
xcodegen generate
swiftlint lint --strict
open Tollworks.xcodeproj
```