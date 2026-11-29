import Content
import Foundation

public extension Pitch {
    /// Exhaustive mapping from crystal/shard pitch to economy currency.
    var currency: Currency {
        switch self {
        case .quartz:
            return .quartz
        case .amber:
            return .amber
        case .cobalt:
            return .cobalt
        case .verdigris:
            return .verdigris
        case .violet:
            return .violet
        }
    }
}

/// Persisted state of a single crystal socket in a chamber.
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

    public init(
        socketID: Int,
        chamberIndex: Int,
        position: Vec2,
        pitch: Pitch,
        kind: CrystalKind,
        hp: Double,
        maxHP: Double,
        yieldAmount: Double,
        regrowTimer: Double = 0.0,
        isAlive: Bool = true
    ) {
        self.socketID = socketID
        self.chamberIndex = chamberIndex
        self.position = position
        self.pitch = pitch
        self.kind = kind
        self.hp = hp
        self.maxHP = maxHP
        self.yieldAmount = yieldAmount
        self.regrowTimer = regrowTimer
        self.isAlive = isAlive
    }
}

/// Single bin of the floor shard heightmap.
public struct FloorBin: Codable, Sendable, Equatable {
    public var values: [Pitch: Double]

    public init(values: [Pitch: Double] = [:]) {
        self.values = values
    }

    /// Deterministic summation over `Pitch.allCases`.
    public var totalValue: Double {
        guard !values.isEmpty else { return 0.0 }
        var sum = 0.0
        for pitch in Pitch.allCases {
            if let amount = values[pitch] {
                sum += amount
            }
        }
        return sum
    }

    /// Adds shard value for `pitch`, ignoring non-finite or non-positive amounts.
    public mutating func add(pitch: Pitch, amount: Double) {
        guard amount.isFinite, amount > 0.0 else { return }
        values[pitch, default: 0.0] += amount
    }

    /// Removes keys with values `<= 1e-12` so empty bins encode identically.
    public mutating func pruneDust() {
        for pitch in Pitch.allCases {
            if let amount = values[pitch], amount <= 1e-12 {
                values.removeValue(forKey: pitch)
            }
        }
    }
}

/// Discretized floor shard pile heightmap across the chamber floor.
public struct FloorHeightmap: Codable, Sendable, Equatable {
    public var binWidth: Double
    public var bins: [FloorBin]

    public init(binWidth: Double = 4.0, bins: [FloorBin] = []) {
        self.binWidth = binWidth
        self.bins = bins
    }

    public static func empty(worldWidth: Double, binWidth: Double) -> FloorHeightmap {
        let safeWidth = binWidth > 0.0 ? binWidth : 4.0
        let count = max(1, Int(ceil(worldWidth / safeWidth)))
        return FloorHeightmap(binWidth: safeWidth, bins: Array(repeating: FloorBin(), count: count))
    }

    public func binIndex(forX x: Double) -> Int {
        guard !bins.isEmpty, binWidth > 0.0 else { return 0 }
        let raw = Int(floor(x / binWidth))
        return min(max(raw, 0), bins.count - 1)
    }

    public func binCenter(forIndex index: Int) -> Double {
        (Double(index) + 0.5) * binWidth
    }

    public func height(atBin index: Int, heightPerShardValue: Double) -> Double {
        guard bins.indices.contains(index) else { return 0.0 }
        return bins[index].totalValue * heightPerShardValue
    }

    public func totalValue(inRange xMin: Double, to xMax: Double) -> Double {
        guard !bins.isEmpty, binWidth > 0.0, xMin <= xMax else { return 0.0 }
        var sum = 0.0
        for index in bins.indices {
            let centerX = binCenter(forIndex: index)
            if centerX >= xMin && centerX <= xMax {
                sum += bins[index].totalValue
            }
        }
        return sum
    }
}

/// Carrier role enum (expanded in M2+ with climber and scraper).
public enum MiteRole: String, Codable, Sendable, Equatable {
    case carrier
}

/// Finite-state machine activity for a Resonant Mite.
public enum MiteActivity: String, Codable, Sendable, Equatable {
    case seeking
    case returning
    case stunned
}

/// Persisted state of a single Resonant Mite.
public struct MiteState: Codable, Sendable, Equatable {
    public var id: Int
    public var x: Double
    public var role: MiteRole
    public var state: MiteActivity
    public var carriedPitch: Pitch?
    public var carriedAmount: Double
    public var stunRemaining: Double
    public var walkPhase: Double

    public init(
        id: Int,
        x: Double,
        role: MiteRole = .carrier,
        state: MiteActivity = .seeking,
        carriedPitch: Pitch? = nil,
        carriedAmount: Double = 0.0,
        stunRemaining: Double = 0.0,
        walkPhase: Double = 0.0
    ) {
        self.id = id
        self.x = x
        self.role = role
        self.state = state
        self.carriedPitch = carriedPitch
        self.carriedAmount = carriedAmount
        self.stunRemaining = stunRemaining
        self.walkPhase = walkPhase
    }
}

/// Persisted state of the Striker Arm rhythm loop and True Strike window.
public struct StrikerState: Codable, Sendable, Equatable {
    /// Finite JSON-safe sentinel indicating no recent unconsumed beat (never use `.infinity`).
    public static let noRecentBeatSentinel: Double = 1_000.0

    public var beatTimer: Double
    public var beatConsumed: Bool
    public var timeSinceLastBeat: Double
    public var timeSinceLastTouch: Double

    public init(
        beatTimer: Double = 0.0,
        beatConsumed: Bool = false,
        timeSinceLastBeat: Double = StrikerState.noRecentBeatSentinel,
        timeSinceLastTouch: Double = 0.0
    ) {
        self.beatTimer = beatTimer
        self.beatConsumed = beatConsumed
        self.timeSinceLastBeat = timeSinceLastBeat
        self.timeSinceLastTouch = timeSinceLastTouch
    }
}

/// Value-type, Codable simulation state snapshot (Spec Sections 10 & 11).
public struct GameState: Codable, Sendable, Equatable {
    public static let currentSchemaVersion: Int = 1

    public var schemaVersion: Int
    public var tick: UInt64
    public var rng: SplitMix64
    public var currencies: [Currency: Double]
    public var lifetimeCurrencies: [Currency: Double]
    public var upgradeLevels: [String: Int]
    public var unlockedDiscoveries: [String]
    public var greatBellPitch: Pitch
    public var humLevel: Double
    public var nextWaveID: UInt32
    public var unlockedChambers: Int
    public var crystals: [CrystalState]
    public var floorHeightmap: FloorHeightmap
    public var mites: [MiteState]
    public var striker: StrikerState

    public init(seed: UInt64 = 1) {
        self.schemaVersion = GameState.currentSchemaVersion
        self.tick = 0
        self.rng = SplitMix64(seed: seed)
        self.currencies = Dictionary(uniqueKeysWithValues: Currency.allCases.map { ($0, 0.0) })
        self.lifetimeCurrencies = Dictionary(uniqueKeysWithValues: Currency.allCases.map { ($0, 0.0) })
        self.upgradeLevels = [:]
        self.unlockedDiscoveries = []
        self.greatBellPitch = .quartz
        self.humLevel = 0.0
        self.nextWaveID = 1
        self.unlockedChambers = 1
        self.crystals = []
        self.floorHeightmap = FloorHeightmap.empty(worldWidth: 390.0, binWidth: 4.0)
        self.mites = []
        self.striker = StrikerState()
    }

    public func balance(of currency: Currency) -> Double {
        currencies[currency] ?? 0.0
    }

    public mutating func addCurrency(_ currency: Currency, amount: Double) {
        assert(amount.isFinite && amount >= 0, "Invalid currency delta: \(amount)")
        guard amount.isFinite, amount > 0 else { return }
        currencies[currency, default: 0.0] += amount
        lifetimeCurrencies[currency, default: 0.0] += amount
    }

    public mutating func spendCurrency(_ currency: Currency, amount: Double) -> Bool {
        assert(amount.isFinite && amount >= 0, "Invalid spend amount: \(amount)")
        guard amount.isFinite, amount >= 0 else { return false }
        let current = balance(of: currency)
        guard Self.canAfford(cost: amount, balance: current) else { return false }
        currencies[currency] = max(0.0, current - amount)
        return true
    }

    /// Spec Section 11: Affordability compares `cost <= balance * (1 + 1e-9)`.
    public static func canAfford(cost: Double, balance: Double) -> Bool {
        guard cost.isFinite, balance.isFinite, cost >= 0, balance >= 0 else { return false }
        return cost <= balance * (1.0 + 1e-9)
    }

    /// Computes a stable 64-bit FNV-1a hash of canonical sorted-key JSON for determinism tests.
    public func deterministicHash() throws -> UInt64 {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(self)
        var hash: UInt64 = 0xCBF2_9CE4_8422_2325
        for byte in data {
            hash ^= UInt64(byte)
            hash &*= 0x0000_0100_0000_01B3
        }
        return hash
    }
}
