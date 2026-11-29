const MASK_64 = (1n << 64n) - 1n;
const INCREMENT = 0x9e3779b97f4a7c15n;
const MUL_1 = 0xbf58476d1ce4e5b9n;
const MUL_2 = 0x94d049bb133111ebn;
const INV_2_53 = 1 / 9007199254740992; // 2^-53

/**
 * Deterministic 64-bit SplitMix64 PRNG matching GameCore's SplitMix64.
 */
export class SplitMix64 {
  private state: bigint;

  constructor(seed: bigint | number | string = 1n) {
    this.state = BigInt(seed) & MASK_64;
  }

  getStateHex(): string {
    return this.state.toString(16);
  }

  static fromStateHex(hex: string): SplitMix64 {
    return new SplitMix64(BigInt(`0x${hex}`));
  }

  next(): bigint {
    this.state = (this.state + INCREMENT) & MASK_64;
    let z = this.state;
    z = ((z ^ (z >> 30n)) * MUL_1) & MASK_64;
    z = ((z ^ (z >> 27n)) * MUL_2) & MASK_64;
    return (z ^ (z >> 31n)) & MASK_64;
  }

  /** Returns a uniform double in [0, 1). */
  nextUnitDouble(): number {
    const top53 = Number(this.next() >> 11n);
    return top53 * INV_2_53;
  }

  /** Returns a uniform double in [min, max). */
  nextRange(min: number, max: number): number {
    return min + this.nextUnitDouble() * (max - min);
  }

  /** Returns a uniform integer in [0, bound). */
  nextInt(bound: number): number {
    if (bound <= 1) return 0;
    return Math.min(bound - 1, Math.floor(this.nextUnitDouble() * bound));
  }
}
