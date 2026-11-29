import Foundation

/// Root container of validated, immutable content definitions loaded from `content/*.json`.
public struct ContentDB: Sendable, Equatable {
    public let constants: ConstantsDef
    public let chambers: [ChamberDef]
    public let crystals: CrystalCatalog
    public let upgrades: [UpgradeDef]
    public let discoveries: [DiscoveryDef]
    public let islandGeometries: [IslandGeometryDef]

    public let upgradesByID: [String: UpgradeDef]
    public let discoveriesByID: [String: DiscoveryDef]

    public init(
        constants: ConstantsDef,
        chambers: [ChamberDef],
        crystals: CrystalCatalog,
        upgrades: [UpgradeDef],
        discoveries: [DiscoveryDef],
        islandGeometries: [IslandGeometryDef]
    ) {
        self.constants = constants
        self.chambers = chambers
        self.crystals = crystals
        self.upgrades = upgrades
        self.discoveries = discoveries
        self.islandGeometries = islandGeometries
        self.upgradesByID = Dictionary(uniqueKeysWithValues: upgrades.map { ($0.id, $0) })
        self.discoveriesByID = Dictionary(uniqueKeysWithValues: discoveries.map { ($0.id, $0) })
    }
}

public struct ConstantsDef: Codable, Sendable, Equatable {
    public let world: WorldConstants
    public let waves: WaveConstants
    public let shards: ShardConstants
    public let mites: MiteConstants
    public let crystals: CrystalConstants
    public let striker: StrikerConstants
    public let hum: HumConstants
    public let offline: OfflineConstants
}

public struct WorldConstants: Codable, Sendable, Equatable {
    public let width: Double
    public let chamberHeight: Double
    public let bellX: Double
    public let leftChuteX: Double
    public let rightChuteX: Double
    public let apertureWidth: Double
}

public struct WaveConstants: Codable, Sendable, Equatable {
    public let greatBellBaseA0: Double
    public let baseDecay: Double
    public let minDecay: Double
    public let baseSpeed: Double
    public let pitchSpeedBonusPerIndex: Double
    public let expireMinAmplitude: Double
    public let expireMaxRadius: Double
    public let maxActiveSimWaves: Int
    public let maxDrawnWaves: Int
    public let maxAmplitudeMultiplierOfBell: Double
    public let apertureTransmission: Double
    public let interferenceWindow: Double
    public let interferenceExponent: Double
    public let sympathyBaseRatio: Double
    public let maxGeneration: Int
    public let maxPylonHops: Int
    public let pylonRefractoryPeriod: Double
    public let wallReflectivity: Double
}

public struct ShardConstants: Codable, Sendable, Equatable {
    public let gravity: Double
    public let restitution: Double
    public let linearDrag: Double
    public let maxAirborneParticles: Int
    public let settleSpeedThreshold: Double
    public let heightmapBinWidth: Double
    public let heightPerShardValue: Double
    public let maxBinHeight: Double
    public let reposeMaxDelta: Double
    public let pileDampeningRadius: Double
    public let pileDampeningConstant: Double
    public let baseTremorKappa: Double
}

public struct MiteConstants: Codable, Sendable, Equatable {
    public let baseSpeed: Double
    public let baseCarry: Double
    public let baseStunThreshold: Double
    public let stunDuration: Double
}

public struct CrystalConstants: Codable, Sendable, Equatable {
    public let socketRegrowTime: Double
    public let minSocketRegrowTime: Double
}

public struct StrikerConstants: Codable, Sendable, Equatable {
    public let baseInterval: Double
    public let minInterval: Double
    public let trueStrikeWindow: Double
    public let trueStrikeHumBonus: Double
    public let baseTrueStrikeMultiplier: Double
}

public struct HumConstants: Codable, Sendable, Equatable {
    public let thresholdBellMultiplier: Double
    public let riseRate: Double
    public let fallRate: Double
    public let baseMaxYieldBonus: Double
    public let crescendoHoldTime: Double
    public let crescendoDuration: Double
    public let crescendoCooldown: Double
    public let crescendoAmplitudeMultiplier: Double
    public let crescendoDecayMultiplier: Double
    public let crescendoGammaBonus: Double
}

public struct OfflineConstants: Codable, Sendable, Equatable {
    public let capSeconds: Double
    public let baseEfficiency: Double
    public let idleThresholdSeconds: Double
    public let rollingWindowSeconds: Double
    public let fallbackRateMultiplier: Double
}

public struct ChambersFile: Codable, Sendable, Equatable {
    public let chambers: [ChamberDef]
}

public struct ChamberDef: Codable, Sendable, Equatable {
    public let index: Int
    public let id: String
    public let nameKey: String
    public let pitch: Pitch
    public let sealHP: Double
    public let sealRequiredK: Int
    public let plainCrystalHP: Double
    public let plainShardYield: Double
    public let ledges: [LedgeDef]
    public let sockets: [SocketDef]
}

public struct LedgeDef: Codable, Sendable, Equatable {
    public let side: LedgeSide
    public let y: Double
    public let width: Double
}

public struct SocketDef: Codable, Sendable, Equatable {
    public let id: Int
    public let x: Double
    public let y: Double
    public let kind: CrystalKind
    public let pitch: Pitch
}

public struct CrystalCatalog: Codable, Sendable, Equatable {
    public let resonanceTable: [Double]
    public let archetypes: [CrystalArchetypeDef]
}

public struct CrystalArchetypeDef: Codable, Sendable, Equatable {
    public let kind: CrystalKind
    public let radius: Double
    public let minRequiredK: Int
    public let strainMultiplier: Double
    public let emitsSympathy: Bool
    public let mirrorReemitMultiplier: Double?
    public let hollowCapacityMultiplier: Double?
    public let hollowBurstMultiplier: Double?
    public let sealStages: Int?
    public let sealStageDropRatio: Double?
    public let lidRegrowRatePerSecond: Double?
}

public struct UpgradesFile: Codable, Sendable, Equatable {
    public let upgrades: [UpgradeDef]
}

public struct UpgradeDef: Codable, Sendable, Equatable {
    public let id: String
    public let structure: StructureID
    public let nameKey: String
    public let max: Int
    public let cost: UpgradeCostDef
    public let effects: [StatEffectDef]
    public let touches: [String]
    public let unlock: String

    public init(
        id: String,
        structure: StructureID,
        nameKey: String,
        max: Int,
        cost: UpgradeCostDef,
        effects: [StatEffectDef],
        touches: [String],
        unlock: String
    ) {
        self.id = id
        self.structure = structure
        self.nameKey = nameKey
        self.max = max
        self.cost = cost
        self.effects = effects
        self.touches = touches
        self.unlock = unlock
    }

    /// Computes cost for purchasing the next level given `currentLevel` (`base * growth^n`).
    public func costForLevel(_ currentLevel: Int) -> Double {
        cost.base * pow(cost.growth, Double(currentLevel))
    }
}

public struct UpgradeCostDef: Codable, Sendable, Equatable {
    public let currency: Currency
    public let base: Double
    public let growth: Double

    public init(currency: Currency, base: Double, growth: Double) {
        self.currency = currency
        self.base = base
        self.growth = growth
    }
}

public struct StatEffectDef: Codable, Sendable, Equatable {
    public let stat: String
    public let op: StatEffectOp
    public let value: Double

    public init(stat: String, op: StatEffectOp, value: Double) {
        self.stat = stat
        self.op = op
        self.value = value
    }
}

public struct DiscoveriesFile: Codable, Sendable, Equatable {
    public let discoveries: [DiscoveryDef]
}

public struct DiscoveryDef: Codable, Sendable, Equatable {
    public let id: String
    public let captionKey: String

    public init(id: String, captionKey: String) {
        self.id = id
        self.captionKey = captionKey
    }
}

public struct IslandFile: Codable, Sendable, Equatable {
    public let devices: [IslandGeometryDef]
}

public struct IslandGeometryDef: Codable, Sendable, Equatable {
    public let screenWidth: Double
    public let screenHeight: Double
    public let pillWidth: Double
    public let pillHeight: Double
    public let topOffset: Double
}
