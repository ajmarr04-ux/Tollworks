/**
 * Normalized visual progression state derived from `GameState.upgradeLevels`.
 * Mutated in place once per frame via `updateVisualUpgradeState` for zero-GC rendering.
 */
export interface VisualUpgradeState {
  // Great Bell & Floor
  clapperLevel: number; // bell.heavier_clapper (0..30)
  clapperRatio: number;
  bronzeLipLevel: number; // bell.bronze_lip (0..12)
  bronzeLipRatio: number;
  bellStandLevel: number; // bell.bell_stand (0..10)
  bellStandRatio: number;
  floorTremorLevel: number; // bell.floor_tremor (0..11)
  floorTremorRatio: number;
  sympatheticLevel: number; // bell.sympathetic_stone (0..9)
  sympatheticRatio: number;
  resoundingRimLevel: number; // bell.resounding_rim (0..6)
  resoundingRimRatio: number;
  broadMouthLevel: number; // tuning.broad_mouth (0..5)
  broadMouthRatio: number;
  twinStrike: boolean; // bell.twin_strike

  // Mites & Burrow
  miteHatchLevel: number; // mite.hatch (0..60)
  miteHatchRatio: number;
  quickFeetLevel: number; // mite.quick_feet (0..20)
  quickFeetRatio: number;
  deepPocketsLevel: number; // mite.deep_pockets (0..15)
  deepPocketsRatio: number;
  earmuffsLevel: number; // mite.earmuffs (0..6)
  earmuffsRatio: number;
  climbingClaws: boolean; // mite.climbing_claws
  hummingMitesLevel: number; // mite.humming_mites (0..5)
  hummingMitesRatio: number;
  lichenDietLevel: number; // mite.lichen_diet (0..10)
  lichenDietRatio: number;
  sharpToolsLevel: number; // scraper.sharp_tools (0..8)
  sharpToolsRatio: number;

  // Striker Arm
  strikerBuilt: boolean; // striker.build
  strikerTempoLevel: number; // striker.tempo (0..15)
  strikerTempoRatio: number;
  steadyHandLevel: number; // striker.steady_hand (0..4)
  steadyHandRatio: number;
  strikerTireless: boolean; // striker.tireless
  strikerOffBeat: boolean; // striker.off_beat

  // Polishing Rig & Walls
  polishWallsLevel: number; // polish.walls (0..9)
  polishWallsRatio: number;
  secondEcho: boolean; // polish.second_echo
  prismWallLevel: number; // polish.prism_wall (0..2)
  mossLacquerLevel: number; // polish.moss_lacquer (0..3)
  mossLacquerRatio: number;

  // Tuning Hall & Listening Post
  phaseLockLevel: number; // tuning.phase_lock (0..7)
  phaseLockRatio: number;
  deeperHumLevel: number; // listening.deeper_hum (0..6)
  deeperHumRatio: number;
  sustainLevel: number; // listening.sustain (0..5)
  sustainRatio: number;

  // Pylons
  gainCoilLevel: number; // pylon.gain_coil (0..8)
  gainCoilRatio: number;
  delayDial: boolean; // pylon.delay_dial
  relayDepthLevel: number; // pylon.relay_depth (0..4)
  transposer: boolean; // pylon.transposer

  // Scraper Den
  mossWardLevel: number; // scraper.moss_ward (0..5)
  mossWardRatio: number;

  // Forge & Secondary Bells
  bellowsLevel: number; // forge.bellows (0..10)
  bellowsRatio: number;
  forgeEmbersLevel: number; // timbre.forge_embers (0..5)
  forgeEmbersRatio: number;
  brightBronzeLevel: number; // forge.bright_bronze (0..15)
  brightBronzeRatio: number;
  pealLoom: boolean; // forge.peal_loom
  loomAccent: boolean; // forge.accent
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function createVisualUpgradeState(): VisualUpgradeState {
  return {
    clapperLevel: 0,
    clapperRatio: 0,
    bronzeLipLevel: 0,
    bronzeLipRatio: 0,
    bellStandLevel: 0,
    bellStandRatio: 0,
    floorTremorLevel: 0,
    floorTremorRatio: 0,
    sympatheticLevel: 0,
    sympatheticRatio: 0,
    resoundingRimLevel: 0,
    resoundingRimRatio: 0,
    broadMouthLevel: 0,
    broadMouthRatio: 0,
    twinStrike: false,

    miteHatchLevel: 0,
    miteHatchRatio: 0,
    quickFeetLevel: 0,
    quickFeetRatio: 0,
    deepPocketsLevel: 0,
    deepPocketsRatio: 0,
    earmuffsLevel: 0,
    earmuffsRatio: 0,
    climbingClaws: false,
    hummingMitesLevel: 0,
    hummingMitesRatio: 0,
    lichenDietLevel: 0,
    lichenDietRatio: 0,
    sharpToolsLevel: 0,
    sharpToolsRatio: 0,

    strikerBuilt: false,
    strikerTempoLevel: 0,
    strikerTempoRatio: 0,
    steadyHandLevel: 0,
    steadyHandRatio: 0,
    strikerTireless: false,
    strikerOffBeat: false,

    polishWallsLevel: 0,
    polishWallsRatio: 0,
    secondEcho: false,
    prismWallLevel: 0,
    mossLacquerLevel: 0,
    mossLacquerRatio: 0,

    phaseLockLevel: 0,
    phaseLockRatio: 0,
    deeperHumLevel: 0,
    deeperHumRatio: 0,
    sustainLevel: 0,
    sustainRatio: 0,

    gainCoilLevel: 0,
    gainCoilRatio: 0,
    delayDial: false,
    relayDepthLevel: 0,
    transposer: false,

    mossWardLevel: 0,
    mossWardRatio: 0,

    bellowsLevel: 0,
    bellowsRatio: 0,
    forgeEmbersLevel: 0,
    forgeEmbersRatio: 0,
    brightBronzeLevel: 0,
    brightBronzeRatio: 0,
    pealLoom: false,
    loomAccent: false
  };
}

export function updateVisualUpgradeState(
  levels: Readonly<Record<string, number>>,
  out: VisualUpgradeState
): VisualUpgradeState {
  const lvl = (id: string): number => levels[id] ?? 0;

  out.clapperLevel = lvl('bell.heavier_clapper');
  out.clapperRatio = clamp01(out.clapperLevel / 30);
  out.bronzeLipLevel = lvl('bell.bronze_lip');
  out.bronzeLipRatio = clamp01(out.bronzeLipLevel / 12);
  out.bellStandLevel = lvl('bell.bell_stand');
  out.bellStandRatio = clamp01(out.bellStandLevel / 10);
  out.floorTremorLevel = lvl('bell.floor_tremor');
  out.floorTremorRatio = clamp01(out.floorTremorLevel / 11);
  out.sympatheticLevel = lvl('bell.sympathetic_stone');
  out.sympatheticRatio = clamp01(out.sympatheticLevel / 9);
  out.resoundingRimLevel = lvl('bell.resounding_rim');
  out.resoundingRimRatio = clamp01(out.resoundingRimLevel / 6);
  out.broadMouthLevel = lvl('tuning.broad_mouth');
  out.broadMouthRatio = clamp01(out.broadMouthLevel / 5);
  out.twinStrike = lvl('bell.twin_strike') > 0;

  out.miteHatchLevel = lvl('mite.hatch');
  out.miteHatchRatio = clamp01(out.miteHatchLevel / 60);
  out.quickFeetLevel = lvl('mite.quick_feet');
  out.quickFeetRatio = clamp01(out.quickFeetLevel / 20);
  out.deepPocketsLevel = lvl('mite.deep_pockets');
  out.deepPocketsRatio = clamp01(out.deepPocketsLevel / 15);
  out.earmuffsLevel = lvl('mite.earmuffs');
  out.earmuffsRatio = clamp01(out.earmuffsLevel / 6);
  out.climbingClaws = lvl('mite.climbing_claws') > 0;
  out.hummingMitesLevel = lvl('mite.humming_mites');
  out.hummingMitesRatio = clamp01(out.hummingMitesLevel / 5);
  out.lichenDietLevel = lvl('mite.lichen_diet');
  out.lichenDietRatio = clamp01(out.lichenDietLevel / 10);
  out.sharpToolsLevel = lvl('scraper.sharp_tools');
  out.sharpToolsRatio = clamp01(out.sharpToolsLevel / 8);

  out.strikerBuilt = lvl('striker.build') > 0 || lvl('timbre.head_start_striker') > 0;
  out.strikerTempoLevel = lvl('striker.tempo');
  out.strikerTempoRatio = clamp01(out.strikerTempoLevel / 15);
  out.steadyHandLevel = lvl('striker.steady_hand');
  out.steadyHandRatio = clamp01(out.steadyHandLevel / 4);
  out.strikerTireless = lvl('striker.tireless') > 0;
  out.strikerOffBeat = lvl('striker.off_beat') > 0;

  out.polishWallsLevel = lvl('polish.walls');
  out.polishWallsRatio = clamp01(out.polishWallsLevel / 9);
  out.secondEcho = lvl('polish.second_echo') > 0;
  out.prismWallLevel = lvl('polish.prism_wall');
  out.mossLacquerLevel = lvl('polish.moss_lacquer');
  out.mossLacquerRatio = clamp01(out.mossLacquerLevel / 3);

  out.phaseLockLevel = lvl('tuning.phase_lock');
  out.phaseLockRatio = clamp01(out.phaseLockLevel / 7);
  out.deeperHumLevel = lvl('listening.deeper_hum');
  out.deeperHumRatio = clamp01(out.deeperHumLevel / 6);
  out.sustainLevel = lvl('listening.sustain');
  out.sustainRatio = clamp01(out.sustainLevel / 5);

  out.gainCoilLevel = lvl('pylon.gain_coil');
  out.gainCoilRatio = clamp01(out.gainCoilLevel / 8);
  out.delayDial = lvl('pylon.delay_dial') > 0;
  out.relayDepthLevel = lvl('pylon.relay_depth');
  out.transposer = lvl('pylon.transposer') > 0;

  out.mossWardLevel = lvl('scraper.moss_ward');
  out.mossWardRatio = clamp01(out.mossWardLevel / 5);

  out.bellowsLevel = lvl('forge.bellows');
  out.bellowsRatio = clamp01(out.bellowsLevel / 10);
  out.forgeEmbersLevel = lvl('timbre.forge_embers');
  out.forgeEmbersRatio = clamp01(out.forgeEmbersLevel / 5);
  out.brightBronzeLevel = lvl('forge.bright_bronze');
  out.brightBronzeRatio = clamp01(out.brightBronzeLevel / 15);
  out.pealLoom = lvl('forge.peal_loom') > 0;
  out.loomAccent = lvl('forge.accent') > 0;

  return out;
}
