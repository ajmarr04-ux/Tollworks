import Content
import Foundation

/// Deduplication key for wave-crystal crossings (direct wave uses `imageIndex == 0`).
struct WaveHitKey: Hashable, Sendable {
    let waveID: UInt32
    let imageIndex: UInt8
    let crystalID: Int
}

/// Single wave hit accumulated inside a crystal's interference window.
struct BufferedHit: Sendable, Equatable {
    let waveID: UInt32
    let imageIndex: UInt8
    let weightedAmplitude: Double
}

/// Active per-crystal interference accumulation window (`W` seconds).
struct CrystalHitWindow: Sendable, Equatable {
    var remainingTime: Double
    var hits: [BufferedHit]
}

/// Parameters for spawning an analytic wave.
struct WaveSpawnParams: Sendable {
    let origin: Vec2
    let rawA0: Double
    let pitch: Pitch
    let sourceKind: SourceKind
}

/// Transient analytic wave propagation, resonance, and interference hit-buffer subsystem.
public struct WaveSystem: Sendable {
    private static let epsilon: Double = 1e-9

    public private(set) var activeWaves: [Wave] = []
    private var hitDedup: Set<WaveHitKey> = []
    private var hitBuffers: [Int: CrystalHitWindow] = [:]

    public init() {}

    /// Computes pitch resonance `R(Delta)` with `StatSheet` overrides for `Delta == 1` and `Delta == 2`.
    public static func resonance(
        wavePitch: Pitch,
        crystalPitch: Pitch,
        stats: StatSheet,
        content: ContentDB
    ) -> Double {
        let delta = abs(wavePitch.index - crystalPitch.index)
        if delta == 1 {
            return stats.value(for: .resonanceDelta1)
        }
        if delta == 2 {
            return stats.value(for: .resonanceDelta2)
        }
        let table = content.crystals.resonanceTable
        guard delta < table.count else {
            return table.last ?? 0.02
        }
        return table[delta]
    }

    /// Spawns a clamped wave, enforces the 96-wave simulation cap, and emits `.waveSpawned`.
    mutating func spawnWave(
        params: WaveSpawnParams,
        state: inout GameState,
        stats: StatSheet,
        content: ContentDB,
        events: inout [GameEvent]
    ) {
        let waveConsts = content.constants.waves
        let maxA0 = stats.value(for: .greatBellA0) * waveConsts.maxAmplitudeMultiplierOfBell
        let clampedA0 = min(max(0.0, params.rawA0), maxA0)
        guard clampedA0.isFinite else { return }

        let speed = waveConsts.baseSpeed
            * (1.0 + waveConsts.pitchSpeedBonusPerIndex * Double(params.pitch.index))

        let reflectionOrder: UInt8
        if stats.isUnlocked(.featureEchoOrder2) {
            reflectionOrder = 2
        } else if stats.isUnlocked(.featureEchoOrder1) {
            reflectionOrder = 1
        } else {
            reflectionOrder = 0
        }

        let wave = Wave(
            id: state.nextWaveID,
            origin: params.origin,
            birthTick: state.tick,
            a0: clampedA0,
            decay: stats.value(for: .waveDecay),
            speed: speed,
            pitch: params.pitch,
            generation: 0,
            hops: 0,
            sourceKind: params.sourceKind,
            reflectionOrder: reflectionOrder
        )
        state.nextWaveID &+= 1
        activeWaves.append(wave)
        enforceWaveCap(maxActive: waveConsts.maxActiveSimWaves, atTick: state.tick)
        events.append(.waveSpawned(wave))
    }

    /// Detects wave-crystal crossings for `[currentTick, currentTick + 1]` and flushes closed hit windows.
    mutating func step(
        state: GameState,
        stats: StatSheet,
        content: ContentDB,
        events: inout [GameEvent]
    ) -> [StrainHit] {
        detectCrossings(state: state, stats: stats, content: content)
        return flushHitBuffers(stats: stats, events: &events)
    }

    /// Expires waves below `expireMinAmplitude` or beyond `expireMaxRadius` and prunes dedup entries.
    mutating func expireWaves(atTick tick: UInt64, content: ContentDB) {
        let dt = Simulation.fixedDeltaTime
        let minAmp = content.constants.waves.expireMinAmplitude
        let maxRadius = content.constants.waves.expireMaxRadius

        var remaining: [Wave] = []
        remaining.reserveCapacity(activeWaves.count)
        var expiredIDs: Set<UInt32> = []

        for wave in activeWaves {
            let age = Double(tick &- wave.birthTick) * dt
            if wave.amplitude(atAge: age) < minAmp || wave.radius(atAge: age) > maxRadius {
                expiredIDs.insert(wave.id)
            } else {
                remaining.append(wave)
            }
        }

        activeWaves = remaining
        if !expiredIDs.isEmpty {
            hitDedup = hitDedup.filter { !expiredIDs.contains($0.waveID) }
        }
    }

    /// Returns up to `limit` strongest active waves sorted deterministically for rendering.
    public func topWavesForRendering(limit: Int, atTick tick: UInt64) -> [Wave] {
        guard limit > 0, !activeWaves.isEmpty else { return [] }
        let dt = Simulation.fixedDeltaTime
        let sorted = activeWaves.sorted { lhs, rhs in
            let ampL = lhs.amplitude(atAge: Double(tick &- lhs.birthTick) * dt)
            let ampR = rhs.amplitude(atAge: Double(tick &- rhs.birthTick) * dt)
            if ampL != ampR { return ampL > ampR }
            if lhs.birthTick != rhs.birthTick { return lhs.birthTick > rhs.birthTick }
            return lhs.id > rhs.id
        }
        return Array(sorted.prefix(limit))
    }

    private mutating func enforceWaveCap(maxActive: Int, atTick tick: UInt64) {
        let dt = Simulation.fixedDeltaTime
        while activeWaves.count > maxActive {
            guard let cullIndex = activeWaves.indices.min(by: { lhsIdx, rhsIdx in
                let lhs = activeWaves[lhsIdx]
                let rhs = activeWaves[rhsIdx]
                let ampL = lhs.amplitude(atAge: Double(tick &- lhs.birthTick) * dt)
                let ampR = rhs.amplitude(atAge: Double(tick &- rhs.birthTick) * dt)
                if ampL != ampR { return ampL < ampR }
                if lhs.birthTick != rhs.birthTick { return lhs.birthTick < rhs.birthTick }
                return lhs.id < rhs.id
            }) else { break }

            let removed = activeWaves.remove(at: cullIndex)
            hitDedup = hitDedup.filter { $0.waveID != removed.id }
        }
    }

    private mutating func detectCrossings(
        state: GameState,
        stats: StatSheet,
        content: ContentDB
    ) {
        let dt = Simulation.fixedDeltaTime
        let currentTick = state.tick
        let nextTick = currentTick &+ 1
        let windowDuration = stats.value(for: .interferenceWindow)

        for wave in activeWaves {
            let agePrev = Double(currentTick &- wave.birthTick) * dt
            let ageNow = Double(nextTick &- wave.birthTick) * dt
            let rPrev = wave.radius(atAge: agePrev)
            let rNow = wave.radius(atAge: ageNow)
            let ampNow = wave.amplitude(atAge: ageNow)

            for crystal in state.crystals where crystal.isAlive {
                let dist = wave.origin.distance(to: crystal.position)
                guard rPrev < dist && dist <= rNow else { continue }
                let key = WaveHitKey(waveID: wave.id, imageIndex: 0, crystalID: crystal.socketID)
                guard hitDedup.insert(key).inserted else { continue }

                let res = Self.resonance(
                    wavePitch: wave.pitch,
                    crystalPitch: crystal.pitch,
                    stats: stats,
                    content: content
                )
                let hit = BufferedHit(waveID: wave.id, imageIndex: 0, weightedAmplitude: ampNow * res)
                if var existing = hitBuffers[crystal.socketID] {
                    existing.hits.append(hit)
                    hitBuffers[crystal.socketID] = existing
                } else {
                    hitBuffers[crystal.socketID] = CrystalHitWindow(
                        remainingTime: windowDuration,
                        hits: [hit]
                    )
                }
            }
        }
    }

    private mutating func flushHitBuffers(
        stats: StatSheet,
        events: inout [GameEvent]
    ) -> [StrainHit] {
        let dt = Simulation.fixedDeltaTime
        let gamma = stats.value(for: .interferenceGamma)
        let sortedIDs = hitBuffers.keys.sorted()
        var flushed: [StrainHit] = []

        for crystalID in sortedIDs {
            guard var window = hitBuffers[crystalID] else { continue }
            window.remainingTime -= dt
            if window.remainingTime <= Self.epsilon {
                hitBuffers.removeValue(forKey: crystalID)
                let k = window.hits.count
                guard k > 0 else { continue }
                let sumAR = window.hits.reduce(0.0) { $0 + $1.weightedAmplitude }
                let kFactor = k == 1 ? 1.0 : pow(Double(k), gamma - 1.0)
                let strain = sumAR * kFactor
                events.append(.crystalHit(crystalID: crystalID, k: k, strain: strain))
                flushed.append(StrainHit(crystalID: crystalID, strain: strain, k: k))
            } else {
                hitBuffers[crystalID] = window
            }
        }
        return flushed
    }
}
