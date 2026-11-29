const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];

/**
 * Formats numbers per Spec Section 11:
 * - < 10,000: grouped integers (e.g. 9,412)
 * - 10^4 .. < 10^18: 3 sig figs with K, M, B, T, Qa, Qi
 * - >= 10^18 or forceScientific: scientific notation (e.g. 4.21e21)
 */
export function formatNumber(value: number, forceScientific = false): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs === 0) return '0';
  if (forceScientific || abs >= 1e18) {
    return `${sign}${formatScientific(abs)}`;
  }
  if (abs < 10_000) {
    return `${sign}${Math.floor(abs + 1e-9).toLocaleString('en-US')}`;
  }

  let tier = Math.floor(Math.log10(abs) / 3);
  tier = Math.min(tier, SUFFIXES.length - 1);
  let scaled = abs / Math.pow(1000, tier);
  if (scaled >= 999.5 && tier + 1 < SUFFIXES.length) {
    tier += 1;
    scaled = abs / Math.pow(1000, tier);
  }
  const decimals = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${sign}${scaled.toFixed(decimals)}${SUFFIXES[tier]}`;
}

function formatScientific(abs: number): string {
  const exp = Math.floor(Math.log10(abs));
  const mantissa = abs / Math.pow(10, exp);
  return `${mantissa.toFixed(2)}e${exp}`;
}
