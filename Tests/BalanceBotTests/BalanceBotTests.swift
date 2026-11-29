import Content
import Foundation
import GameCore
import XCTest

final class BalanceBotTests: XCTestCase {
    private func repoRootURL() -> URL {
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // BalanceBotTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // Repo root
    }

    func testContentLoadsAndSimulationRunsHeadless() throws {
        let content = try ContentLoader.load(from: repoRootURL().appendingPathComponent("content", isDirectory: true))
        let sim = Simulation(content: content, state: GameState(seed: 7))

        var waves = 0
        for tick in 0..<600 {
            let cmds: [PlayerCommand] = tick.isMultiple(of: 60) ? [.strike(bellID: 0)] : []
            let events = sim.step(cmds)
            waves += events.filter {
                if case .waveSpawned = $0 { return true }
                return false
            }.count
        }

        XCTAssertEqual(sim.snapshot.tick, 600)
        XCTAssertEqual(waves, 10)
        XCTAssertTrue(sim.snapshot.unlockedDiscoveries.contains("discovery.first_strike"))
    }
}
