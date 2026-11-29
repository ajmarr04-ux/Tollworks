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

Pure-Swift targets (`Content`, `GameCore`, `BalanceBot`) live in root `Package.swift` for cross-platform headless builds/tests, while iOS-framework modules (`Audio`, `Haptics`, `Scene`, `UI`) live as dedicated directories under `App/Tollworks/` (see `D-007`).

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
    case toggleLoomCell(bellID: BellID, step: Int, accentOnly: Bool)
    case loadPealPreset(presetIndex: Int)
    case savePealSlot(slotIndex: Int)
    case loadPealSlot(slotIndex: Int)
    case toggleLoom(enabled: Bool)
    case setStrikerOffset(Double)
    case togglePrismWall(side: WallSide)
    case setSmeltRecipe(pitchA: Pitch, pitchB: Pitch)
    case queueSmelt(count: BuyCount)
    case setAutoSmelt(enabled: Bool)
    case recast(variant: RecastVariant?)
}
```

### `GameEvent` (`GameCore`, `Sendable`, `Equatable`)

```swift
public enum GameEvent: Sendable, Equatable {
    case waveSpawned(Wave)
    case crystalHit(crystalID: Int, k: Int, strain: Double)
    case crystalFractured(crystalID: Int, pitch: Pitch, yield: Double, k: Int)
    case crystalBlocked(crystalID: Int, requiredK: Int)
    case hollowBurst(crystalID: Int, a0: Double)
    case sealStage(chamber: Int, stage: Int)
    case sealBlocked(chamber: Int, requiredK: Int)
    case lidBandBroken(pitch: BasePitch, brokenCount: Int)
    case lidBroken(elapsedSec: Double)
    case recastCompleted(recastCount: Int, timbreEarned: Int, variant: RecastVariant)
    case offlineProgressApplied(elapsedSeconds: Double, efficiency: Double, earnings: [BasePitch: Double])
    case trueStrike
    case beat
    case shardsBanked(pitch: Pitch, amount: Double)
    case humChanged(Double)
    case crescendoStarted
    case crescendoEnded
    case pylonRelayed(pylonID: Int, pitch: Pitch)
    case mirrorReflected(crystalID: Int, pitch: Pitch)
    case mitesStunned(count: Int)
    case mossSpread(segment: String)
    case mossScraped(segment: String, lichen: Double, verdigrisBonus: Double)
    case alloySmelted(amount: Double)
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
    public func applyOfflineElapsed(_ elapsedSeconds: Double) -> OfflineProgressReport
    public var snapshot: GameState { get }
    public var stats: StatSheet { get }
    public var pendingTimbre: Int { get }

    // Transient read-only render snapshots (not persisted in GameState; Spec Section 11)
    public var activeWaves: [Wave] { get }
    public func topWavesForRendering(limit: Int) -> [Wave]
    public var airborneShards: [ShardParticle] { get }
    public var pileDampeningFactor: Double { get }
    public var strikerBeatProgress: Double { get }
}
```

### M1 Domain & Render Snapshot Types (`GameCore`)

Persisted in `GameState` (`Codable`, `Sendable`, `Equatable`):

```swift
public struct CrystalState: Codable, Sendable, Equatable {
    public var socketID: Int
    public var chamberIndex: Int
    public var position: Vec2
    public var pitch: Pitch
    public var kind: CrystalKind
    public var hp: Double
    public var maxHP: Double
    public var yieldAmount: Double
    public var regrowTimer: Double
    public var isAlive: Bool
}

public struct FloorBin: Codable, Sendable, Equatable {
    public var values: [Pitch: Double]
    public var totalValue: Double { get }
}

public struct FloorHeightmap: Codable, Sendable, Equatable {
    public var binWidth: Double
    public var bins: [FloorBin]
    public func height(atBin index: Int, heightPerShardValue: Double) -> Double
    public func totalValue(inRange xMin: Double, to xMax: Double) -> Double
}

public enum MiteRole: String, Codable, Sendable, Equatable { case carrier }
public enum MiteActivity: String, Codable, Sendable, Equatable { case seeking, returning, stunned }

public struct MiteState: Codable, Sendable, Equatable {
    public var id: Int
    public var x: Double
    public var role: MiteRole
    public var state: MiteActivity
    public var carriedPitch: Pitch?
    public var carriedAmount: Double
    public var stunRemaining: Double
    public var walkPhase: Double
}

public struct StrikerState: Codable, Sendable, Equatable {
    public var beatTimer: Double
    public var beatConsumed: Bool
    public var timeSinceLastBeat: Double
    public var timeSinceLastTouch: Double
}
```

Transient render snapshot (not persisted in `GameState`):

```swift
public struct ShardParticle: Sendable, Equatable {
    public var id: UInt32
    public var position: Vec2
    public var velocity: Vec2
    public var pitch: Pitch
    public var value: Double
}
```

### `ContentLoader` (`Content`)

```swift
public enum ContentLoader {
    public static func load(from directoryURL: URL) throws -> ContentDB
}
```

All `ContentDB` loads automatically run `ContentValidator.validate(_:)`, throwing `ContentValidationError` with file and path details on any schema or referential violation.
