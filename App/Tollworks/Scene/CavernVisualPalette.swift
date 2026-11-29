import Content
import SpriteKit
import UIKit

struct RGBBytes {
    let red: UInt8
    let green: UInt8
    let blue: UInt8
}

/// Visual constants and pitch-coded vector shapes (Spec Section 8).
enum CavernVisualPalette {
    static let backgroundBottom = UIColor(red: 14.0 / 255.0, green: 17.0 / 255.0, blue: 22.0 / 255.0, alpha: 1.0)
    static let backgroundTop = UIColor(red: 26.0 / 255.0, green: 32.0 / 255.0, blue: 41.0 / 255.0, alpha: 1.0)
    static let stoneWall = UIColor(red: 32.0 / 255.0, green: 39.0 / 255.0, blue: 50.0 / 255.0, alpha: 1.0)
    static let chuteFill = UIColor(red: 8.0 / 255.0, green: 10.0 / 255.0, blue: 14.0 / 255.0, alpha: 1.0)
    static let chuteRim = UIColor(red: 95.0 / 255.0, green: 112.0 / 255.0, blue: 138.0 / 255.0, alpha: 0.7)
    static let bellBronze = UIColor(red: 214.0 / 255.0, green: 176.0 / 255.0, blue: 112.0 / 255.0, alpha: 1.0)
    static let bellStroke = UIColor(red: 242.0 / 255.0, green: 218.0 / 255.0, blue: 168.0 / 255.0, alpha: 1.0)
    static let miteBody = UIColor(red: 186.0 / 255.0, green: 196.0 / 255.0, blue: 214.0 / 255.0, alpha: 1.0)

    static func rgbBytes(for pitch: Pitch) -> RGBBytes {
        switch pitch {
        case .quartz: return RGBBytes(red: 0xED, green: 0xEF, blue: 0xF5)
        case .amber: return RGBBytes(red: 0xF2, green: 0xA9, blue: 0x3B)
        case .cobalt: return RGBBytes(red: 0x3E, green: 0x6B, blue: 0xF2)
        case .verdigris: return RGBBytes(red: 0x3F, green: 0xBF, blue: 0x9A)
        case .violet: return RGBBytes(red: 0xA4, green: 0x6B, blue: 0xF2)
        }
    }

    static func uiColor(for pitch: Pitch, alpha: CGFloat = 1.0) -> UIColor {
        let rgb = rgbBytes(for: pitch)
        return UIColor(
            red: CGFloat(rgb.red) / 255.0,
            green: CGFloat(rgb.green) / 255.0,
            blue: CGFloat(rgb.blue) / 255.0,
            alpha: alpha
        )
    }

    /// Creates a pitch-distinct crystal silhouette centered at `(0, 0)` (Spec Section 8).
    static func crystalPath(for pitch: Pitch, radius: CGFloat) -> CGPath {
        switch pitch {
        case .quartz:
            return regularPolygonPath(sides: 6, radius: radius, rotation: CGFloat.pi / 6.0)
        case .amber:
            return regularPolygonPath(sides: 3, radius: radius * 1.1, rotation: CGFloat.pi / 2.0)
        case .cobalt:
            return regularPolygonPath(sides: 4, radius: radius * 1.05, rotation: 0.0)
        case .verdigris:
            return CGPath(
                ellipseIn: CGRect(x: -radius, y: -radius, width: radius * 2.0, height: radius * 2.0),
                transform: nil
            )
        case .violet:
            return starPath(points: 5, outerRadius: radius * 1.1, innerRadius: radius * 0.5)
        }
    }

    private static func regularPolygonPath(sides: Int, radius: CGFloat, rotation: CGFloat) -> CGPath {
        let path = CGMutablePath()
        for index in 0..<sides {
            let angle = rotation + CGFloat(index) * (2.0 * .pi / CGFloat(sides))
            let point = CGPoint(x: cos(angle) * radius, y: sin(angle) * radius)
            if index == 0 {
                path.move(to: point)
            } else {
                path.addLine(to: point)
            }
        }
        path.closeSubpath()
        return path
    }

    private static func starPath(points: Int, outerRadius: CGFloat, innerRadius: CGFloat) -> CGPath {
        let path = CGMutablePath()
        let totalVertices = points * 2
        for index in 0..<totalVertices {
            let radius = index.isMultiple(of: 2) ? outerRadius : innerRadius
            let angle = CGFloat.pi / 2.0 + CGFloat(index) * (.pi / CGFloat(points))
            let point = CGPoint(x: cos(angle) * radius, y: sin(angle) * radius)
            if index == 0 {
                path.move(to: point)
            } else {
                path.addLine(to: point)
            }
        }
        path.closeSubpath()
        return path
    }
}
