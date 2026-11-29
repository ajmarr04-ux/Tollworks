import Foundation

/// Deterministic SplitMix64 PRNG stored inside `GameState` (Spec Section 13, WP1).
public struct SplitMix64: RandomNumberGenerator, Codable, Sendable, Equatable {
    public private(set) var state: UInt64

    public init(seed: UInt64) {
        self.state = seed
    }

    public mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }

    /// Returns a uniform Double in `[0.0, 1.0)`.
    public mutating func nextUnitDouble() -> Double {
        let bits = next() >> 11
        return Double(bits) * (1.0 / Double(1 << 53))
    }
}
