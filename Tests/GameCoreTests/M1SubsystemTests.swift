import Content
import Foundation
import GameCore
import XCTest

private func loadM1TestContent() throws -> ContentDB {
    let url = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent() // GameCoreTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // Repo root
        .appendingPathComponent("content", isDirectory: true)
    return try ContentLoader.load(from: url)
}

final class M1WaveCrystalShardTests: XCTestCase {
    func testWavePropagationClampCapAndExpiration() throws {
        let content = try loadM1TestContent()
        let sim = Simulation(content: content, state: GameState(seed: 1))

        let eventsQ = sim.step([.strike(bellID: 0)])
        let waveQ = try XCTUnwrap(eventsQ.compactMap { event -> Wave? in
            if case .waveSpawned(let wave) = event { return wave }
            return nil
        }.first)
        XCTAssertEqual(waveQ.speed, 300.0, accuracy: 1e-9)
        XCTAssertEqual(waveQ.radius(atAge: 0.5), 150.0, accuracy: 1e-9)
        XCTAssertEqual(waveQ.amplitude(atAge: 0.5), 10.0 * exp(-0.3), accuracy: 1e-9)

        _ = sim.step([.retune(bellID: 0, pitch: .amber)])
        let eventsA = sim.step([.strike(bellID: 0)])
        let waveA = try XCTUnwrap(eventsA.compactMap { event -> Wave? in
            if case .waveSpawned(let wave) = event { return wave }
            return nil
        }.first)
        XCTAssertEqual(waveA.speed, 324.0, accuracy: 1e-9)

        for _ in 0..<105 {
            _ = sim.step([.strike(bellID: 0)])
        }
        XCTAssertLessThanOrEqual(sim.activeWaves.count, 96)
        XCTAssertEqual(sim.topWavesForRendering(limit: 16).count, 16)

        for _ in 0..<320 {
            _ = sim.step([])
        }
        XCTAssertTrue(sim.activeWaves.isEmpty)
    }

    func testResonanceTableAndStatSheetOverrides() throws {
        let content = try loadM1TestContent()
        let baseStats = StatSheet(content: content, upgradeLevels: [:])
        let expected = [1.0, 0.35, 0.12, 0.05, 0.02]
        for (idx, pitch) in Pitch.allCases.enumerated() {
            let res = WaveSystem.resonance(
                wavePitch: .quartz,
                crystalPitch: pitch,
                stats: baseStats,
                content: content
            )
            XCTAssertEqual(res, expected[idx], accuracy: 1e-9)
        }

        let broadStats = StatSheet(content: content, upgradeLevels: ["tuning.broad_mouth": 1])
        XCTAssertEqual(
            WaveSystem.resonance(wavePitch: .quartz, crystalPitch: .amber, stats: broadStats, content: content),
            0.43,
            accuracy: 1e-9
        )
        XCTAssertEqual(
            WaveSystem.resonance(wavePitch: .quartz, crystalPitch: .cobalt, stats: broadStats, content: content),
            0.16,
            accuracy: 1e-9
        )
    }

    func testInterferenceHitBufferMath() throws {
        let content = try loadM1TestContent()
        var state = GameState(seed: 2)
        state.upgradeLevels["tuning.phase_lock"] = 7 // gamma = 1.3 + 0.7 = 2.0
        let sim = Simulation(content: content, state: state)

        _ = sim.step([.strike(bellID: 0)])
        _ = sim.step([.strike(bellID: 0)])
        _ = sim.step([.strike(bellID: 0)])

        var hit101: (k: Int, strain: Double)?
        for _ in 0..<90 {
            for event in sim.step([]) {
                if case let .crystalHit(crystalID, k, strain) = event, crystalID == 101 {
                    hit101 = (k, strain)
                }
            }
        }
        let hit = try XCTUnwrap(hit101)
        let singleAmp = 10.0 * exp(-0.6 * (46.0 / 60.0))
        XCTAssertEqual(hit.k, 3)
        XCTAssertEqual(hit.strain, (3.0 * singleAmp) * 3.0, accuracy: 1e-6)
    }

    func testM1GateFiveTapsFractureSocket101AndRegrow() throws {
        let content = try loadM1TestContent()
        let sim = Simulation(content: content, state: GameState(seed: 1))
        var fracturedYield: Double?
        var fracturedK: Int?

        for tap in 0..<5 {
            let events = sim.step([.strike(bellID: 0)])
            for event in events {
                if case let .crystalFractured(id, _, yield, k) = event, id == 101 {
                    fracturedYield = yield
                    fracturedK = k
                }
            }
            let waitTicks = (tap < 4) ? 14 : 90
            for _ in 0..<waitTicks {
                for event in sim.step([]) {
                    if case let .crystalFractured(id, _, yield, k) = event, id == 101 {
                        fracturedYield = yield
                        fracturedK = k
                    }
                }
            }
        }

        XCTAssertEqual(fracturedYield, 3.0)
        XCTAssertEqual(fracturedK, 1)
        let crystal101 = try XCTUnwrap(sim.snapshot.crystals.first(where: { $0.socketID == 101 }))
        XCTAssertFalse(crystal101.isAlive)

        for _ in 0..<480 {
            _ = sim.step([])
        }
        let regrown = try XCTUnwrap(sim.snapshot.crystals.first(where: { $0.socketID == 101 }))
        XCTAssertTrue(regrown.isAlive)
        XCTAssertEqual(regrown.hp, 30.0, accuracy: 1e-9)
    }

    func testShardPhysicsAnd400CapBundlingZeroLoss() throws {
        let content = try loadM1TestContent()
        var shards = ShardSystem()
        var state = GameState(seed: 7)
        let totalYield = 500.0 * 3.0

        for idx in 0..<500 {
            let pitch: Pitch = (idx % 2 == 0) ? .quartz : .amber
            let originX = (idx % 2 == 0) ? 18.0 : 372.0
            shards.spawnShards(
                origin: Vec2(x: originX, y: 180.0),
                pitch: pitch,
                yieldAmount: 3.0,
                constants: content.constants,
                rng: &state.rng
            )
            XCTAssertLessThanOrEqual(shards.airborneShards.count, 400)
        }

        let airborneSum = shards.airborneShards.reduce(0.0) { $0 + $1.value }
        XCTAssertEqual(airborneSum, totalYield, accuracy: 1e-6)

        var events: [GameEvent] = []
        for _ in 0..<400 where !shards.airborneShards.isEmpty {
            shards.step(state: &state, constants: content.constants, dt: Simulation.fixedDeltaTime, events: &events)
            state.tick &+= 1
        }
        XCTAssertTrue(shards.airborneShards.isEmpty)
        let floorSum = state.floorHeightmap.bins.reduce(0.0) { $0 + $1.totalValue }
        let bankedSum = state.balance(of: .quartz) + state.balance(of: .amber)
        XCTAssertEqual(floorSum + bankedSum, totalYield, accuracy: 1e-6)
    }

    func testFloorHeightmapSpillReposeChutesAndPileDampening() throws {
        let content = try loadM1TestContent()
        var state = GameState(seed: 3)
        state.floorHeightmap.bins[48].add(pitch: .quartz, amount: 40.0) // 48 u > 40 u max
        state.floorHeightmap.bins[2].add(pitch: .quartz, amount: 5.0)   // left chute
        state.floorHeightmap.bins[94].add(pitch: .quartz, amount: 7.0)  // right chute
        state.floorHeightmap.bins[91].add(pitch: .quartz, amount: 1.5)  // D-008 floor boundary (1.8 u <= 2 u)

        let sim = Simulation(content: content, state: state)
        XCTAssertEqual(sim.pileDampeningFactor, 0.5, accuracy: 1e-9)

        let events = sim.step([.strike(bellID: 0)])
        let wave = try XCTUnwrap(events.compactMap { event -> Wave? in
            if case .waveSpawned(let item) = event { return item }
            return nil
        }.first)
        XCTAssertEqual(wave.a0, 5.0, accuracy: 1e-6)

        let snap = sim.snapshot
        let centerHeight = snap.floorHeightmap.height(atBin: 48, heightPerShardValue: 1.2)
        XCTAssertLessThanOrEqual(centerHeight, 40.0 + 1e-6)
        XCTAssertGreaterThan(snap.floorHeightmap.bins[47].totalValue, 0.0)
        XCTAssertGreaterThan(snap.floorHeightmap.bins[49].totalValue, 0.0)
        XCTAssertEqual(snap.balance(of: .quartz), 12.0, accuracy: 1e-6)
        XCTAssertEqual(snap.floorHeightmap.bins[91].totalValue, 1.5, accuracy: 1e-9)
    }
}

final class M1MiteStrikerDiscoveryTests: XCTestCase {
    func testCarrierMiteScoopReturnAndBank() throws {
        let content = try loadM1TestContent()
        var state = GameState(seed: 4)
        state.upgradeLevels["mite.hatch"] = 1
        state.floorHeightmap.bins[25].add(pitch: .quartz, amount: 3.0) // x ≈ 102
        let sim = Simulation(content: content, state: state)

        var sawBanked = false
        for _ in 0..<360 {
            for event in sim.step([]) {
                if case let .shardsBanked(pitch, amount) = event, pitch == .quartz, amount > 0.0 {
                    sawBanked = true
                }
            }
            if sawBanked { break }
        }
        XCTAssertTrue(sawBanked)
        XCTAssertEqual(sim.snapshot.balance(of: .quartz), 1.0, accuracy: 1e-6)
        XCTAssertEqual(sim.snapshot.lifetimeCurrencies[.quartz] ?? 0.0, 1.0, accuracy: 1e-6)
    }

    func testMiteWaveStunAndPerWaveDedup() throws {
        let content = try loadM1TestContent()
        var state = GameState(seed: 5)
        state.upgradeLevels["mite.hatch"] = 1
        state.upgradeLevels["bell.heavier_clapper"] = 6 // a0 ≈ 38.15 > 25.0 stun threshold
        state.mites = [MiteState(id: 1, x: 220.0)]
        let sim = Simulation(content: content, state: state)

        var stunEvents = 0
        for tick in 0..<45 {
            let cmds: [PlayerCommand] = (tick == 0) ? [.strike(bellID: 0)] : []
            for event in sim.step(cmds) {
                if case .mitesStunned(let count) = event {
                    stunEvents += count
                }
            }
        }
        XCTAssertEqual(stunEvents, 1)
        let miteAfterRecover = try XCTUnwrap(sim.snapshot.mites.first)
        XCTAssertNotEqual(miteAfterRecover.state, .stunned)
    }

    func testStrikerBeatAndPreBeatTrueStrike() throws {
        let content = try loadM1TestContent()
        var state = GameState(seed: 6)
        state.upgradeLevels["striker.build"] = 1
        let sim = Simulation(content: content, state: state)

        var beats = 0
        var waves = 0
        for _ in 0..<120 {
            for event in sim.step([]) {
                if case .beat = event { beats += 1 }
                if case .waveSpawned = event { waves += 1 }
            }
        }
        XCTAssertEqual(beats, 1)
        XCTAssertEqual(waves, 1)

        for _ in 0..<117 { _ = sim.step([]) }
        XCTAssertGreaterThan(sim.strikerBeatProgress, 0.9)

        let preEvents = sim.step([.strike(bellID: 0)])
        XCTAssertTrue(preEvents.contains(.trueStrike))
        XCTAssertEqual(sim.snapshot.humLevel, 0.05, accuracy: 1e-9)
        let trueWave = try XCTUnwrap(preEvents.compactMap { event -> Wave? in
            if case .waveSpawned(let item) = event { return item }
            return nil
        }.first)
        XCTAssertEqual(trueWave.a0, 30.0, accuracy: 1e-6)

        var beatWaves = 0
        for _ in 0..<3 {
            for event in sim.step([]) {
                if case .waveSpawned = event { beatWaves += 1 }
            }
        }
        XCTAssertEqual(beatWaves, 0)

        let postFollowUp = sim.step([.strike(bellID: 0)])
        XCTAssertFalse(postFollowUp.contains(.trueStrike))
    }

    func testStrikerPostBeatTrueStrikeAndNoPhantomBeforeFirstBeat() throws {
        let content = try loadM1TestContent()
        var state = GameState(seed: 8)
        state.upgradeLevels["striker.build"] = 1
        let sim = Simulation(content: content, state: state)

        let earlyEvents = sim.step([.strike(bellID: 0)])
        XCTAssertFalse(earlyEvents.contains(.trueStrike))

        for _ in 0..<119 { _ = sim.step([]) } // reaches beat 1 on tick 120
        for _ in 0..<3 { _ = sim.step([]) }   // 50 ms post-beat

        let postEvents = sim.step([.strike(bellID: 0)])
        XCTAssertTrue(postEvents.contains(.trueStrike))
        XCTAssertEqual(sim.snapshot.humLevel, 0.05, accuracy: 1e-9)

        let secondPostEvents = sim.step([.strike(bellID: 0)])
        XCTAssertFalse(secondPostEvents.contains(.trueStrike))
    }

    func testM1DiscoveriesAndBuyUnlockGating() throws {
        let content = try loadM1TestContent()
        var state = GameState(seed: 9)
        state.addCurrency(.quartz, amount: 4.0)
        let sim = Simulation(content: content, state: state)

        _ = sim.step([.buy(upgradeID: "mite.hatch", count: .one)])
        XCTAssertEqual(sim.snapshot.upgradeLevels["mite.hatch"] ?? 0, 0)

        let firstStrike = sim.step([.strike(bellID: 0)])
        let secondStrike = sim.step([.strike(bellID: 0)])
        XCTAssertTrue(firstStrike.contains(.discovery(id: "discovery.first_strike")))
        XCTAssertFalse(secondStrike.contains(.discovery(id: "discovery.first_strike")))

        var stateBurrow = sim.snapshot
        stateBurrow.addCurrency(.quartz, amount: 1.0) // total 5 Q
        let sim2 = Simulation(content: content, state: stateBurrow)
        let burrowEvents = sim2.step([])
        XCTAssertTrue(burrowEvents.contains(.discovery(id: "discovery.mite_burrow")))
        _ = sim2.step([.buy(upgradeID: "mite.hatch", count: .one)])
        XCTAssertEqual(sim2.snapshot.upgradeLevels["mite.hatch"], 1)

        var stateStriker = sim2.snapshot
        stateStriker.addCurrency(.quartz, amount: 35.0) // lifetime 40 Q
        let sim3 = Simulation(content: content, state: stateStriker)
        let strikerEvents = sim3.step([])
        XCTAssertTrue(strikerEvents.contains(.discovery(id: "discovery.striker_arm")))
    }
}
