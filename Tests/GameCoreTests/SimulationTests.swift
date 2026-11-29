import Content
import Foundation
import GameCore
import XCTest

final class SimulationTests: XCTestCase {
    private func loadContent() throws -> ContentDB {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // GameCoreTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // Repo root
            .appendingPathComponent("content", isDirectory: true)
        return try ContentLoader.load(from: url)
    }

    private struct DeterminismRunResult {
        let hash: UInt64
        let mites: Int
        let strikerUnlocked: Bool
        let lifetimeQuartz: Double
    }

    /// Spec Section 14: 100,000 ticks with identical seed & command log produce identical GameState hash.
    func testDeterminismOver100kTicks() throws {
        let content = try loadContent()

        func runOnce() throws -> DeterminismRunResult {
            var initialState = GameState(seed: 0xC0FF_EE42)
            initialState.addCurrency(.quartz, amount: 1_000.0)
            let sim = Simulation(content: content, state: initialState)

            for tick in 0..<100_000 {
                var cmds: [PlayerCommand] = []
                if tick % 120 == 0 { cmds.append(.strike(bellID: 0)) }
                if tick == 300 { cmds.append(.buy(upgradeID: "mite.hatch", count: .one)) }
                if tick == 400 { cmds.append(.buy(upgradeID: "striker.build", count: .one)) }
                if tick == 500 { cmds.append(.buy(upgradeID: "bell.heavier_clapper", count: .ten)) }
                if tick == 2_000 { cmds.append(.retune(bellID: 0, pitch: .amber)) }
                if tick == 4_000 { cmds.append(.retune(bellID: 0, pitch: .quartz)) }
                _ = sim.step(cmds)
            }
            return DeterminismRunResult(
                hash: try sim.snapshot.deterministicHash(),
                mites: sim.snapshot.mites.count,
                strikerUnlocked: sim.stats.isUnlocked(.featureStriker),
                lifetimeQuartz: sim.snapshot.lifetimeCurrencies[.quartz] ?? 0.0
            )
        }

        let runA = try runOnce()
        let runB = try runOnce()
        XCTAssertEqual(runA.hash, runB.hash)
        XCTAssertGreaterThanOrEqual(runA.mites, 1)
        XCTAssertTrue(runA.strikerUnlocked)
        XCTAssertGreaterThan(runA.lifetimeQuartz, 1_000.0)
    }

    func testSplitMix64DeterminismAndRange() {
        var rngA = SplitMix64(seed: 12345)
        var rngB = SplitMix64(seed: 12345)

        for _ in 0..<1000 {
            XCTAssertEqual(rngA.next(), rngB.next())
            let unit = rngA.nextUnitDouble()
            let unitB = rngB.nextUnitDouble()
            XCTAssertEqual(unit, unitB)
            XCTAssertGreaterThanOrEqual(unit, 0.0)
            XCTAssertLessThan(unit, 1.0)
        }
    }

    func testStatSheetOrderAddThenMulThenSetThenUnlock() throws {
        let baseContent = try loadContent()
        let customUpgrades = [
            UpgradeDef(
                id: "test.add",
                structure: .greatBell,
                nameKey: "test.add",
                max: 5,
                cost: UpgradeCostDef(currency: .quartz, base: 1, growth: 1),
                effects: [StatEffectDef(stat: StatKey.greatBellA0.rawValue, op: .add, value: 5.0)],
                touches: ["damage"],
                unlock: "discovery.first_strike"
            ),
            UpgradeDef(
                id: "test.mul",
                structure: .greatBell,
                nameKey: "test.mul",
                max: 5,
                cost: UpgradeCostDef(currency: .quartz, base: 1, growth: 1),
                effects: [StatEffectDef(stat: StatKey.greatBellA0.rawValue, op: .mul, value: 2.0)],
                touches: ["damage"],
                unlock: "discovery.first_strike"
            ),
            UpgradeDef(
                id: "test.unlock",
                structure: .strikerArm,
                nameKey: "test.unlock",
                max: 1,
                cost: UpgradeCostDef(currency: .quartz, base: 1, growth: 1),
                effects: [StatEffectDef(stat: StatKey.featureStriker.rawValue, op: .unlock, value: 1.0)],
                touches: ["great_bell"],
                unlock: "discovery.first_strike"
            )
        ]
        let db = ContentDB(
            constants: baseContent.constants,
            chambers: baseContent.chambers,
            crystals: baseContent.crystals,
            upgrades: customUpgrades,
            discoveries: baseContent.discoveries,
            islandGeometries: baseContent.islandGeometries
        )

        // Base a0 = 10; add (+5 * 2) = 20; mul (* 2^2) = 80
        let sheet = StatSheet(content: db, upgradeLevels: [
            "test.add": 2,
            "test.mul": 2,
            "test.unlock": 1
        ])
        XCTAssertEqual(sheet.value(for: .greatBellA0), 80.0, accuracy: 1e-9)
        XCTAssertTrue(sheet.isUnlocked(.featureStriker))
        XCTAssertFalse(sheet.isUnlocked(.featureSympathy))
    }

    func testAffordabilityFloatEdgeTolerance() {
        XCTAssertTrue(GameState.canAfford(cost: 100.0 + 5e-8, balance: 100.0))
        XCTAssertFalse(GameState.canAfford(cost: 100.01, balance: 100.0))
    }

    func testNumberFormattingEdges() {
        XCTAssertEqual(TollworksNumberFormat.format(0), "0")
        XCTAssertEqual(TollworksNumberFormat.format(9_412), "9,412")
        XCTAssertEqual(TollworksNumberFormat.format(9_999), "9,999")
        XCTAssertEqual(TollworksNumberFormat.format(10_000), "10.0K")
        XCTAssertEqual(TollworksNumberFormat.format(12_400_000), "12.4M")
        XCTAssertEqual(TollworksNumberFormat.format(1e18), "1.00e18")
        XCTAssertEqual(TollworksNumberFormat.format(4.21e21), "4.21e21")
        XCTAssertEqual(TollworksNumberFormat.format(9_412, forceScientific: true), "9.41e3")
    }
}
