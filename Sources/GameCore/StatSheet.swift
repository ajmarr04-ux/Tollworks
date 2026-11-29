import Content
import Foundation

/// Recomputes derived numeric stats and feature unlocks from `ContentDB` and upgrade levels.
/// Operations apply in strict spec order: `add` -> `mul` -> `set` -> `unlock` (Spec Section 10).
public struct StatSheet: Sendable, Equatable {
    private var values: [StatKey: Double]
    private var unlocks: Set<StatKey>

    public init(content: ContentDB, upgradeLevels: [String: Int]) {
        var base = StatSheet.baseValues(from: content)
        var flags = Set<StatKey>()

        // Gather active effects sorted deterministically by upgrade ID.
        let activeUpgrades = content.upgrades
            .compactMap { upgrade -> (UpgradeDef, Int)? in
                let level = upgradeLevels[upgrade.id] ?? 0
                return level > 0 ? (upgrade, min(level, upgrade.max)) : nil
            }
            .sorted { $0.0.id < $1.0.id }

        // 1. add
        for (upgrade, level) in activeUpgrades {
            for effect in upgrade.effects where effect.op == .add {
                guard let key = StatKey(rawValue: effect.stat) else { continue }
                let previous = base[key] ?? 0.0
                let candidate = previous + effect.value * Double(level)
                base[key] = StatSheet.sanitize(candidate, fallback: previous)
            }
        }

        // 2. mul
        for (upgrade, level) in activeUpgrades {
            for effect in upgrade.effects where effect.op == .mul {
                guard let key = StatKey(rawValue: effect.stat) else { continue }
                let previous = base[key] ?? 1.0
                let candidate = previous * pow(effect.value, Double(level))
                base[key] = StatSheet.sanitize(candidate, fallback: previous)
            }
        }

        // 3. set
        for (upgrade, _) in activeUpgrades {
            for effect in upgrade.effects where effect.op == .set {
                guard let key = StatKey(rawValue: effect.stat) else { continue }
                let previous = base[key] ?? 0.0
                base[key] = StatSheet.sanitize(effect.value, fallback: previous)
            }
        }

        // 4. unlock
        for (upgrade, _) in activeUpgrades {
            for effect in upgrade.effects where effect.op == .unlock {
                guard let key = StatKey(rawValue: effect.stat) else { continue }
                if effect.value != 0 {
                    flags.insert(key)
                }
            }
        }

        // Apply hard spec floors/clamps.
        if let decay = base[.waveDecay] {
            base[.waveDecay] = max(decay, content.constants.waves.minDecay)
        }
        if let interval = base[.strikerInterval] {
            base[.strikerInterval] = max(interval, content.constants.striker.minInterval)
        }

        self.values = base
        self.unlocks = flags
    }

    public func value(for key: StatKey) -> Double {
        values[key] ?? 0.0
    }

    public func isUnlocked(_ key: StatKey) -> Bool {
        unlocks.contains(key)
    }

    private static func baseValues(from content: ContentDB) -> [StatKey: Double] {
        let constants = content.constants
        let rTable = content.crystals.resonanceTable
        return [
            .greatBellA0: constants.waves.greatBellBaseA0,
            .waveDecay: constants.waves.baseDecay,
            .waveSympathyRatio: constants.waves.sympathyBaseRatio,
            .waveMaxGeneration: Double(constants.waves.maxGeneration),
            .pileDampeningK: constants.shards.pileDampeningConstant,
            .shardTremorKappa: constants.shards.baseTremorKappa,
            .miteCount: 0.0,
            .miteSpeed: constants.mites.baseSpeed,
            .miteCarry: constants.mites.baseCarry,
            .miteStunThreshold: constants.mites.baseStunThreshold,
            .strikerInterval: constants.striker.baseInterval,
            .strikerTrueStrikeWindow: constants.striker.trueStrikeWindow,
            .strikerTrueStrikeMultiplier: constants.striker.baseTrueStrikeMultiplier,
            .wallReflectivity: constants.waves.wallReflectivity,
            .resonanceDelta1: rTable.count > 1 ? rTable[1] : 0.35,
            .resonanceDelta2: rTable.count > 2 ? rTable[2] : 0.12,
            .interferenceWindow: constants.waves.interferenceWindow,
            .interferenceGamma: constants.waves.interferenceExponent,
            .humMaxYieldBonus: constants.hum.baseMaxYieldBonus,
            .crescendoDuration: constants.hum.crescendoDuration,
            .crescendoCooldown: constants.hum.crescendoCooldown,
            .pylonCount: 0.0,
            .pylonGain: 0.6,
            .pylonMaxHops: Double(constants.waves.maxPylonHops),
            .forgeSmeltRate: 0.25,
            .secondaryBellA0Multiplier: 0.5
        ]
    }

    private static func sanitize(_ candidate: Double, fallback: Double) -> Double {
        assert(candidate.isFinite, "StatSheet produced non-finite value: \(candidate)")
        return candidate.isFinite ? candidate : fallback
    }
}
