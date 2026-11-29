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
    private var waveSystem: WaveSystem
    private var shardSystem: ShardSystem
    private var miteSystem: MiteSystem

    public init(content: ContentDB, state: GameState) {
        self.content = content
        self.state = state
        self.cachedStats = StatSheet(content: content, upgradeLevels: state.upgradeLevels)
        self.waveSystem = WaveSystem()
        self.shardSystem = ShardSystem()
        self.miteSystem = MiteSystem()

        if self.state.crystals.isEmpty {
            CrystalSystem.seedChamber1(into: &self.state, content: content)
        }
        if self.state.floorHeightmap.bins.isEmpty {
            self.state.floorHeightmap = FloorHeightmap.empty(
                worldWidth: content.constants.world.width,
                binWidth: content.constants.shards.heightmapBinWidth
            )
        }
        MiteSystem.syncMiteCount(state: &self.state, stats: self.cachedStats, constants: content.constants)
    }

    public var snapshot: GameState {
        state
    }

    public var stats: StatSheet {
        cachedStats
    }

    /// Transient active simulation waves (not persisted in `GameState`).
    public var activeWaves: [Wave] {
        waveSystem.activeWaves
    }

    /// Returns up to `limit` strongest active waves for shader rendering.
    public func topWavesForRendering(limit: Int) -> [Wave] {
        waveSystem.topWavesForRendering(limit: limit, atTick: state.tick)
    }

    /// Transient airborne shard particles for Scene rendering.
    public var airborneShards: [ShardParticle] {
        shardSystem.airborneShards
    }

    /// Current bell pile dampening multiplier `1 / (1 + P / K)`.
    public var pileDampeningFactor: Double {
        ShardSystem.pileDampeningFactor(
            heightmap: state.floorHeightmap,
            stats: cachedStats,
            constants: content.constants
        )
    }

    /// Normalized Striker Arm beat progress in `0.0...1.0` (`0.0` when locked).
    public var strikerBeatProgress: Double {
        StrikerSystem.beatProgress(
            state: state,
            stats: cachedStats,
            constants: content.constants
        )
    }

    /// Advances the simulation by exactly `1/60` s after applying `commands`.
    public func step(_ commands: [PlayerCommand]) -> [GameEvent] {
        var events: [GameEvent] = []
        let dt = Self.fixedDeltaTime

        for command in commands {
            handle(command, events: &events)
        }

        if StrikerSystem.tick(
            state: &state,
            stats: cachedStats,
            constants: content.constants,
            dt: dt,
            events: &events
        ) {
            spawnGreatBellWave(multiplier: 1.0, events: &events)
        }

        stepWavesAndCrystals(events: &events)
        CrystalSystem.stepRegrow(state: &state, dt: dt)
        shardSystem.step(state: &state, constants: content.constants, dt: dt, events: &events)
        miteSystem.step(
            state: &state,
            stats: cachedStats,
            content: content,
            activeWaves: waveSystem.activeWaves,
            events: &events
        )
        waveSystem.expireWaves(atTick: state.tick &+ 1, content: content)
        StrikerSystem.checkDiscoveries(state: &state, events: &events)

        state.tick &+= 1
        return events
    }

    private func stepWavesAndCrystals(events: inout [GameEvent]) {
        let strainHits = waveSystem.step(
            state: state,
            stats: cachedStats,
            content: content,
            events: &events
        )
        for hit in strainHits {
            if let fracture = CrystalSystem.applyStrain(
                hit,
                state: &state,
                content: content,
                events: &events
            ) {
                shardSystem.spawnShards(
                    origin: fracture.position,
                    pitch: fracture.pitch,
                    yieldAmount: fracture.yieldAmount,
                    constants: content.constants,
                    rng: &state.rng
                )
            }
        }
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
            // Handled in M2–M4 work packages.
            break
        }
    }

    private func handleStrike(bellID: BellID, events: inout [GameEvent]) {
        guard bellID == 0 else { return }

        StrikerSystem.unlockDiscovery("discovery.first_strike", state: &state, events: &events)
        let multiplier = StrikerSystem.evaluateManualStrike(
            state: &state,
            stats: cachedStats,
            constants: content.constants,
            events: &events
        )
        spawnGreatBellWave(multiplier: multiplier, events: &events)
    }

    private func spawnGreatBellWave(multiplier: Double, events: inout [GameEvent]) {
        let rawA0 = cachedStats.value(for: .greatBellA0) * pileDampeningFactor * multiplier
        let params = WaveSpawnParams(
            origin: Vec2(x: content.constants.world.bellX, y: 0.0),
            rawA0: rawA0,
            pitch: state.greatBellPitch,
            sourceKind: .bell
        )
        waveSystem.spawnWave(
            params: params,
            state: &state,
            stats: cachedStats,
            content: content,
            events: &events
        )
    }

    private func handleBuy(upgradeID: String, count: BuyCount) {
        guard let upgrade = content.upgradesByID[upgradeID] else { return }
        guard upgrade.unlock.isEmpty || state.unlockedDiscoveries.contains(upgrade.unlock) else {
            return
        }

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
            MiteSystem.syncMiteCount(state: &state, stats: cachedStats, constants: content.constants)
        }
    }
}
