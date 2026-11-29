import Content
import Foundation

/// Value-type, Codable simulation state snapshot (Spec Sections 10 & 11).
public struct GameState: Codable, Sendable, Equatable {
    public static let currentSchemaVersion: Int = 1

    public var schemaVersion: Int
    public var tick: UInt64
    public var rng: SplitMix64
    public var currencies: [Currency: Double]
    public var lifetimeCurrencies: [Currency: Double]
    public var upgradeLevels: [String: Int]
    public var unlockedDiscoveries: [String]
    public var greatBellPitch: Pitch
    public var humLevel: Double
    public var nextWaveID: UInt32
    public var unlockedChambers: Int

    public init(seed: UInt64 = 1) {
        self.schemaVersion = GameState.currentSchemaVersion
        self.tick = 0
        self.rng = SplitMix64(seed: seed)
        self.currencies = Dictionary(uniqueKeysWithValues: Currency.allCases.map { ($0, 0.0) })
        self.lifetimeCurrencies = Dictionary(uniqueKeysWithValues: Currency.allCases.map { ($0, 0.0) })
        self.upgradeLevels = [:]
        self.unlockedDiscoveries = []
        self.greatBellPitch = .quartz
        self.humLevel = 0.0
        self.nextWaveID = 1
        self.unlockedChambers = 1
    }

    public func balance(of currency: Currency) -> Double {
        currencies[currency] ?? 0.0
    }

    public mutating func addCurrency(_ currency: Currency, amount: Double) {
        assert(amount.isFinite && amount >= 0, "Invalid currency delta: \(amount)")
        guard amount.isFinite, amount > 0 else { return }
        currencies[currency, default: 0.0] += amount
        lifetimeCurrencies[currency, default: 0.0] += amount
    }

    public mutating func spendCurrency(_ currency: Currency, amount: Double) -> Bool {
        assert(amount.isFinite && amount >= 0, "Invalid spend amount: \(amount)")
        guard amount.isFinite, amount >= 0 else { return false }
        let current = balance(of: currency)
        guard Self.canAfford(cost: amount, balance: current) else { return false }
        currencies[currency] = max(0.0, current - amount)
        return true
    }

    /// Spec Section 11: Affordability compares `cost <= balance * (1 + 1e-9)`.
    public static func canAfford(cost: Double, balance: Double) -> Bool {
        guard cost.isFinite, balance.isFinite, cost >= 0, balance >= 0 else { return false }
        return cost <= balance * (1.0 + 1e-9)
    }

    /// Computes a stable 64-bit FNV-1a hash of canonical sorted-key JSON for determinism tests.
    public func deterministicHash() throws -> UInt64 {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(self)
        var hash: UInt64 = 0xCBF2_9CE4_8422_2325
        for byte in data {
            hash ^= UInt64(byte)
            hash &*= 0x0000_0100_0000_01B3
        }
        return hash
    }
}
