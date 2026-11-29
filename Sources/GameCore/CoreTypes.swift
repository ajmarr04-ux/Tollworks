import Content
import Foundation

/// 2D world-space vector using `Double` precision (Spec Section 11).
public struct Vec2: Codable, Sendable, Equatable, Hashable {
    public var x: Double
    public var y: Double

    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }

    public func distance(to other: Vec2) -> Double {
        let dx = x - other.x
        let dy = y - other.y
        return (dx * dx + dy * dy).squareRoot()
    }
}

/// Identifier for the Great Bell (`0`) or secondary bells (`1...4`).
public typealias BellID = Int

/// Purchase batch selector for upgrade buttons (Spec Section 9 & 10).
public enum BuyCount: String, Codable, Sendable, Equatable {
    case one
    case ten
    case max
}

/// Wave emitter kind (Spec Section 3).
public enum SourceKind: String, Codable, Sendable, Equatable {
    case bell
    case secondaryBell
    case crystal
    case pylon
    case hollow
    case mirror
}

/// Analytic expanding sound wave (Spec Section 3).
public struct Wave: Codable, Sendable, Equatable {
    public let id: UInt32
    public let origin: Vec2
    public let birthTick: UInt64
    public let a0: Double
    public let decay: Double
    public let speed: Double
    public let pitch: Pitch
    public let generation: UInt8
    public let hops: UInt8
    public let sourceKind: SourceKind
    public let reflectionOrder: UInt8

    public init(
        id: UInt32,
        origin: Vec2,
        birthTick: UInt64,
        a0: Double,
        decay: Double,
        speed: Double,
        pitch: Pitch,
        generation: UInt8,
        hops: UInt8,
        sourceKind: SourceKind,
        reflectionOrder: UInt8
    ) {
        self.id = id
        self.origin = origin
        self.birthTick = birthTick
        self.a0 = a0
        self.decay = decay
        self.speed = speed
        self.pitch = pitch
        self.generation = generation
        self.hops = hops
        self.sourceKind = sourceKind
        self.reflectionOrder = reflectionOrder
    }

    public func radius(atAge seconds: Double) -> Double {
        speed * seconds
    }

    public func amplitude(atAge seconds: Double) -> Double {
        a0 * exp(-decay * seconds)
    }
}

/// 8-step Peal Loom pattern across the Great Bell and secondary bells (Spec Section 5.9).
public struct PealPattern: Codable, Sendable, Equatable {
    public var rows: [[Bool]]

    public init(rows: [[Bool]] = [Array(repeating: false, count: 8)]) {
        self.rows = rows
    }
}

/// All player-driven mutations enter `Simulation.step(_:)` through `PlayerCommand` (Spec Section 10).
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

/// Output events fanned out to Scene, UI, Audio, and Haptics after each step (Spec Section 10).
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
