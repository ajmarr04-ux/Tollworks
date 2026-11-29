import Foundation

/// Number formatting utility matching Spec Section 11:
/// - `< 10,000`: grouped integer (`9,412`)
/// - `10^4 ..< 10^18`: 3 significant figures with suffixes `K`, `M`, `B`, `T`, `Qa`, `Qi` (`12.4M`)
/// - `>= 10^18`: scientific notation (`4.21e21`)
/// - Optional `forceScientific` setting formats all values `>= 10,000` (or all values when requested) in scientific notation.
public enum TollworksNumberFormat {
    private static let suffixes = ["", "K", "M", "B", "T", "Qa", "Qi"]

    public static func format(_ value: Double, forceScientific: Bool = false) -> String {
        guard value.isFinite else { return "0" }
        let isNegative = value < 0
        let absValue = abs(value)
        let sign = isNegative ? "-" : ""

        if absValue < 10_000.0 && !forceScientific {
            let rounded = Int64(absValue.rounded(.towardZero))
            return sign + formatGroupedInteger(rounded)
        }

        if forceScientific || absValue >= 1e18 {
            return sign + formatScientific(absValue)
        }

        let tier = Int(floor(log10(absValue) / 3.0))
        let clampedTier = min(max(tier, 1), suffixes.count - 1)
        let scaled = absValue / pow(1000.0, Double(clampedTier))

        // Handle rounding edge where 999.95 rounds up to 1000.0
        let decimals: Int
        if scaled >= 100.0 {
            decimals = 0
        } else if scaled >= 10.0 {
            decimals = 1
        } else {
            decimals = 2
        }

        let factor = pow(10.0, Double(decimals))
        let roundedScaled = (scaled * factor).rounded() / factor
        if roundedScaled >= 1000.0 {
            let nextTier = clampedTier + 1
            if nextTier >= suffixes.count {
                return sign + formatScientific(absValue)
            }
            return sign + String(format: "%.2f%@", roundedScaled / 1000.0, suffixes[nextTier])
        }

        let formatted = String(format: "%.\(decimals)f", roundedScaled)
        return sign + formatted + suffixes[clampedTier]
    }

    private static func formatGroupedInteger(_ value: Int64) -> String {
        let digits = String(value)
        var result = ""
        let count = digits.count
        for (idx, char) in digits.enumerated() {
            let remaining = count - idx
            if idx > 0 && remaining % 3 == 0 {
                result.append(",")
            }
            result.append(char)
        }
        return result
    }

    private static func formatScientific(_ value: Double) -> String {
        if value == 0 { return "0.00e0" }
        let exponent = Int(floor(log10(value)))
        let mantissa = value / pow(10.0, Double(exponent))
        return String(format: "%.2fe%d", mantissa, exponent)
    }
}
