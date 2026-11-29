import Content
import Foundation

/// Pure-Swift fixed-timestep simulation engine (Spec Section 10).
/// Advances exactly `1/60` s per `step(_:)` call and never reads the wall clock.
public final class Simulation {
    public static let fixedTickRate: Double = 60.0
    public static let fixedDeltaTime: Double = 1.0 / 60.0

    public let content: ContentDB
    private var state: GameState
    private var cachedStats: StatSheet

    public init(content: ContentDB, state: GameState) {
        self.content = content
        self.state = state
        self.cachedStats = StatSheet(content: content, upgradeLevels: state.upgradeLevels)
    }

    public var snapshot: GameState {
        state
    }

    public var stats: StatSheet {
        cachedStats
    }

    /// Advances the simulation by exactly `1/60` s after applying `commands`.
    public func step(_ commands: [PlayerCommand]) -> [GameEvent] {
        var events: [GameEvent] = []

        for command in commands {
            handle(command, events: &events)
        }

        // Advance simulation tick deterministically (M1+ subsystems plug in here).
        state.tick &+= 1

        return events
    }

    private func handle(_ command: PlayerCommand, events: inout [GameEvent]) {
        switch command {
        case .strike(let bellID):
            handleStrike(bellID: bellID, events: &events)
        case let .buy(upgradeID, count):
            handleBuy(upgradeID: upgradeID, count: count)
        case let .retune(bellID, pitch):
            if bellID == 0 {
                state.greatBellPitch = pitch
            }
        case .placePylon, .configurePylon, .setRoles, .setPeal, .setStrikerOffset:
            // Handled in M1–M4 work packages (WP6, WP7, WP10).
            break
        }
    }

    private func handleStrike(bellID: BellID, events: inout [GameEvent]) {
        guard bellID == 0 else { return }

        if !state.unlockedDiscoveries.contains("discovery.first_strike") {
            state.unlockedDiscoveries.append("discovery.first_strike")
            events.append(.discovery(id: "discovery.first_strike"))
        }

        let pitch = state.greatBellPitch
        let baseSpeed = content.constants.waves.baseSpeed
        let pitchBonus = content.constants.waves.pitchSpeedBonusPerIndex
        let speed = baseSpeed * (1.0 + pitchBonus * Double(pitch.index))

        let reflectionOrder: UInt8
        if cachedStats.isUnlocked(.featureEchoOrder2) {
            reflectionOrder = 2
        } else if cachedStats.isUnlocked(.featureEchoOrder1) {
            reflectionOrder = 1
        } else {
            reflectionOrder = 0
        }

        let wave = Wave(
            id: state.nextWaveID,
            origin: Vec2(x: content.constants.world.bellX, y: 0.0),
            birthTick: state.tick,
            a0: cachedStats.value(for: .greatBellA0),
            decay: cachedStats.value(for: .waveDecay),
            speed: speed,
            pitch: pitch,
            generation: 0,
            hops: 0,
            sourceKind: .bell,
            reflectionOrder: reflectionOrder
        )
        state.nextWaveID &+= 1
        events.append(.waveSpawned(wave))
    }

    private func handleBuy(upgradeID: String, count: BuyCount) {
        guard let upgrade = content.upgradesByID[upgradeID] else { return }
        let currentLevel = state.upgradeLevels[upgradeID] ?? 0
        guard currentLevel < upgrade.max else { return }

        let targetPurchases: Int
        switch count {
        case .one:
            targetPurchases = 1
        case .ten:
            targetPurchases = min(10, upgrade.max - currentLevel)
        case .max:
            targetPurchases = upgrade.max - currentLevel
        }

        var level = currentLevel
        var purchased = 0

        while purchased < targetPurchases && level < upgrade.max {
            let cost = upgrade.costForLevel(level)
            if state.spendCurrency(upgrade.cost.currency, amount: cost) {
                level += 1
                purchased += 1
            } else {
                break
            }
        }

        if purchased > 0 {
            state.upgradeLevels[upgradeID] = level
            cachedStats = StatSheet(content: content, upgradeLevels: state.upgradeLevels)
        }
    }
}
