import Foundation

public enum ContentLoadError: Error, Sendable, LocalizedError {
    case unreadableFile(file: String, underlying: String)
    case decodingFailed(file: String, underlying: String)

    public var errorDescription: String? {
        switch self {
        case let .unreadableFile(file, underlying):
            return "Failed to read '\(file)': \(underlying)"
        case let .decodingFailed(file, underlying):
            return "Failed to decode '\(file)': \(underlying)"
        }
    }
}

public enum ContentLoader {
    /// Loads all required content JSON files from `directoryURL` and runs `ContentValidator`.
    public static func load(from directoryURL: URL) throws -> ContentDB {
        let constants: ConstantsDef = try decode("constants.json", in: directoryURL)
        let chambersFile: ChambersFile = try decode("chambers.json", in: directoryURL)
        let crystals: CrystalCatalog = try decode("crystals.json", in: directoryURL)
        let upgradesFile: UpgradesFile = try decode("upgrades.json", in: directoryURL)
        let discoveriesFile: DiscoveriesFile = try decode("discoveries.json", in: directoryURL)
        let islandFile: IslandFile = try decode("island.json", in: directoryURL)

        let db = ContentDB(
            constants: constants,
            chambers: chambersFile.chambers,
            crystals: crystals,
            upgrades: upgradesFile.upgrades,
            discoveries: discoveriesFile.discoveries,
            islandGeometries: islandFile.devices
        )

        try ContentValidator.validate(db)
        return db
    }

    private static func decode<T: Decodable>(_ filename: String, in directoryURL: URL) throws -> T {
        let fileURL = directoryURL.appendingPathComponent(filename)
        let data: Data
        do {
            data = try Data(contentsOf: fileURL)
        } catch {
            throw ContentLoadError.unreadableFile(file: filename, underlying: error.localizedDescription)
        }

        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw ContentLoadError.decodingFailed(file: filename, underlying: error.localizedDescription)
        }
    }
}
