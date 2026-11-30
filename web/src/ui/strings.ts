/**
 * Centralized UI & accessibility string catalog for Tollworks (M6 Ship).
 * Equivalent to the iOS String Catalog specified in Spec Section 13.
 */

export const STRINGS = {
  app: {
    title: 'Tollworks',
    tagline: 'Every sound is a hammer.',
    initialCaption: 'Best with sound · Tap the bell',
    lidOpenBadge: 'The Lid is open · Visit The Font to Recast',
    holdToRingHint: 'Hold lower zone to ring on beat'
  },
  ending: {
    title: 'Light. And a sound no one has made.',
    subtitle: 'The Lid has given way to daylight.',
    loomLine: 'Your Peal Loom rings out across the open sky.',
    fontLine: 'Below the Great Bell, The Font awaits.',
    continueBtn: 'Return to Cavern',
    runStats: (mins: number, secs: number, recastCount: number): string => {
      const recastText = recastCount > 0 ? ` · Recast #${recastCount}` : '';
      return `Run time: ${mins}m ${String(secs).padStart(2, '0')}s${recastText}`;
    }
  },
  offline: {
    title: 'The cavern kept ringing',
    collectBtn: 'Collect',
    summary: (timeStr: string, effPct: number): string =>
      `Away for ${timeStr} (${effPct}% idle efficiency, capped at 12h).`
  },
  settings: {
    title: 'Settings & Save',
    sectionAccessibility: 'Accessibility',
    sectionAudio: 'Audio & Haptics',
    sectionPerformance: 'Display & Performance',
    sectionSave: 'Save & Diagnostics',
    scientificNotation: 'Scientific notation',
    reduceMotion: 'Reduce motion',
    holdToRing: 'Hold to ring (lower 25% of screen)',
    highContrastRings: 'High-contrast wave rings',
    showDamageNumbers: 'Show damage numbers',
    leftHanded: 'Left-handed layout',
    largeText: 'Large panel text',
    batterySaver: 'Battery saver (30 fps render)',
    strikerTick: 'Striker beat tick sound',
    haptics: 'Haptic vibration',
    saveHint:
      'Progress auto-saves locally on your device with 3 rotating backups. Copy or paste a backup code below.',
    copySaveBtn: 'Copy Save Code',
    importSaveBtn: 'Import Code',
    copyDiagBtn: 'Copy Diagnostics',
    resetBtn: 'Reset Progress',
    resetConfirmBtn: 'Tap again to confirm reset',
    statusExportCopied: 'Save code copied to clipboard.',
    statusExportManual: 'Save code generated above — copy it manually.',
    statusImportOk: 'Save imported! Progress restored.',
    statusImportInvalid: 'Invalid save code. Please check and try again.',
    statusDiagCopied: 'Diagnostics summary copied to clipboard.',
    statusDiagManual: 'Diagnostics generated above — copy it manually.'
  },
  aria: {
    cavernSummary: (
      humPct: number,
      standingCrystals: number,
      sealSummary: string,
      inCrescendo: boolean
    ): string => {
      const cresc = inCrescendo ? ' Crescendo active.' : '';
      return `Hum ${humPct} percent,${cresc} ${standingCrystals} crystals standing, ${sealSummary}.`;
    },
    lidOpenSummary: 'The Lid is open to daylight',
    lidBandSummary: (remainingBands: number): string =>
      `The Lid has ${remainingBands} pitch ${remainingBands === 1 ? 'band' : 'bands'} remaining`,
    sealStageSummary: (chamber: number, stage: number): string =>
      `Seal ${chamber} at stage ${stage} of 5`,
    buyUpgradeLabel: (name: string, costText: string): string => `Buy ${name} for ${costText}`,
    ratePerSec: (rateText: string): string => `${rateText}/s`
  }
} as const;
