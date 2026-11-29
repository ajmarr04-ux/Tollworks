import Content
import Foundation

/// Flushed interference strain hit delivered from `WaveSystem` to `CrystalSystem`.
struct StrainHit: Sendable, Equatable {
    let crystalID: Int
    let strain: Double
    let k: Int
}

/// Crystal fracture payload delivered from `CrystalSystem` to `ShardSystem`.
struct FractureOutput: Sendable, Equatable {
    let crystalID: Int
    let position: Vec2
    let pitch: Pitch
    let yieldAmount: Double
    let k: Int
}

/// Manages Chamber 1 crystal seeding, strain application, fracturing, and regrowth.
public enum CrystalSystem {
    private static let epsilon: Double = 1e-9

    /// Populates Chamber 1 sockets (`101...108`) in ascending `socketID` order.
    public static func seedChamber1(into state: inout GameState, content: ContentDB) {
        guard let chamber = content.chambers.first(where: { $0.index == 1 }) else { return }
        let sortedSockets = chamber.sockets.sorted { $0.id < $1.id }
        state.crystals = sortedSockets.map { socket in
            CrystalState(
                socketID: socket.id,
                chamberIndex: chamber.index,
                position: Vec2(x: socket.x, y: socket.y),
                pitch: socket.pitch,
                kind: socket.kind,
                hp: chamber.plainCrystalHP,
                maxHP: chamber.plainCrystalHP,
                yieldAmount: chamber.plainShardYield,
                regrowTimer: 0.0,
                isAlive: true
            )
        }
    }

    /// Applies flushed interference strain to a live crystal, returning a fracture payload if shattered.
    static func applyStrain(
        _ hit: StrainHit,
        state: inout GameState,
        content: ContentDB,
        events: inout [GameEvent]
    ) -> FractureOutput? {
        guard let idx = state.crystals.firstIndex(where: { $0.socketID == hit.crystalID && $0.isAlive }) else {
            return nil
        }

        let crystal = state.crystals[idx]
        let archetype = content.crystals.archetypes.first(where: { $0.kind == crystal.kind })
        let minK = archetype?.minRequiredK ?? 1
        guard hit.k >= minK else { return nil }

        let multiplier = archetype?.strainMultiplier ?? 1.0
        let effectiveStrain = hit.strain * multiplier
        guard effectiveStrain.isFinite, effectiveStrain > 0.0 else { return nil }

        state.crystals[idx].hp = max(0.0, state.crystals[idx].hp - effectiveStrain)
        if state.crystals[idx].hp <= epsilon {
            state.crystals[idx].hp = 0.0
            state.crystals[idx].isAlive = false
            state.crystals[idx].regrowTimer = content.constants.crystals.socketRegrowTime
            events.append(
                .crystalFractured(
                    crystalID: crystal.socketID,
                    pitch: crystal.pitch,
                    yield: crystal.yieldAmount,
                    k: hit.k
                )
            )
            return FractureOutput(
                crystalID: crystal.socketID,
                position: crystal.position,
                pitch: crystal.pitch,
                yieldAmount: crystal.yieldAmount,
                k: hit.k
            )
        }
        return nil
    }

    /// Advances regrowth timers on fractured crystals and respawns them at full HP when complete.
    static func stepRegrow(state: inout GameState, dt: Double) {
        for idx in state.crystals.indices where !state.crystals[idx].isAlive {
            state.crystals[idx].regrowTimer -= dt
            if state.crystals[idx].regrowTimer <= epsilon {
                state.crystals[idx].regrowTimer = 0.0
                state.crystals[idx].hp = state.crystals[idx].maxHP
                state.crystals[idx].isAlive = true
            }
        }
    }
}
