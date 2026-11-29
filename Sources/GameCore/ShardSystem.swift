import Content
import Foundation

/// Transient airborne shard particle rendered by `Scene` (not persisted in `GameState`).
public struct ShardParticle: Sendable, Equatable {
    public var id: UInt32
    public var position: Vec2
    public var velocity: Vec2
    public var pitch: Pitch
    public var value: Double

    public init(id: UInt32, position: Vec2, velocity: Vec2, pitch: Pitch, value: Double) {
        self.id = id
        self.position = position
        self.velocity = velocity
        self.pitch = pitch
        self.value = value
    }
}

/// Manages airborne shard physics, 400-particle bundling, floor heightmap spill/repose, chutes, and dampening.
public struct ShardSystem: Sendable {
    private static let epsilon: Double = 1e-9
    private static let dustThreshold: Double = 1e-12
    private static let floorTangentialFriction: Double = 0.5

    public private(set) var airborneShards: [ShardParticle] = []
    private var nextShardID: UInt32 = 1

    public init() {}

    /// Strict bin-center chute classification (`D-008`): bins `0...5` and `92...97` for `390 u / 4 u`.
    public static func isChuteBin(
        index: Int,
        heightmap: FloorHeightmap,
        world: WorldConstants
    ) -> Bool {
        let center = heightmap.binCenter(forIndex: index)
        return center < world.leftChuteX || center > world.rightChuteX
    }

    /// Bell pile dampening `1 / (1 + P / K)` over bins with center in `[bellX - radius, bellX + radius]`.
    public static func pileDampeningFactor(
        heightmap: FloorHeightmap,
        stats: StatSheet,
        constants: ConstantsDef
    ) -> Double {
        let bellX = constants.world.bellX
        let radius = constants.shards.pileDampeningRadius
        let pileValue = heightmap.totalValue(inRange: bellX - radius, to: bellX + radius)
        let constantK = max(epsilon, stats.value(for: .pileDampeningK))
        return 1.0 / (1.0 + max(0.0, pileValue) / constantK)
    }

    /// Deterministically spawns outward-spraying shard particles, bundling at the 400-particle cap with zero loss.
    public mutating func spawnShards(
        origin: Vec2,
        pitch: Pitch,
        yieldAmount: Double,
        constants: ConstantsDef,
        rng: inout SplitMix64
    ) {
        guard yieldAmount.isFinite, yieldAmount > 0.0 else { return }
        let maxParticles = max(1, constants.shards.maxAirborneParticles)
        let desiredCount = min(max(1, Int(ceil(yieldAmount))), maxParticles)
        let availableSlots = maxParticles - airborneShards.count

        if availableSlots <= 0 {
            bundleIntoExisting(
                origin: origin,
                pitch: pitch,
                yieldAmount: yieldAmount,
                constants: constants,
                rng: &rng
            )
            return
        }

        let spawnCount = min(desiredCount, availableSlots)
        let batch = ShardSpawnBatch(count: spawnCount, origin: origin, pitch: pitch, totalValue: yieldAmount)
        appendParticles(batch, constants: constants, rng: &rng)
    }

    /// Advances airborne shards, updates floor heightmap spill & repose, and banks chute shards.
    public mutating func step(
        state: inout GameState,
        constants: ConstantsDef,
        dt: Double,
        events: inout [GameEvent]
    ) {
        var banked: [Pitch: Double] = [:]
        integrateAirborne(state: &state, constants: constants, dt: dt, banked: &banked)
        applyMaxHeightSpill(heightmap: &state.floorHeightmap, constants: constants, banked: &banked)
        applyReposePass(heightmap: &state.floorHeightmap, constants: constants, tick: state.tick)
        drainChutes(heightmap: &state.floorHeightmap, world: constants.world, banked: &banked)
        emitBanked(banked, state: &state, events: &events)
    }

    private struct ShardSpawnBatch {
        let count: Int
        let origin: Vec2
        let pitch: Pitch
        let totalValue: Double
    }

    private mutating func appendParticles(
        _ batch: ShardSpawnBatch,
        constants: ConstantsDef,
        rng: inout SplitMix64
    ) {
        let clampedOrigin = Vec2(
            x: min(max(0.0, batch.origin.x), constants.world.width),
            y: max(0.0, batch.origin.y)
        )
        let outwardX: Double = batch.origin.x < constants.world.bellX ? 1.0 : -1.0
        let perParticle = batch.totalValue / Double(batch.count)
        var allocated = 0.0

        for idx in 0..<batch.count {
            let value = (idx == batch.count - 1) ? (batch.totalValue - allocated) : perParticle
            allocated += value
            let vx = outwardX * (80.0 + rng.nextUnitDouble() * 100.0)
            let vy = 40.0 + rng.nextUnitDouble() * 110.0
            let particle = ShardParticle(
                id: nextShardID,
                position: clampedOrigin,
                velocity: Vec2(x: vx, y: vy),
                pitch: batch.pitch,
                value: value
            )
            nextShardID &+= 1
            airborneShards.append(particle)
        }
    }

    private mutating func bundleIntoExisting(
        origin: Vec2,
        pitch: Pitch,
        yieldAmount: Double,
        constants: ConstantsDef,
        rng: inout SplitMix64
    ) {
        var bestIndex: Int?
        var bestDistSq = Double.greatestFiniteMagnitude
        var bestID = UInt32.max

        for idx in airborneShards.indices where airborneShards[idx].pitch == pitch {
            let shard = airborneShards[idx]
            let dx = shard.position.x - origin.x
            let dy = shard.position.y - origin.y
            let distSq = dx * dx + dy * dy
            if distSq < bestDistSq || (distSq == bestDistSq && shard.id < bestID) {
                bestDistSq = distSq
                bestID = shard.id
                bestIndex = idx
            }
        }

        if let index = bestIndex {
            airborneShards[index].value += yieldAmount
            return
        }

        if mergeDominantPitchPair() {
            let batch = ShardSpawnBatch(count: 1, origin: origin, pitch: pitch, totalValue: yieldAmount)
            appendParticles(batch, constants: constants, rng: &rng)
        }
    }

    private mutating func mergeDominantPitchPair() -> Bool {
        var bestPitch: Pitch?
        var bestCount = 1

        for candidate in Pitch.allCases {
            var count = 0
            for shard in airborneShards where shard.pitch == candidate {
                count += 1
            }
            if count > bestCount {
                bestCount = count
                bestPitch = candidate
            }
        }

        guard let pitchToMerge = bestPitch else { return false }
        var firstIndex: Int?
        var secondIndex: Int?
        for idx in airborneShards.indices where airborneShards[idx].pitch == pitchToMerge {
            if firstIndex == nil {
                firstIndex = idx
            } else {
                secondIndex = idx
                break
            }
        }

        guard let first = firstIndex, let second = secondIndex else { return false }
        airborneShards[first].value += airborneShards[second].value
        airborneShards.remove(at: second)
        return true
    }

    private mutating func integrateAirborne(
        state: inout GameState,
        constants: ConstantsDef,
        dt: Double,
        banked: inout [Pitch: Double]
    ) {
        let shardConsts = constants.shards
        let world = constants.world
        let drag = max(0.0, 1.0 - shardConsts.linearDrag * dt)

        var remaining: [ShardParticle] = []
        remaining.reserveCapacity(airborneShards.count)

        for var shard in airborneShards {
            shard.velocity.y -= shardConsts.gravity * dt
            shard.velocity.x *= drag
            shard.velocity.y *= drag
            shard.position.x += shard.velocity.x * dt
            shard.position.y += shard.velocity.y * dt

            if shard.position.x < 0.0 {
                shard.position.x = 0.0
                shard.velocity.x = abs(shard.velocity.x) * shardConsts.restitution
            } else if shard.position.x > world.width {
                shard.position.x = world.width
                shard.velocity.x = -abs(shard.velocity.x) * shardConsts.restitution
            }

            if shard.position.y <= 0.0 {
                shard.position.y = 0.0
                if shard.velocity.y < 0.0 {
                    shard.velocity.y = -shard.velocity.y * shardConsts.restitution
                    shard.velocity.x *= Self.floorTangentialFriction
                }
                let speed = (shard.velocity.x * shard.velocity.x + shard.velocity.y * shard.velocity.y).squareRoot()
                if speed < shardConsts.settleSpeedThreshold {
                    settleShard(shard, state: &state, world: world, banked: &banked)
                    continue
                }
            }
            remaining.append(shard)
        }
        airborneShards = remaining
    }

    private func settleShard(
        _ shard: ShardParticle,
        state: inout GameState,
        world: WorldConstants,
        banked: inout [Pitch: Double]
    ) {
        if shard.position.x < world.leftChuteX || shard.position.x > world.rightChuteX {
            banked[shard.pitch, default: 0.0] += shard.value
        } else {
            let idx = state.floorHeightmap.binIndex(forX: shard.position.x)
            state.floorHeightmap.bins[idx].add(pitch: shard.pitch, amount: shard.value)
        }
    }

    private func applyMaxHeightSpill(
        heightmap: inout FloorHeightmap,
        constants: ConstantsDef,
        banked: inout [Pitch: Double]
    ) {
        let count = heightmap.bins.count
        guard count > 1 else { return }
        let heightPerValue = constants.shards.heightPerShardValue
        guard heightPerValue > 0.0 else { return }
        let maxBinValue = constants.shards.maxBinHeight / heightPerValue

        for _ in 0..<count {
            var spilled = false
            for idx in 0..<count {
                let excess = heightmap.bins[idx].totalValue - maxBinValue
                guard excess > Self.epsilon else { continue }
                spilled = true
                if idx == 0 {
                    transferBinValue(from: 0, to: 1, amount: excess, heightmap: &heightmap)
                } else if idx == count - 1 {
                    transferBinValue(from: idx, to: idx - 1, amount: excess, heightmap: &heightmap)
                } else {
                    let half = excess * 0.5
                    transferBinValue(from: idx, to: idx - 1, amount: half, heightmap: &heightmap)
                    transferBinValue(from: idx, to: idx + 1, amount: half, heightmap: &heightmap)
                }
            }
            drainChutes(heightmap: &heightmap, world: constants.world, banked: &banked)
            if !spilled { break }
        }
    }

    private func applyReposePass(
        heightmap: inout FloorHeightmap,
        constants: ConstantsDef,
        tick: UInt64
    ) {
        let count = heightmap.bins.count
        guard count > 1 else { return }
        let heightPerValue = constants.shards.heightPerShardValue
        guard heightPerValue > 0.0 else { return }
        let reposeMaxDelta = constants.shards.reposeMaxDelta

        let pairCount = count - 1
        let forward = tick.isMultiple(of: 2)
        for step in 0..<pairCount {
            let idx = forward ? step : (pairCount - 1 - step)
            let leftHeight = heightmap.height(atBin: idx, heightPerShardValue: heightPerValue)
            let rightHeight = heightmap.height(atBin: idx + 1, heightPerShardValue: heightPerValue)
            let diff = leftHeight - rightHeight
            guard abs(diff) > reposeMaxDelta else { continue }
            let moveValue = ((abs(diff) - reposeMaxDelta) * 0.5) / heightPerValue
            if diff > 0.0 {
                transferBinValue(from: idx, to: idx + 1, amount: moveValue, heightmap: &heightmap)
            } else {
                transferBinValue(from: idx + 1, to: idx, amount: moveValue, heightmap: &heightmap)
            }
        }
    }

    private func transferBinValue(
        from src: Int,
        to dst: Int,
        amount: Double,
        heightmap: inout FloorHeightmap
    ) {
        let srcTotal = heightmap.bins[src].totalValue
        guard srcTotal > Self.dustThreshold, amount > Self.dustThreshold else { return }
        let clampedAmount = min(amount, srcTotal)
        let ratio = clampedAmount / srcTotal

        let activePitches = Pitch.allCases.filter { (heightmap.bins[src].values[$0] ?? 0.0) > Self.dustThreshold }
        guard let lastPitch = activePitches.last else { return }

        var movedSum = 0.0
        for pitch in activePitches {
            let available = heightmap.bins[src].values[pitch] ?? 0.0
            let rawDelta = (pitch == lastPitch)
                ? min(available, max(0.0, clampedAmount - movedSum))
                : available * ratio
            let remaining = available - rawDelta
            if remaining <= Self.dustThreshold {
                heightmap.bins[src].values.removeValue(forKey: pitch)
                heightmap.bins[dst].add(pitch: pitch, amount: available)
                movedSum += available
            } else {
                heightmap.bins[src].values[pitch] = remaining
                heightmap.bins[dst].add(pitch: pitch, amount: rawDelta)
                movedSum += rawDelta
            }
        }
    }

    private func drainChutes(
        heightmap: inout FloorHeightmap,
        world: WorldConstants,
        banked: inout [Pitch: Double]
    ) {
        for idx in heightmap.bins.indices {
            guard Self.isChuteBin(index: idx, heightmap: heightmap, world: world) else { continue }
            guard heightmap.bins[idx].totalValue > 0.0 else { continue }
            for pitch in Pitch.allCases {
                if let amount = heightmap.bins[idx].values[pitch], amount > Self.dustThreshold {
                    banked[pitch, default: 0.0] += amount
                }
            }
            heightmap.bins[idx] = FloorBin()
        }
    }

    private func emitBanked(
        _ banked: [Pitch: Double],
        state: inout GameState,
        events: inout [GameEvent]
    ) {
        for pitch in Pitch.allCases {
            if let amount = banked[pitch], amount > 0.0 {
                state.addCurrency(pitch.currency, amount: amount)
                events.append(.shardsBanked(pitch: pitch, amount: amount))
            }
        }
    }
}
