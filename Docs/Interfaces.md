# Tollworks — Cross-Module Interface Contract

This document is the single source of truth for interfaces shared across modules and coding agent work packages (Spec Section 10 & 13). Any breaking change to these types must be updated here in the same PR.

## Module Dependency Rules

| Module | Allowed Imports | Forbidden Imports |
| --- | --- | --- |
| `Content` | `Foundation` | `UIKit`, `SpriteKit`, `SwiftUI`, `AVFoundation`, `GameCore` |
| `GameCore` | `Foundation`, `Content` | `UIKit`, `SpriteKit`, `SwiftUI`, `AVFoundation`, wall-clock APIs (`Date()`, `CFAbsoluteTimeGetCurrent`) |
| `BalanceBot` | `Foundation`, `Content`, `GameCore` | UI/Audio frameworks (never linked into the iOS app) |
| `Scene` | `SpriteKit`, `GameCore`, `Content` | Must not mutate `GameState` directly |
| `UI` | `SwiftUI`, `GameCore`, `Content` | Must not implement game rules |
| `Audio` / `Haptics` | `AVFoundation`, `CoreHaptics`, `GameCore` | Must not block the main thread |
| `Persistence` | `Foundation`, `Compression`, `GameCore` | Must not know about rendering |

## Core Types

### `PlayerCommand` (`GameCore`, `Codable`, `Sendable`, `Equatable`)

```swift
public enum PlayerCommand: Codable, Sendable, Equatable {
    case strike(bellID: BellID)
    case buy(upgradeID: String, count: BuyCount)
    case retune(bellID: BellID, pitch: Pitch)
    case placePylon(id: Int, at: Vec2)
    case configurePylon(id: Int, delay: Double?, pitch: Pitch?)
    case setRoles(carrier: Int, climber: Int, scraper: Int)
    case setPeal(pattern: PealPattern)
    case setStrikerOffset(Double)
}
```

### `GameEvent` (`GameCore`, `Sendable`, `Equatable`)

```swift
public enum GameEvent: Sendable, Equatable {
    case waveSpawned(Wave)
    case crystalHit(crystalID: Int, k: Int, strain: Double)
    case crystalFractured(crystalID: Int, pitch: Pitch, yield: Double, k: Int)
    case sealStage(chamber: Int, stage: Int)
    case trueStrike
    case beat
    case shardsBanked(pitch: Pitch, amount: Double)
    case humChanged(Double)
    case crescendoStarted
    case crescendoEnded
    case mitesStunned(count: Int)
    case mossSpread(segment: Int)
    case discovery(id: String)
}
```

### `Simulation` (`GameCore`)

```swift
public final class Simulation {
    public static let fixedTickRate: Double = 60.0
    public static let fixedDeltaTime: Double = 1.0 / 60.0

    public init(content: ContentDB, state: GameState)
    public func step(_ commands: [PlayerCommand]) -> [GameEvent]
    public var snapshot: GameState { get }
    public var stats: StatSheet { get }
}
```

### `ContentLoader` (`Content`)

```swift
public enum ContentLoader {
    public static func load(from directoryURL: URL) throws -> ContentDB
}
```

All `ContentDB` loads automatically run `ContentValidator.validate(_:)`, throwing `ContentValidationError` with file and path details on any schema or referential violation.
