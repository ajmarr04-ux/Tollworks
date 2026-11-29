import Content
import Foundation

/// Manages the Striker Arm beat loop, pre/post-beat True Strike window, and M1 discovery triggers.
enum StrikerSystem {
    static let beatEpsilon: Double = 1e-9

    /// Evaluates a manual Great Bell strike and returns its amplitude multiplier (`3x` on True Strike, else `1x`).
    static func evaluateManualStrike(
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef,
        events: inout [GameEvent]
    ) -> Double {
        state.striker.timeSinceLastTouch = 0.0
        guard stats.isUnlocked(.featureStriker) else { return 1.0 }

        let interval = max(constants.striker.minInterval, stats.value(for: .strikerInterval))
        let window = stats.value(for: .strikerTrueStrikeWindow)

        if !state.striker.beatConsumed && (interval - state.striker.beatTimer) <= window + beatEpsilon {
            state.striker.beatConsumed = true
            state.striker.timeSinceLastBeat = StrikerState.noRecentBeatSentinel
            return applyTrueStrike(state: &state, stats: stats, constants: constants, events: &events)
        }

        if state.striker.timeSinceLastBeat <= window + beatEpsilon {
            state.striker.timeSinceLastBeat = StrikerState.noRecentBeatSentinel
            return applyTrueStrike(state: &state, stats: stats, constants: constants, events: &events)
        }

        return 1.0
    }

    /// Advances Striker timers by `dt` and returns `true` if an unconsumed beat triggers an auto-strike.
    static func tick(
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef,
        dt: Double,
        events: inout [GameEvent]
    ) -> Bool {
        state.striker.timeSinceLastTouch += dt
        guard stats.isUnlocked(.featureStriker) else { return false }

        let interval = max(constants.striker.minInterval, stats.value(for: .strikerInterval))
        state.striker.beatTimer += dt
        state.striker.timeSinceLastBeat = min(
            StrikerState.noRecentBeatSentinel,
            state.striker.timeSinceLastBeat + dt
        )

        guard state.striker.beatTimer + beatEpsilon >= interval else { return false }

        let wrapped = state.striker.beatTimer - interval
        state.striker.beatTimer = wrapped >= interval ? 0.0 : max(0.0, wrapped)
        events.append(.beat)

        if state.striker.beatConsumed {
            state.striker.beatConsumed = false
            state.striker.timeSinceLastBeat = StrikerState.noRecentBeatSentinel
            return false
        }

        state.striker.timeSinceLastBeat = 0.0
        return true
    }

    /// Returns normalized beat progress in `0.0...1.0` (`0.0` when Striker is locked).
    static func beatProgress(
        state: GameState,
        stats: StatSheet,
        constants: ConstantsDef
    ) -> Double {
        guard stats.isUnlocked(.featureStriker) else { return 0.0 }
        let interval = max(constants.striker.minInterval, stats.value(for: .strikerInterval))
        guard interval > 0.0 else { return 0.0 }
        return min(1.0, max(0.0, state.striker.beatTimer / interval))
    }

    /// Checks and unlocks M1 progression discoveries idempotently in canonical order.
    static func checkDiscoveries(state: inout GameState, events: inout [GameEvent]) {
        let bankedQuartz = state.balance(of: .quartz)
        let lifetimeQuartz = state.lifetimeCurrencies[.quartz] ?? 0.0
        if max(bankedQuartz, lifetimeQuartz) >= 5.0 {
            unlockDiscovery("discovery.mite_burrow", state: &state, events: &events)
        }
        if lifetimeQuartz >= 40.0 {
            unlockDiscovery("discovery.striker_arm", state: &state, events: &events)
        }
    }

    /// Unlocks a discovery ID once and emits `.discovery(id:)`.
    static func unlockDiscovery(_ id: String, state: inout GameState, events: inout [GameEvent]) {
        guard !state.unlockedDiscoveries.contains(id) else { return }
        state.unlockedDiscoveries.append(id)
        events.append(.discovery(id: id))
    }

    private static func applyTrueStrike(
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef,
        events: inout [GameEvent]
    ) -> Double {
        events.append(.trueStrike)
        let oldHum = state.humLevel
        state.humLevel = min(1.0, oldHum + constants.striker.trueStrikeHumBonus)
        if state.humLevel != oldHum {
            events.append(.humChanged(state.humLevel))
        }
        return stats.value(for: .strikerTrueStrikeMultiplier)
    }
}
