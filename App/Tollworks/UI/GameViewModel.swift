import Content
import Foundation
import GameCore
import Observation

/// Lightweight display item for the M1 quick-upgrade bar.
struct QuickUpgradeItem: Identifiable, Sendable {
    let id: String
    let title: String
    let level: Int
    let maxLevel: Int
    let nextCost: Double
    let isAffordable: Bool
    let isMaxed: Bool
}

/// `@Observable` bridge between `CavernScene` (60 Hz sim) and SwiftUI M1 HUD (10 Hz updates).
@MainActor
@Observable
final class GameViewModel {
    private static let m1UpgradeOrder: [(id: String, title: String)] = [
        ("bell.heavier_clapper", "Heavier Clapper"),
        ("bell.bronze_lip", "Bronze Lip"),
        ("mite.hatch", "Hatch Mite"),
        ("mite.quick_feet", "Quick Feet"),
        ("mite.deep_pockets", "Deep Pockets"),
        ("bell.bell_stand", "Bell Stand"),
        ("striker.build", "Build Striker"),
        ("striker.tempo", "Tempo"),
    ]

    let content: ContentDB
    let scene: CavernScene

    var quartzBalance: Double = 0.0
    var lifetimeQuartz: Double = 0.0
    var miteCount: Int = 0
    var strikerUnlocked: Bool = false
    var pileDampeningFactor: Double = 1.0
    var upgradeLevels: [String: Int] = [:]
    var unlockedDiscoveries: Set<String> = []
    var activeDiscoveryCaptionKey: String?
    var showSoundHint: Bool = true

    var soundEnabled: Bool {
        didSet {
            audioEngine.isEnabled = soundEnabled
        }
    }

    var hapticsEnabled: Bool {
        didSet {
            hapticsEngine.isEnabled = hapticsEnabled
        }
    }

    private let audioEngine: AudioEngine
    private let hapticsEngine: HapticsEngine
    private var lastShownDiscoveryID: String?

    init(content: ContentDB) {
        self.content = content
        let audio = AudioEngine()
        let haptics = HapticsEngine()
        self.audioEngine = audio
        self.hapticsEngine = haptics
        self.soundEnabled = audio.isEnabled
        self.hapticsEnabled = haptics.isEnabled

        let simulation = Simulation(content: content, state: GameState(seed: 1))
        let cavernScene = CavernScene(
            content: content,
            simulation: simulation,
            audioEngine: audio,
            hapticsEngine: haptics
        )
        self.scene = cavernScene
        cavernScene.onHUDUpdate = { [weak self] snapshot in
            self?.apply(snapshot: snapshot)
        }
    }

    var formattedQuartz: String {
        TollworksNumberFormat.format(quartzBalance)
    }

    var isBellMuffled: Bool {
        pileDampeningFactor < 0.85
    }

    var visibleUpgrades: [QuickUpgradeItem] {
        Self.m1UpgradeOrder.compactMap { entry in
            guard let def = content.upgradesByID[entry.id] else { return nil }
            guard def.unlock.isEmpty || unlockedDiscoveries.contains(def.unlock) else { return nil }
            let level = upgradeLevels[def.id] ?? 0
            let isMaxed = level >= def.max
            let cost = isMaxed ? 0.0 : def.costForLevel(level)
            let affordable = !isMaxed && GameState.canAfford(cost: cost, balance: quartzBalance)
            return QuickUpgradeItem(
                id: def.id,
                title: entry.title,
                level: level,
                maxLevel: def.max,
                nextCost: cost,
                isAffordable: affordable,
                isMaxed: isMaxed
            )
        }
    }

    func buyUpgrade(id: String) {
        scene.enqueue(.buy(upgradeID: id, count: .one))
    }

    func setSceneActive(_ isActive: Bool) {
        scene.handleScenePhaseActive(isActive)
    }

    func dismissSoundHint() {
        showSoundHint = false
    }

    private func apply(snapshot: SceneHUDSnapshot) {
        quartzBalance = snapshot.quartzBalance
        lifetimeQuartz = snapshot.lifetimeQuartz
        miteCount = snapshot.miteCount
        strikerUnlocked = snapshot.strikerUnlocked
        pileDampeningFactor = snapshot.pileDampeningFactor
        upgradeLevels = snapshot.upgradeLevels
        unlockedDiscoveries = snapshot.unlockedDiscoveries

        if unlockedDiscoveries.contains("discovery.first_strike") && showSoundHint {
            showSoundHint = false
        }

        if let discoveryID = snapshot.lastDiscoveryID, discoveryID != lastShownDiscoveryID {
            lastShownDiscoveryID = discoveryID
            if let def = content.discoveriesByID[discoveryID] {
                activeDiscoveryCaptionKey = def.captionKey
            }
        }
    }
}
