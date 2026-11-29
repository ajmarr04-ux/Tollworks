import Content
import Foundation
import GameCore

public enum PolicyKind: String, CaseIterable, Sendable {
    case idle
    case casual
    case active
}

public protocol BotPolicy: Sendable {
    var kind: PolicyKind { get }
    mutating func commands(for state: GameState, content: ContentDB) -> [PlayerCommand]
}

public struct SkeletonPolicy: BotPolicy {
    public let kind: PolicyKind

    public init(kind: PolicyKind) {
        self.kind = kind
    }

    public mutating func commands(for state: GameState, content: ContentDB) -> [PlayerCommand] {
        switch kind {
        case .idle:
            // Idle policy strikes once to start, then relies on Striker once built.
            return state.tick == 0 ? [.strike(bellID: 0)] : []
        case .casual:
            // Casual policy taps periodically every 2 seconds (120 ticks).
            return state.tick.isMultiple(of: 120) ? [.strike(bellID: 0)] : []
        case .active:
            // Active policy taps every 1 second (60 ticks).
            return state.tick.isMultiple(of: 60) ? [.strike(bellID: 0)] : []
        }
    }
}

public struct BotSummary: Sendable, Equatable {
    public let policy: PolicyKind
    public let seed: UInt64
    public let ticksSimulated: UInt64
    public let simulatedSeconds: Double
    public let wavesSpawned: Int
    public let discoveriesUnlocked: Int
    public let finalStateHash: UInt64

    public static let csvHeader = "policy,seed,ticks,simulated_seconds,waves_spawned,discoveries,state_hash"

    public var csvRow: String {
        let secs = String(format: "%.2f", simulatedSeconds)
        return [
            policy.rawValue,
            "\(seed)",
            "\(ticksSimulated)",
            secs,
            "\(wavesSpawned)",
            "\(discoveriesUnlocked)",
            "\(finalStateHash)"
        ].joined(separator: ",")
    }
}

public enum BotRunner {
    public static func run(
        content: ContentDB,
        policyKind: PolicyKind,
        seed: UInt64,
        ticks: UInt64
    ) throws -> BotSummary {
        var policy = SkeletonPolicy(kind: policyKind)
        let sim = Simulation(content: content, state: GameState(seed: seed))
        var wavesSpawned = 0

        for _ in 0..<ticks {
            let cmds = policy.commands(for: sim.snapshot, content: content)
            let events = sim.step(cmds)
            for event in events {
                if case .waveSpawned = event {
                    wavesSpawned += 1
                }
            }
        }

        let finalState = sim.snapshot
        return BotSummary(
            policy: policyKind,
            seed: seed,
            ticksSimulated: finalState.tick,
            simulatedSeconds: Double(finalState.tick) * Simulation.fixedDeltaTime,
            wavesSpawned: wavesSpawned,
            discoveriesUnlocked: finalState.unlockedDiscoveries.count,
            finalStateHash: try finalState.deterministicHash()
        )
    }
}
