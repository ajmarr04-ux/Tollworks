import Content
import Foundation

/// Manages Resonant Mite spawning, Carrier FSM (seeking/returning/stunned), and wave stun deduplication.
public struct MiteSystem: Sendable {
    private struct WaveMiteKey: Hashable, Sendable {
        let waveID: UInt32
        let miteID: Int
    }

    private static let epsilon: Double = 1e-9
    private static let dustThreshold: Double = 1e-12
    private static let leftChuteTargetX: Double = 20.0
    private static let rightChuteTargetX: Double = 370.0

    private var stunnedPairs: Set<WaveMiteKey> = []

    public init() {}

    /// Synchronizes `state.mites` count with `Int(stats.value(for: .miteCount))`.
    public static func syncMiteCount(
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef
    ) {
        let targetCount = max(0, Int(stats.value(for: .miteCount).rounded(.down)))
        while state.mites.count < targetCount {
            let nextID = (state.mites.map(\.id).max() ?? 0) + 1
            state.mites.append(MiteState(id: nextID, x: constants.world.bellX))
        }
        while state.mites.count > targetCount {
            let removed = state.mites.removeLast()
            if let pitch = removed.carriedPitch, removed.carriedAmount > 0.0 {
                let idx = state.floorHeightmap.binIndex(forX: removed.x)
                state.floorHeightmap.bins[idx].add(pitch: pitch, amount: removed.carriedAmount)
            }
        }
    }

    /// Advances all mites for one fixed tick, checking wave stuns before movement.
    mutating func step(
        state: inout GameState,
        stats: StatSheet,
        content: ContentDB,
        activeWaves: [Wave],
        events: inout [GameEvent]
    ) {
        let constants = content.constants
        Self.syncMiteCount(state: &state, stats: stats, constants: constants)
        guard !state.mites.isEmpty else {
            stunnedPairs.removeAll(keepingCapacity: true)
            return
        }

        let newlyStunned = applyWaveStuns(
            state: &state,
            stats: stats,
            constants: constants,
            activeWaves: activeWaves,
            events: &events
        )

        var banked: [Pitch: Double] = [:]
        for idx in state.mites.indices where !newlyStunned.contains(idx) {
            stepMite(
                at: idx,
                state: &state,
                stats: stats,
                constants: constants,
                banked: &banked
            )
        }

        for pitch in Pitch.allCases {
            if let amount = banked[pitch], amount > 0.0 {
                state.addCurrency(pitch.currency, amount: amount)
                events.append(.shardsBanked(pitch: pitch, amount: amount))
            }
        }
    }

    private mutating func applyWaveStuns(
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef,
        activeWaves: [Wave],
        events: inout [GameEvent]
    ) -> Set<Int> {
        if !stunnedPairs.isEmpty {
            let activeIDs = Set(activeWaves.map(\.id))
            stunnedPairs = stunnedPairs.filter { activeIDs.contains($0.waveID) }
        }

        let dt = Simulation.fixedDeltaTime
        let currentTick = state.tick
        let nextTick = currentTick &+ 1
        let threshold = stats.value(for: .miteStunThreshold)
        let stunDuration = constants.mites.stunDuration

        var newlyStunned: Set<Int> = []
        var stunnedCount = 0

        for wave in activeWaves {
            let agePrev = Double(currentTick &- wave.birthTick) * dt
            let ageNow = Double(nextTick &- wave.birthTick) * dt
            let ampNow = wave.amplitude(atAge: ageNow)
            guard ampNow > threshold else { continue }

            let rPrev = wave.radius(atAge: agePrev)
            let rNow = wave.radius(atAge: ageNow)
            let check = WaveStunCheck(wave: wave, rPrev: rPrev, rNow: rNow, stunDuration: stunDuration)
            stunMitesCrossedByWave(
                check,
                state: &state,
                newlyStunned: &newlyStunned,
                stunnedCount: &stunnedCount
            )
        }

        if stunnedCount > 0 {
            events.append(.mitesStunned(count: stunnedCount))
        }
        return newlyStunned
    }

    private struct WaveStunCheck {
        let wave: Wave
        let rPrev: Double
        let rNow: Double
        let stunDuration: Double
    }

    private mutating func stunMitesCrossedByWave(
        _ check: WaveStunCheck,
        state: inout GameState,
        newlyStunned: inout Set<Int>,
        stunnedCount: inout Int
    ) {
        for idx in state.mites.indices {
            let mite = state.mites[idx]
            let dist = Vec2(x: mite.x, y: 0.0).distance(to: check.wave.origin)
            let crossed = (check.rPrev == 0.0)
                ? (dist <= check.rNow)
                : (check.rPrev < dist && dist <= check.rNow)
            guard crossed else { continue }

            let key = WaveMiteKey(waveID: check.wave.id, miteID: mite.id)
            if stunnedPairs.insert(key).inserted {
                state.mites[idx].state = .stunned
                state.mites[idx].stunRemaining = check.stunDuration
                if newlyStunned.insert(idx).inserted {
                    stunnedCount += 1
                }
            }
        }
    }

    private func stepMite(
        at idx: Int,
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef,
        banked: inout [Pitch: Double]
    ) {
        let dt = Simulation.fixedDeltaTime
        switch state.mites[idx].state {
        case .stunned:
            stepStunned(at: idx, state: &state, dt: dt)
        case .seeking:
            stepSeeking(at: idx, state: &state, stats: stats, constants: constants)
        case .returning:
            stepReturning(at: idx, state: &state, stats: stats, constants: constants, banked: &banked)
        }
    }

    private func stepStunned(at idx: Int, state: inout GameState, dt: Double) {
        state.mites[idx].stunRemaining -= dt
        if state.mites[idx].stunRemaining <= Self.epsilon {
            state.mites[idx].stunRemaining = 0.0
            state.mites[idx].state = state.mites[idx].carriedAmount > 0.0 ? .returning : .seeking
        }
    }

    private func stepSeeking(
        at idx: Int,
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef
    ) {
        let dt = Simulation.fixedDeltaTime
        let speed = stats.value(for: .miteSpeed)
        guard let targetBin = findRichestNonChuteBin(
            miteX: state.mites[idx].x,
            heightmap: state.floorHeightmap,
            world: constants.world
        ) else {
            driftTowardBell(at: idx, state: &state, speed: speed, bellX: constants.world.bellX)
            return
        }

        let targetX = state.floorHeightmap.binCenter(forIndex: targetBin)
        let stepDist = speed * dt
        let delta = targetX - state.mites[idx].x
        if abs(delta) <= stepDist {
            state.mites[idx].x = targetX
            scoopFromBin(targetBin, miteIndex: idx, state: &state, carryCap: stats.value(for: .miteCarry))
        } else {
            state.mites[idx].x += (delta > 0.0 ? stepDist : -stepDist)
            advanceWalkPhase(at: idx, state: &state, dt: dt)
        }
    }

    private func stepReturning(
        at idx: Int,
        state: inout GameState,
        stats: StatSheet,
        constants: ConstantsDef,
        banked: inout [Pitch: Double]
    ) {
        guard let pitch = state.mites[idx].carriedPitch, state.mites[idx].carriedAmount > 0.0 else {
            state.mites[idx].state = .seeking
            return
        }

        let dt = Simulation.fixedDeltaTime
        let stepDist = stats.value(for: .miteSpeed) * dt
        let chuteX = state.mites[idx].x <= constants.world.bellX
            ? Self.leftChuteTargetX
            : Self.rightChuteTargetX
        let delta = chuteX - state.mites[idx].x

        if abs(delta) <= stepDist {
            state.mites[idx].x = chuteX
            banked[pitch, default: 0.0] += state.mites[idx].carriedAmount
            state.mites[idx].carriedPitch = nil
            state.mites[idx].carriedAmount = 0.0
            state.mites[idx].state = .seeking
        } else {
            state.mites[idx].x += (delta > 0.0 ? stepDist : -stepDist)
            advanceWalkPhase(at: idx, state: &state, dt: dt)
        }
    }

    private func findRichestNonChuteBin(
        miteX: Double,
        heightmap: FloorHeightmap,
        world: WorldConstants
    ) -> Int? {
        var bestIdx: Int?
        var bestValue = 0.0
        var bestDist = Double.greatestFiniteMagnitude

        for idx in heightmap.bins.indices {
            guard !ShardSystem.isChuteBin(index: idx, heightmap: heightmap, world: world) else { continue }
            let val = heightmap.bins[idx].totalValue
            guard val > Self.dustThreshold else { continue }
            let dist = abs(heightmap.binCenter(forIndex: idx) - miteX)

            if isBetterTarget(candidate: (val, dist), best: (bestValue, bestDist)) {
                bestValue = val
                bestDist = dist
                bestIdx = idx
            }
        }
        return bestIdx
    }

    private func isBetterTarget(
        candidate: (Double, Double),
        best: (Double, Double)
    ) -> Bool {
        let (val, dist) = candidate
        let (bestVal, bestDist) = best
        if val > bestVal + Self.dustThreshold { return true }
        if abs(val - bestVal) <= Self.dustThreshold && dist < bestDist - Self.dustThreshold {
            return true
        }
        return false
    }

    private func scoopFromBin(
        _ binIdx: Int,
        miteIndex idx: Int,
        state: inout GameState,
        carryCap: Double
    ) {
        var bestPitch: Pitch?
        var bestAmount = 0.0
        for pitch in Pitch.allCases {
            let amount = state.floorHeightmap.bins[binIdx].values[pitch] ?? 0.0
            if amount > bestAmount {
                bestAmount = amount
                bestPitch = pitch
            }
        }
        guard let chosenPitch = bestPitch, bestAmount > Self.dustThreshold else { return }

        var scooped = min(bestAmount, max(0.0, carryCap))
        let leftover = bestAmount - scooped
        if leftover <= Self.dustThreshold {
            scooped = bestAmount
            state.floorHeightmap.bins[binIdx].values.removeValue(forKey: chosenPitch)
        } else {
            state.floorHeightmap.bins[binIdx].values[chosenPitch] = leftover
        }

        if scooped > 0.0 {
            state.mites[idx].carriedPitch = chosenPitch
            state.mites[idx].carriedAmount = scooped
            state.mites[idx].state = .returning
        }
    }

    private func driftTowardBell(
        at idx: Int,
        state: inout GameState,
        speed: Double,
        bellX: Double
    ) {
        let dt = Simulation.fixedDeltaTime
        let delta = bellX - state.mites[idx].x
        guard abs(delta) > 1.0 else { return }
        let stepDist = speed * 0.5 * dt
        if abs(delta) <= stepDist {
            state.mites[idx].x = bellX
        } else {
            state.mites[idx].x += (delta > 0.0 ? stepDist : -stepDist)
            advanceWalkPhase(at: idx, state: &state, dt: dt)
        }
    }

    private func advanceWalkPhase(at idx: Int, state: inout GameState, dt: Double) {
        let next = state.mites[idx].walkPhase + dt * 4.0
        state.mites[idx].walkPhase = next.truncatingRemainder(dividingBy: 1.0)
    }
}
