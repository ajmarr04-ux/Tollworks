import constantsJSON from '../../../content/constants.json';
import chambersJSON from '../../../content/chambers.json';
import crystalsJSON from '../../../content/crystals.json';
import upgradesJSON from '../../../content/upgrades.json';
import discoveriesJSON from '../../../content/discoveries.json';
import type {
  ChamberDef,
  ConstantsDef,
  ContentDB,
  CrystalCatalog,
  DiscoveryDef,
  UpgradeDef
} from './types';

export const DISCOVERY_CAPTIONS: Record<string, string> = {
  'discovery.first_strike.caption': 'The stone listens.',
  'discovery.mite_burrow.caption': 'Something small stirs in the burrow.',
  'discovery.striker_arm.caption': 'The bell wants a rhythm.',
  'discovery.polishing_rig.caption': 'The walls remember the sound.'
};

export function loadContentDB(): ContentDB {
  const constants = constantsJSON as unknown as ConstantsDef;
  const chambers = (chambersJSON as unknown as { chambers: ChamberDef[] }).chambers;
  const crystals = crystalsJSON as unknown as CrystalCatalog;
  const upgrades = (upgradesJSON as unknown as { upgrades: UpgradeDef[] }).upgrades;
  const discoveries = (discoveriesJSON as unknown as { discoveries: DiscoveryDef[] }).discoveries;

  const upgradesByID = new Map<string, UpgradeDef>();
  for (const u of upgrades) {
    upgradesByID.set(u.id, u);
  }

  const discoveriesByID = new Map<string, DiscoveryDef>();
  for (const d of discoveries) {
    discoveriesByID.set(d.id, d);
  }

  return {
    constants,
    chambers,
    crystals,
    upgrades,
    upgradesByID,
    discoveries,
    discoveriesByID
  };
}
