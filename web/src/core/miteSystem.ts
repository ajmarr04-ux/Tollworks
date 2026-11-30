import { shardYieldMultiplier } from './humSystem';
import { parseMossKey } from './mossSystem';
import type { LedgeGeometry } from './shardSystem';
import { binTotalValue, getUnlockedLedges } from './shardSystem';
import type { StatSheet } from './statSheet';
import type {
  ConstantsDef,
  ContentDB,
  FloorBin,
  GameEvent,
  GameState,
  MiteState,
  Pitch,
  Wave
} from './types';
import { PITCH_ORDER, waveAmplitude, waveRadius } from './types';

export function syncMiteCount(state: GameState, stats: StatSheet, constants: ConstantsDef): void {
  const target = Math.max(0, Math.floor(stats.value('mite.count')));
  while (state.mites.length < target) {
    const id = state.mites.length + 1;
    const offset = ((id % 5) - 2) * 8;
    state.mites.push({
      id,
      x: constants.world.bellX + offset,
      y: 0,
      role: 'carrier',
      state: 'seeking',
      carriedPitch: null,
      carriedAmount: 0,
      stunRemaining: 0,
      walkPhase: 0,
      targetLedgeID: null,
      targetMossKey: null,
      scrapeProgress: 0
    });
  }
  if (state.mites.length > target) {
    state.mites.length = target;
  }
  applyMiteRoles(state, stats);
}

export function setMiteRoles(
  state: GameState,
  stats: StatSheet,
  climberCount: number,
  scraperCount: number
): void {
  const total = state.mites.length;
  const maxClimbers = stats.isUnlocked('feature.climber_role') ? total : 0;
  const clampedClimbers = Math.min(Math.max(Math.floor(climberCount), 0), maxClimbers);
  const maxScrapers = stats.isUnlocked('feature.scraper_role') ? total - clampedClimbers : 0;
  const clampedScrapers = Math.min(Math.max(Math.floor(scraperCount), 0), maxScrapers);

  state.miteRoleTargets = {
    climber: clampedClimbers,
    scraper: clampedScrapers
  };
  applyMiteRoles(state, stats);
}

export function applyMiteRoles(state: GameState, stats: StatSheet): void {
  const climberAllowed = stats.isUnlocked('feature.climber_role');
  const scraperAllowed = stats.isUnlocked('feature.scraper_role');
  const targetClimbers = climberAllowed ? Math.min(state.miteRoleTargets.climber, state.mites.length) : 0;
  const targetScrapers = scraperAllowed
    ? Math.min(state.miteRoleTargets.scraper, Math.max(0, state.mites.length - targetClimbers))
    : 0;

  for (let i = 0; i < state.mites.length; i++) {
    const mite = state.mites[i];
    const desiredRole =
      i < targetClimbers
        ? 'climber'
        : i < targetClimbers + targetScrapers
          ? 'scraper'
          : 'carrier';
    if (mite.role !== desiredRole) {
      mite.role = desiredRole;
      if (desiredRole === 'carrier') {
        mite.targetLedgeID = null;
      }
      if (desiredRole !== 'scraper') {
        mite.targetMossKey = null;
        mite.scrapeProgress = 0;
        if (mite.state === 'scraping') {
          mite.state = mite.carriedAmount > 0 ? 'returning' : 'seeking';
        }
      }
    }
  }
}

export class MiteSystem {
  private stunnedWavePairs = new Map<number, Set<number>>();

  step(
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    activeWaves: readonly Wave[],
    dt: number,
    events: GameEvent[]
  ): void {
    if (state.mites.length === 0) return;

    const constants = content.constants;
    this.checkWaveStuns(state, stats, constants, activeWaves, dt, events);

    const speed = stats.value('mite.speed');
    const carryCap = Math.max(stats.value('mite.carry'), 1);
    const tossRange = stats.isUnlocked('feature.shard_toss') ? constants.mites.shardTossRange : 0;
    const leftBankX = constants.world.leftChuteX - 4 + tossRange;
    const rightBankX = constants.world.rightChuteX + 4 - tossRange;
    const ledges = getUnlockedLedges(state, content);

    for (const mite of state.mites) {
      if (mite.state === 'stunned') {
        mite.stunRemaining -= dt;
        if (mite.stunRemaining <= 1e-9) {
          mite.stunRemaining = 0;
          mite.state = mite.carriedAmount > 0 ? 'returning' : 'seeking';
        }
        continue;
      }

      if (mite.role === 'climber') {
        this.stepClimber(mite, state, constants, ledges, speed * dt, carryCap, leftBankX, rightBankX, events);
      } else if (mite.role === 'scraper') {
        this.stepScraper(
          mite,
          state,
          stats,
          content,
          speed * dt,
          dt,
          carryCap,
          leftBankX,
          rightBankX,
          events
        );
      } else {
        this.stepCarrier(mite, state, constants, speed * dt, carryCap, leftBankX, rightBankX, events);
      }
    }
  }

  private stepCarrier(
    mite: MiteState,
    state: GameState,
    constants: ConstantsDef,
    maxStep: number,
    carryCap: number,
    leftBankX: number,
    rightBankX: number,
    events: GameEvent[]
  ): void {
    // If a reassigned Climber is still up a wall, descend to floor first
    if (mite.y > 0) {
      const wallX = mite.x < constants.world.width * 0.5 ? 6 : constants.world.width - 6;
      if (this.moveX(mite, wallX, maxStep)) {
        this.moveY(mite, 0, maxStep);
      }
      return;
    }

    if (mite.state === 'returning') {
      const distLeft = Math.abs(mite.x - leftBankX);
      const distRight = Math.abs(mite.x - rightBankX);
      const targetX = distLeft <= distRight ? leftBankX : rightBankX;
      if (this.moveX(mite, targetX, maxStep)) {
        this.bankMiteLoad(mite, state, events);
      }
      return;
    }

    const targetBinIdx = this.findBestPileBin(mite.x, state, constants);
    if (targetBinIdx === -1) return;
    const targetX = (targetBinIdx + 0.5) * state.floorHeightmap.binWidth;
    if (this.moveX(mite, targetX, maxStep)) {
      const scooped = this.scoopFromFloorBin(state.floorHeightmap.bins[targetBinIdx], carryCap);
      if (scooped) {
        mite.carriedPitch = scooped.pitch;
        mite.carriedAmount = scooped.amount;
        mite.state = 'returning';
      }
    }
  }

  private stepClimber(
    mite: MiteState,
    state: GameState,
    constants: ConstantsDef,
    ledges: readonly LedgeGeometry[],
    maxStep: number,
    carryCap: number,
    leftBankX: number,
    rightBankX: number,
    events: GameEvent[]
  ): void {
    const worldW = constants.world.width;

    if (mite.state === 'returning') {
      if (mite.y > 0) {
        // Walk to nearest wall edge, then descend to floor
        const wallX = mite.x < worldW * 0.5 ? 6 : worldW - 6;
        if (this.moveX(mite, wallX, maxStep)) {
          this.moveY(mite, 0, maxStep);
        }
        return;
      }
      const distLeft = Math.abs(mite.x - leftBankX);
      const distRight = Math.abs(mite.x - rightBankX);
      const targetX = distLeft <= distRight ? leftBankX : rightBankX;
      if (this.moveX(mite, targetX, maxStep)) {
        this.bankMiteLoad(mite, state, events);
      }
      return;
    }

    // Seeking a ledge with stranded shards
    let targetLedge =
      mite.targetLedgeID !== null ? ledges.find((l) => l.id === mite.targetLedgeID) : undefined;
    if (!targetLedge || !this.ledgeHasShards(state, targetLedge.id)) {
      targetLedge = this.findBestLedge(mite, state, ledges);
      mite.targetLedgeID = targetLedge ? targetLedge.id : null;
    }

    if (!targetLedge) {
      // No ledge shards right now — help clear floor piles!
      this.stepCarrier(mite, state, constants, maxStep, carryCap, leftBankX, rightBankX, events);
      return;
    }

    const wallX = targetLedge.side === 'left' ? 6 : worldW - 6;
    const scoopX = targetLedge.side === 'left' ? targetLedge.width * 0.45 : worldW - targetLedge.width * 0.45;

    // 1. If not at the ledge's height, travel to the ledge's wall and climb vertically
    if (Math.abs(mite.y - targetLedge.y) > 0.5) {
      // If currently on the opposite wall up high, descend first
      if (mite.y > 0 && Math.abs(mite.x - wallX) > 12) {
        const curWallX = mite.x < worldW * 0.5 ? 6 : worldW - 6;
        if (this.moveX(mite, curWallX, maxStep)) {
          this.moveY(mite, 0, maxStep);
        }
        return;
      }
      if (this.moveX(mite, wallX, maxStep)) {
        this.moveY(mite, targetLedge.y, maxStep);
      }
      return;
    }

    // 2. Walk onto the ledge and scoop
    if (this.moveX(mite, scoopX, maxStep)) {
      const bin = state.ledgePiles[targetLedge.id];
      const scooped = bin ? this.scoopFromFloorBin(bin, carryCap) : null;
      if (scooped) {
        mite.carriedPitch = scooped.pitch;
        mite.carriedAmount = scooped.amount;
        mite.state = 'returning';
      } else {
        mite.targetLedgeID = null;
      }
    }
  }

  private stepScraper(
    mite: MiteState,
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    maxStep: number,
    dt: number,
    carryCap: number,
    leftBankX: number,
    rightBankX: number,
    events: GameEvent[]
  ): void {
    const constants = content.constants;
    const worldW = constants.world.width;
    const segH = constants.moss.segmentHeight;

    // If carrying a floor shard from fallback Carrier duty, finish banking it first
    if (mite.state === 'returning' && mite.carriedAmount > 0) {
      this.stepCarrier(mite, state, constants, maxStep, carryCap, leftBankX, rightBankX, events);
      return;
    }

    if (state.mossSegments.length === 0) {
      mite.targetMossKey = null;
      mite.scrapeProgress = 0;
      if (mite.state === 'scraping') mite.state = 'seeking';
      this.stepCarrier(mite, state, constants, maxStep, carryCap, leftBankX, rightBankX, events);
      return;
    }

    // Validate current moss target or acquire a new one
    if (!mite.targetMossKey || !state.mossSegments.includes(mite.targetMossKey)) {
      mite.targetMossKey = this.findBestMossSegment(mite, state, segH);
      mite.scrapeProgress = 0;
      if (mite.state === 'scraping') mite.state = 'seeking';
    }

    const targetKey = mite.targetMossKey;
    const parsed = targetKey ? parseMossKey(targetKey) : null;
    if (!targetKey || !parsed) {
      this.stepCarrier(mite, state, constants, maxStep, carryCap, leftBankX, rightBankX, events);
      return;
    }

    const wallX = parsed.side === 'left' ? 6 : worldW - 6;
    const targetY = (parsed.index + 0.5) * segH;

    // 1. Travel to the target wall and climb vertically to the mossy segment
    if (Math.abs(mite.x - wallX) > 1.0 || Math.abs(mite.y - targetY) > 1.0) {
      mite.state = 'seeking';
      if (mite.y > 0 && Math.abs(mite.x - wallX) > 12) {
        const curWallX = mite.x < worldW * 0.5 ? 6 : worldW - 6;
        if (this.moveX(mite, curWallX, maxStep)) {
          this.moveY(mite, 0, maxStep);
        }
        return;
      }
      if (this.moveX(mite, wallX, maxStep)) {
        this.moveY(mite, targetY, maxStep);
      }
      return;
    }

    // 2. Scrape the mossy segment
    mite.state = 'scraping';
    const scrapeTime = Math.max(stats.value('scraper.scrape_time'), constants.moss.minScrapeTime);
    mite.scrapeProgress += dt / scrapeTime;
    mite.walkPhase = (mite.walkPhase + 0.22) % 1;

    if (mite.scrapeProgress >= 1 - 1e-9) {
      const segIdx = state.mossSegments.indexOf(targetKey);
      if (segIdx !== -1) {
        state.mossSegments.splice(segIdx, 1);

        const lichenGain = constants.moss.lichenPerSegment;
        state.currencies.lichen = (state.currencies.lichen ?? 0) + lichenGain;
        state.lifetimeCurrencies.lichen = (state.lifetimeCurrencies.lichen ?? 0) + lichenGain;
        state.runLifetimeCurrencies.lichen = (state.runLifetimeCurrencies.lichen ?? 0) + lichenGain;

        let verdigrisBonus = 0;
        if (stats.isUnlocked('feature.verdant_scrapings')) {
          const ch4 = content.chambers.find((c) => c.index === 4);
          const baseYield = ch4?.plainShardYield ?? 6.0;
          verdigrisBonus =
            baseYield * constants.moss.verdantYieldRatio * shardYieldMultiplier(state, stats);
          if (verdigrisBonus > 0) {
            state.currencies.verdigris = (state.currencies.verdigris ?? 0) + verdigrisBonus;
            state.lifetimeCurrencies.verdigris =
              (state.lifetimeCurrencies.verdigris ?? 0) + verdigrisBonus;
            state.runLifetimeCurrencies.verdigris =
              (state.runLifetimeCurrencies.verdigris ?? 0) + verdigrisBonus;
            events.push({ type: 'shardsBanked', pitch: 'verdigris', amount: verdigrisBonus });
          }
        }

        events.push({
          type: 'mossScraped',
          segment: targetKey,
          lichen: lichenGain,
          verdigrisBonus
        });
      }

      mite.targetMossKey = null;
      mite.scrapeProgress = 0;
      mite.state = 'seeking';
    }
  }

  private findBestMossSegment(
    mite: MiteState,
    state: GameState,
    segH: number
  ): string | null {
    const claimed = new Set<string>();
    for (const other of state.mites) {
      if (other.id !== mite.id && other.role === 'scraper' && other.targetMossKey) {
        claimed.add(other.targetMossKey);
      }
    }

    let bestKey: string | null = null;
    let bestScore = Infinity;

    for (const key of state.mossSegments) {
      const parsed = parseMossKey(key);
      if (!parsed) continue;
      const segY = (parsed.index + 0.5) * segH;
      const isClaimedPenalty = claimed.has(key) ? 5000 : 0;
      const dist = Math.abs(segY - mite.y) + isClaimedPenalty;
      if (dist < bestScore) {
        bestScore = dist;
        bestKey = key;
      }
    }
    return bestKey;
  }

  private bankMiteLoad(mite: MiteState, state: GameState, events: GameEvent[]): void {
    if (mite.carriedPitch && mite.carriedPitch !== 'sky' && mite.carriedAmount > 0) {
      const p = mite.carriedPitch;
      const amt = mite.carriedAmount;
      state.currencies[p] = (state.currencies[p] ?? 0) + amt;
      state.lifetimeCurrencies[p] = (state.lifetimeCurrencies[p] ?? 0) + amt;
      state.runLifetimeCurrencies[p] = (state.runLifetimeCurrencies[p] ?? 0) + amt;
      events.push({ type: 'shardsBanked', pitch: p, amount: amt });
    }
    mite.carriedPitch = null;
    mite.carriedAmount = 0;
    mite.state = 'seeking';
    mite.targetLedgeID = null;
  }

  private ledgeHasShards(state: GameState, ledgeID: number): boolean {
    const bin = state.ledgePiles[ledgeID];
    return bin !== undefined && binTotalValue(bin) > 1e-6;
  }

  private findBestLedge(
    mite: MiteState,
    state: GameState,
    ledges: readonly LedgeGeometry[]
  ): LedgeGeometry | undefined {
    let best: LedgeGeometry | undefined;
    let bestVal = 0;
    let bestDist = Infinity;
    for (const ledge of ledges) {
      const bin = state.ledgePiles[ledge.id];
      if (!bin) continue;
      const val = binTotalValue(bin);
      if (val <= 1e-6) continue;
      const dist = Math.abs(ledge.y - mite.y);
      if (val > bestVal + 1e-6 || (Math.abs(val - bestVal) <= 1e-6 && dist < bestDist)) {
        best = ledge;
        bestVal = val;
        bestDist = dist;
      }
    }
    return best;
  }

  private checkWaveStuns(
    state: GameState,
    stats: StatSheet,
    constants: ConstantsDef,
    activeWaves: readonly Wave[],
    dt: number,
    events: GameEvent[]
  ): void {
    const threshold = stats.value('mite.stun_threshold');
    const stunDuration = constants.mites.stunDuration;
    let newlyStunned = 0;

    const aliveWaveIDs = new Set<number>();
    for (let wi = 0; wi < activeWaves.length; wi++) {
      const w = activeWaves[wi];
      aliveWaveIDs.add(w.id);
      const prevAge = Math.max(0, (state.tick - w.birthTick) * dt);
      const nextAge = Math.max(0, (state.tick + 1 - w.birthTick) * dt);
      const rPrev = waveRadius(w, prevAge);
      const rNow = waveRadius(w, nextAge);
      const ampNow = waveAmplitude(w, nextAge);
      if (ampNow <= threshold) continue;

      const rPrevSq = rPrev * rPrev;
      const rNowSq = rNow * rNow;
      const ox = w.origin.x;
      const oy = w.origin.y;
      let stunnedSet = this.stunnedWavePairs.get(w.id);

      for (let mi = 0; mi < state.mites.length; mi++) {
        const mite = state.mites[mi];
        const dy = mite.y - oy;
        if (dy > rNow || dy < -rNow) continue;
        const dx = mite.x - ox;
        if (dx > rNow || dx < -rNow) continue;
        const distSq = dx * dx + dy * dy;
        if (distSq <= rPrevSq || distSq > rNowSq) continue;

        if (stunnedSet) {
          if (stunnedSet.has(mite.id)) continue;
          stunnedSet.add(mite.id);
        } else {
          stunnedSet = new Set<number>([mite.id]);
          this.stunnedWavePairs.set(w.id, stunnedSet);
        }
        mite.state = 'stunned';
        mite.stunRemaining = stunDuration;
        newlyStunned += 1;
      }
    }

    if (newlyStunned > 0) {
      events.push({ type: 'mitesStunned', count: newlyStunned });
    }

    for (const waveID of this.stunnedWavePairs.keys()) {
      if (!aliveWaveIDs.has(waveID)) {
        this.stunnedWavePairs.delete(waveID);
      }
    }
  }

  private moveX(mite: MiteState, targetX: number, maxStep: number): boolean {
    const dx = targetX - mite.x;
    if (Math.abs(dx) <= maxStep) {
      mite.x = targetX;
      mite.walkPhase = (mite.walkPhase + 0.15) % 1;
      return true;
    }
    mite.x += Math.sign(dx) * maxStep;
    mite.walkPhase = (mite.walkPhase + 0.15) % 1;
    return false;
  }

  private moveY(mite: MiteState, targetY: number, maxStep: number): boolean {
    const dy = targetY - mite.y;
    if (Math.abs(dy) <= maxStep) {
      mite.y = targetY;
      mite.walkPhase = (mite.walkPhase + 0.15) % 1;
      return true;
    }
    mite.y += Math.sign(dy) * maxStep;
    mite.walkPhase = (mite.walkPhase + 0.15) % 1;
    return false;
  }

  private findBestPileBin(miteX: number, state: GameState, constants: ConstantsDef): number {
    const bins = state.floorHeightmap.bins;
    const binW = state.floorHeightmap.binWidth;
    let bestIdx = -1;
    let bestVal = 0;
    let bestDist = Infinity;

    for (let i = 0; i < bins.length; i++) {
      const cx = (i + 0.5) * binW;
      if (cx < constants.world.leftChuteX || cx > constants.world.rightChuteX) continue;
      const val = binTotalValue(bins[i]);
      if (val <= 1e-6) continue;
      const dist = Math.abs(cx - miteX);
      if (val > bestVal + 1e-6 || (Math.abs(val - bestVal) <= 1e-6 && dist < bestDist)) {
        bestVal = val;
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private scoopFromFloorBin(
    bin: FloorBin | undefined,
    carryCap: number
  ): { pitch: Pitch; amount: number } | null {
    if (!bin) return null;
    let bestPitch: Pitch | null = null;
    let bestVal = 0;
    for (const p of PITCH_ORDER) {
      const v = bin.values[p] ?? 0;
      if (v > bestVal) {
        bestVal = v;
        bestPitch = p;
      }
    }
    if (!bestPitch || bestVal <= 1e-9) return null;
    const taken = Math.min(bestVal, carryCap);
    bin.values[bestPitch] = Math.max(0, bestVal - taken);
    return { pitch: bestPitch, amount: taken };
  }
}
