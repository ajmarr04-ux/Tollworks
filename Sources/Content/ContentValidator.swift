import Foundation

public struct ValidationIssue: Sendable, Equatable, CustomStringConvertible {
    public let file: String
    public let path: String
    public let message: String

    public init(file: String, path: String, message: String) {
        self.file = file
        self.path = path
        self.message = message
    }

    public var description: String {
        "[\(file)] \(path): \(message)"
    }
}

public struct ContentValidationError: Error, Sendable, Equatable, LocalizedError {
    public let issues: [ValidationIssue]

    public init(issues: [ValidationIssue]) {
        self.issues = issues
    }

    public var errorDescription: String? {
        let lines = issues.map(\.description).joined(separator: "\n")
        return "Content validation failed with \(issues.count) issue(s):\n\(lines)"
    }
}

public enum ContentValidator {
    public static func validate(_ content: ContentDB) throws {
        var issues: [ValidationIssue] = []

        validateConstants(content.constants, into: &issues)
        validateChambers(content.chambers, world: content.constants.world, into: &issues)
        validateCrystals(content.crystals, into: &issues)
        validateDiscoveries(content.discoveries, into: &issues)
        validateUpgrades(content.upgrades, discoveries: content.discoveries, into: &issues)
        validateIslandGeometries(content.islandGeometries, into: &issues)

        if !issues.isEmpty {
            throw ContentValidationError(issues: issues)
        }
    }

    private static func validateConstants(_ constants: ConstantsDef, into issues: inout [ValidationIssue]) {
        let file = "constants.json"
        if constants.world.width <= 0 || !constants.world.width.isFinite {
            issues.append(ValidationIssue(file: file, path: "world.width", message: "must be > 0"))
        }
        if constants.world.chamberHeight <= 0 || !constants.world.chamberHeight.isFinite {
            issues.append(ValidationIssue(file: file, path: "world.chamberHeight", message: "must be > 0"))
        }
        if constants.world.leftChuteX >= constants.world.rightChuteX {
            issues.append(ValidationIssue(
                file: file,
                path: "world.chutes",
                message: "leftChuteX must be < rightChuteX"
            ))
        }
        if constants.waves.greatBellBaseA0 <= 0 {
            issues.append(ValidationIssue(file: file, path: "waves.greatBellBaseA0", message: "must be > 0"))
        }
        if constants.waves.maxActiveSimWaves <= 0 ||
            constants.waves.maxDrawnWaves > constants.waves.maxActiveSimWaves {
            issues.append(ValidationIssue(
                file: file,
                path: "waves.maxDrawnWaves",
                message: "must be <= maxActiveSimWaves"
            ))
        }
        if constants.waves.interferenceExponent < 1.0 {
            issues.append(ValidationIssue(file: file, path: "waves.interferenceExponent", message: "must be >= 1.0"))
        }
        if constants.shards.heightmapBinWidth <= 0 {
            issues.append(ValidationIssue(file: file, path: "shards.heightmapBinWidth", message: "must be > 0"))
        }
        if constants.offline.capSeconds <= 0 || constants.offline.baseEfficiency <= 0 {
            issues.append(ValidationIssue(
                file: file,
                path: "offline",
                message: "capSeconds and baseEfficiency must be > 0"
            ))
        }
    }

    private static func validateChambers(
        _ chambers: [ChamberDef],
        world: WorldConstants,
        into issues: inout [ValidationIssue]
    ) {
        let file = "chambers.json"
        if chambers.isEmpty {
            issues.append(ValidationIssue(file: file, path: "chambers", message: "must contain at least 1 chamber"))
            return
        }

        var seenChamberIDs = Set<String>()
        var seenSocketIDs = Set<Int>()

        for (offset, chamber) in chambers.enumerated() {
            let prefix = "chambers[\(offset)]"
            if chamber.index != offset + 1 {
                issues.append(ValidationIssue(
                    file: file,
                    path: "\(prefix).index",
                    message: "expected \(offset + 1), got \(chamber.index)"
                ))
            }
            if !seenChamberIDs.insert(chamber.id).inserted {
                issues.append(ValidationIssue(
                    file: file,
                    path: "\(prefix).id",
                    message: "duplicate chamber id '\(chamber.id)'"
                ))
            }
            if chamber.sealHP <= 0 || !chamber.sealHP.isFinite {
                issues.append(ValidationIssue(file: file, path: "\(prefix).sealHP", message: "must be > 0"))
            }
            if chamber.sealRequiredK < 1 {
                issues.append(ValidationIssue(file: file, path: "\(prefix).sealRequiredK", message: "must be >= 1"))
            }
            for (sIdx, socket) in chamber.sockets.enumerated() {
                let sPath = "\(prefix).sockets[\(sIdx)]"
                if !seenSocketIDs.insert(socket.id).inserted {
                    issues.append(ValidationIssue(
                        file: file,
                        path: "\(sPath).id",
                        message: "duplicate socket id \(socket.id)"
                    ))
                }
                if socket.x < 0 || socket.x > world.width {
                    issues.append(ValidationIssue(
                        file: file,
                        path: "\(sPath).x",
                        message: "must be within [0, \(world.width)]"
                    ))
                }
            }
        }
    }

    private static func validateCrystals(_ catalog: CrystalCatalog, into issues: inout [ValidationIssue]) {
        let file = "crystals.json"
        if catalog.resonanceTable.count != Pitch.allCases.count {
            issues.append(ValidationIssue(
                file: file,
                path: "resonanceTable",
                message: "expected \(Pitch.allCases.count) entries, got \(catalog.resonanceTable.count)"
            ))
        }
        for (idx, value) in catalog.resonanceTable.enumerated() where value < 0 || value > 1 || !value.isFinite {
            issues.append(ValidationIssue(file: file, path: "resonanceTable[\(idx)]", message: "must be within [0, 1]"))
        }

        let kinds = Set(catalog.archetypes.map(\.kind))
        for required in CrystalKind.allCases where !kinds.contains(required) {
            issues.append(ValidationIssue(
                file: file,
                path: "archetypes",
                message: "missing archetype for '\(required.rawValue)'"
            ))
        }
        for (idx, archetype) in catalog.archetypes.enumerated() where archetype.radius <= 0 {
            issues.append(ValidationIssue(file: file, path: "archetypes[\(idx)].radius", message: "must be > 0"))
        }
    }

    private static func validateDiscoveries(_ discoveries: [DiscoveryDef], into issues: inout [ValidationIssue]) {
        let file = "discoveries.json"
        var seen = Set<String>()
        for (idx, discovery) in discoveries.enumerated() {
            if discovery.id.isEmpty {
                issues.append(ValidationIssue(file: file, path: "discoveries[\(idx)].id", message: "must not be empty"))
            } else if !seen.insert(discovery.id).inserted {
                issues.append(ValidationIssue(
                    file: file,
                    path: "discoveries[\(idx)].id",
                    message: "duplicate discovery id '\(discovery.id)'"
                ))
            }
            if discovery.captionKey.isEmpty {
                issues.append(ValidationIssue(
                    file: file,
                    path: "discoveries[\(idx)].captionKey",
                    message: "must not be empty"
                ))
            }
        }
    }

    private static func validateUpgrades(
        _ upgrades: [UpgradeDef],
        discoveries: [DiscoveryDef],
        into issues: inout [ValidationIssue]
    ) {
        let discoveryIDs = Set(discoveries.map(\.id))
        var seenIDs = Set<String>()

        for (idx, upgrade) in upgrades.enumerated() {
            validateUpgrade(
                upgrade,
                prefix: "upgrades[\(idx)]",
                discoveryIDs: discoveryIDs,
                seenIDs: &seenIDs,
                into: &issues
            )
        }
    }

    private static func validateUpgrade(
        _ upgrade: UpgradeDef,
        prefix: String,
        discoveryIDs: Set<String>,
        seenIDs: inout Set<String>,
        into issues: inout [ValidationIssue]
    ) {
        let file = "upgrades.json"
        if !seenIDs.insert(upgrade.id).inserted {
            issues.append(ValidationIssue(
                file: file,
                path: "\(prefix).id",
                message: "duplicate upgrade id '\(upgrade.id)'"
            ))
        }
        if upgrade.max < 1 {
            issues.append(ValidationIssue(file: file, path: "\(prefix).max", message: "must be >= 1"))
        }
        if upgrade.cost.base <= 0 || !upgrade.cost.base.isFinite {
            issues.append(ValidationIssue(file: file, path: "\(prefix).cost.base", message: "must be > 0"))
        }
        if upgrade.cost.growth < 1.0 || !upgrade.cost.growth.isFinite {
            issues.append(ValidationIssue(file: file, path: "\(prefix).cost.growth", message: "must be >= 1.0"))
        }
        if upgrade.touches.isEmpty {
            issues.append(ValidationIssue(
                file: file,
                path: "\(prefix).touches",
                message: "must specify at least 1 touched system"
            ))
        }
        if !discoveryIDs.contains(upgrade.unlock) {
            issues.append(ValidationIssue(
                file: file,
                path: "\(prefix).unlock",
                message: "unknown discovery id '\(upgrade.unlock)'"
            ))
        }
        validateUpgradeEffects(upgrade.effects, prefix: prefix, into: &issues)
    }

    private static func validateUpgradeEffects(
        _ effects: [StatEffectDef],
        prefix: String,
        into issues: inout [ValidationIssue]
    ) {
        let file = "upgrades.json"
        if effects.isEmpty {
            issues.append(ValidationIssue(
                file: file,
                path: "\(prefix).effects",
                message: "must have at least 1 effect"
            ))
            return
        }
        for (eIdx, effect) in effects.enumerated() {
            if StatKey(rawValue: effect.stat) == nil {
                issues.append(ValidationIssue(
                    file: file,
                    path: "\(prefix).effects[\(eIdx)].stat",
                    message: "unknown stat key '\(effect.stat)'"
                ))
            }
            if !effect.value.isFinite {
                issues.append(ValidationIssue(
                    file: file,
                    path: "\(prefix).effects[\(eIdx)].value",
                    message: "must be finite"
                ))
            }
        }
    }

    private static func validateIslandGeometries(
        _ geometries: [IslandGeometryDef],
        into issues: inout [ValidationIssue]
    ) {
        let file = "island.json"
        for (idx, geo) in geometries.enumerated() {
            let prefix = "devices[\(idx)]"
            if geo.screenWidth <= 0 || geo.screenHeight <= 0 || geo.pillWidth <= 0 || geo.pillHeight <= 0 {
                issues.append(ValidationIssue(file: file, path: prefix, message: "dimensions must be > 0"))
            }
        }
    }
}
