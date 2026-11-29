import type { ContentDB, CrystalState, GameEvent, GameState, Pitch, Vec2 } from './types';
import type { StrainApplication } from './waveSystem';

export interface FractureResult {
  socketID: number;
  position: Vec2;
  pitch: Pitch;
  yieldAmount: number;
}

export function seedChamber1Crystals(content: ContentDB): CrystalState[] {
  const chamber1 = content.chambers.find((c) => c.index === 1);
  if (!chamber1) return [];
  return chamber1.sockets.map((socket) => ({
    socketID: socket.id,
    chamberIndex: chamber1.index,
    position: { x: socket.x, y: socket.y },
    pitch: socket.pitch,
    kind: socket.kind,
    hp: chamber1.plainCrystalHP,
    maxHP: chamber1.plainCrystalHP,
    yieldAmount: chamber1.plainShardYield,
    regrowTimer: 0,
    isAlive: true
  }));
}

export function applyCrystalStrain(
  hit: StrainApplication,
  state: GameState,
  content: ContentDB,
  events: GameEvent[]
): FractureResult | null {
  const crystal = state.crystals.find((c) => c.socketID === hit.crystalID);
  if (!crystal || !crystal.isAlive) return null;

  crystal.hp = Math.max(0, crystal.hp - hit.strain);
  events.push({ type: 'crystalHit', crystalID: crystal.socketID, k: hit.k, strain: hit.strain });

  if (crystal.hp <= 1e-9) {
    crystal.isAlive = false;
    crystal.hp = 0;
    crystal.regrowTimer = content.constants.crystals.socketRegrowTime;
    events.push({
      type: 'crystalFractured',
      crystalID: crystal.socketID,
      pitch: crystal.pitch,
      yieldAmount: crystal.yieldAmount,
      k: hit.k
    });
    return {
      socketID: crystal.socketID,
      position: { x: crystal.position.x, y: crystal.position.y },
      pitch: crystal.pitch,
      yieldAmount: crystal.yieldAmount
    };
  }
  return null;
}

export function stepCrystalRegrow(state: GameState, dt: number): void {
  for (const crystal of state.crystals) {
    if (crystal.isAlive) continue;
    crystal.regrowTimer -= dt;
    if (crystal.regrowTimer <= 1e-9) {
      crystal.isAlive = true;
      crystal.hp = crystal.maxHP;
      crystal.regrowTimer = 0;
    }
  }
}
