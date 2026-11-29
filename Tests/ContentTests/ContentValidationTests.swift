import Content
import Foundation
import XCTest

final class ContentValidationTests: XCTestCase {
    private func repoContentURL() -> URL {
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // ContentTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // Repo root
            .appendingPathComponent("content", isDirectory: true)
    }

    func testLoadRepositoryContentSucceeds() throws {
        let db = try ContentLoader.load(from: repoContentURL())
        XCTAssertEqual(db.chambers.count, 6)
        XCTAssertEqual(db.crystals.resonanceTable.count, 5)
        XCTAssertFalse(db.upgrades.isEmpty)
        XCTAssertEqual(db.discoveries.count, 12)
        XCTAssertFalse(db.islandGeometries.isEmpty)
    }

    func testValidatorRejectsUnknownStatKey() throws {
        let validDB = try ContentLoader.load(from: repoContentURL())
        let badUpgrade = UpgradeDef(
            id: "bad.stat",
            structure: .greatBell,
            nameKey: "upgrade.bad.name",
            max: 5,
            cost: UpgradeCostDef(currency: .quartz, base: 10, growth: 1.5),
            effects: [StatEffectDef(stat: "bell.nonexistent_stat", op: .mul, value: 1.2)],
            touches: ["damage"],
            unlock: "discovery.first_strike"
        )
        let badDB = ContentDB(
            constants: validDB.constants,
            chambers: validDB.chambers,
            crystals: validDB.crystals,
            upgrades: validDB.upgrades + [badUpgrade],
            discoveries: validDB.discoveries,
            islandGeometries: validDB.islandGeometries
        )

        XCTAssertThrowsError(try ContentValidator.validate(badDB)) { error in
            guard let validationError = error as? ContentValidationError else {
                XCTFail("Expected ContentValidationError, got \(error)")
                return
            }
            let hasExpectedIssue = validationError.issues.contains {
                $0.file == "upgrades.json" && $0.message.contains("bell.nonexistent_stat")
            }
            XCTAssertTrue(hasExpectedIssue, "Unexpected issues: \(validationError.issues)")
        }
    }

    func testValidatorRejectsBrokenDiscoveryReferenceAndBadCost() throws {
        let validDB = try ContentLoader.load(from: repoContentURL())
        let badUpgrade = UpgradeDef(
            id: "bad.cost_and_unlock",
            structure: .greatBell,
            nameKey: "upgrade.bad2.name",
            max: 5,
            cost: UpgradeCostDef(currency: .quartz, base: -5, growth: 0.9),
            effects: [StatEffectDef(stat: StatKey.greatBellA0.rawValue, op: .mul, value: 1.2)],
            touches: ["damage"],
            unlock: "discovery.does_not_exist"
        )
        let badDB = ContentDB(
            constants: validDB.constants,
            chambers: validDB.chambers,
            crystals: validDB.crystals,
            upgrades: [badUpgrade],
            discoveries: validDB.discoveries,
            islandGeometries: validDB.islandGeometries
        )

        XCTAssertThrowsError(try ContentValidator.validate(badDB)) { error in
            guard let validationError = error as? ContentValidationError else {
                XCTFail("Expected ContentValidationError, got \(error)")
                return
            }
            XCTAssertGreaterThanOrEqual(validationError.issues.count, 3)
        }
    }
}
