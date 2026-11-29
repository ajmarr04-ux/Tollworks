import Foundation

/// Musical pitch aligned with crystal shard colours (Spec Sections 2 & 3).
public enum Pitch: String, Codable, CodingKeyRepresentable, Sendable, CaseIterable, Hashable {
    case quartz
    case amber
    case cobalt
    case verdigris
    case violet

    /// Zero-based pitch index (0...4) used for resonance delta and wave speed bonus.
    public var index: Int {
        switch self {
        case .quartz: return 0
        case .amber: return 1
        case .cobalt: return 2
        case .verdigris: return 3
        case .violet: return 4
        }
    }
}

/// Currencies tracked in the economy (Spec Section 2).
public enum Currency: String, Codable, CodingKeyRepresentable, Sendable, CaseIterable, Hashable {
    case quartz
    case amber
    case cobalt
    case verdigris
    case violet
    case lichen
    case alloy
    case timbre
}

/// Crystal archetypes (Spec Section 4).
public enum CrystalKind: String, Codable, Sendable, CaseIterable, Hashable {
    case plain
    case mirror
    case hollow
    case armored
    case seal
    case lid
}

/// The nine playable structures in the cavern (Spec Section 5).
public enum StructureID: String, Codable, Sendable, CaseIterable, Hashable {
    case greatBell = "great_bell"
    case miteBurrow = "mite_burrow"
    case strikerArm = "striker_arm"
    case polishingRig = "polishing_rig"
    case tuningHall = "tuning_hall"
    case listeningPost = "listening_post"
    case pylonWorkshop = "pylon_workshop"
    case scraperDen = "scraper_den"
    case forge
}

/// Side wall attachment for chamber ledges.
public enum LedgeSide: String, Codable, Sendable, Hashable {
    case left
    case right
}

/// Allowed StatSheet effect operations, applied in order: add -> mul -> set -> unlock (Spec Section 10).
public enum StatEffectOp: String, Codable, Sendable, CaseIterable, Hashable {
    case add
    case mul
    case set
    case unlock
}

/// Canonical stat and feature keys recognized by `StatSheet` and validated by `ContentValidator`.
public enum StatKey: String, Codable, Sendable, CaseIterable, Hashable {
    case greatBellA0 = "bell.great.a0"
    case waveDecay = "wave.decay"
    case waveSympathyRatio = "wave.sympathy_ratio"
    case waveMaxGeneration = "wave.max_generation"
    case pileDampeningK = "pile.dampening_k"
    case shardTremorKappa = "shard.tremor_kappa"
    case miteCount = "mite.count"
    case miteSpeed = "mite.speed"
    case miteCarry = "mite.carry"
    case miteStunThreshold = "mite.stun_threshold"
    case strikerInterval = "striker.interval"
    case strikerTrueStrikeWindow = "striker.true_strike_window"
    case strikerTrueStrikeMultiplier = "striker.true_strike_multiplier"
    case wallReflectivity = "wall.reflectivity"
    case resonanceDelta1 = "resonance.delta1"
    case resonanceDelta2 = "resonance.delta2"
    case interferenceWindow = "interference.window"
    case interferenceGamma = "interference.gamma"
    case humMaxYieldBonus = "hum.max_yield_bonus"
    case crescendoDuration = "hum.crescendo_duration"
    case crescendoCooldown = "hum.crescendo_cooldown"
    case pylonCount = "pylon.count"
    case pylonGain = "pylon.gain"
    case pylonMaxHops = "pylon.max_hops"
    case forgeSmeltRate = "forge.smelt_rate"
    case secondaryBellA0Multiplier = "bell.secondary.a0_mul"

    // Feature unlock flags
    case featureFloorTremor = "feature.floor_tremor"
    case featureSympathy = "feature.sympathy"
    case featureStriker = "feature.striker"
    case featureEchoOrder1 = "feature.echo_order1"
    case featureEchoOrder2 = "feature.echo_order2"
    case featureClimberRole = "feature.climber_role"
    case featureScraperRole = "feature.scraper_role"
    case featurePealLoom = "feature.peal_loom"
}
