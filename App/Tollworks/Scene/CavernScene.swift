import Content
import Foundation
import GameCore
import SpriteKit

/// Read-only HUD snapshot published from `CavernScene` to `GameViewModel` at 10 Hz.
struct SceneHUDSnapshot: Sendable {
    let quartzBalance: Double
    let lifetimeQuartz: Double
    let miteCount: Int
    let strikerUnlocked: Bool
    let pileDampeningFactor: Double
    let upgradeLevels: [String: Int]
    let unlockedDiscoveries: Set<String>
    let lastDiscoveryID: String?
}

/// SpriteKit scene hosting Chamber 1, fixed 60 Hz simulation stepping, and zero-frame tap response.
@MainActor
final class CavernScene: SKScene {
    private static let maxStepsPerFrame = 5
    private static let hudPublishInterval: TimeInterval = 0.1
    private static let bellHitRadius: CGFloat = 68.0

    private let content: ContentDB
    private let simulation: Simulation
    private let soundEngine: AudioEngine
    private let hapticsEngine: HapticsEngine
    var onHUDUpdate: ((SceneHUDSnapshot) -> Void)?

    private var worldContainer: SKNode?
    private var waveRenderer: WaveRingRenderer?
    private var nodePools: CavernNodePools?

    private var pendingCommands: [PlayerCommand] = []
    private var accumulator: TimeInterval = 0.0
    private var lastUpdateTime: TimeInterval?
    private var hudAccumulator: TimeInterval = 0.0
    private var latestDiscoveryID: String?

    init(
        content: ContentDB,
        simulation: Simulation,
        audioEngine: AudioEngine,
        hapticsEngine: HapticsEngine
    ) {
        self.content = content
        self.simulation = simulation
        self.soundEngine = audioEngine
        self.hapticsEngine = hapticsEngine

        let worldSize = CGSize(
            width: content.constants.world.width,
            height: content.constants.world.chamberHeight
        )
        super.init(size: worldSize)
        self.scaleMode = .aspectFit
        self.backgroundColor = CavernVisualPalette.backgroundBottom
    }

    @available(*, unavailable)
    required init?(coder aDecoder: NSCoder) {
        fatalError("CavernScene must be initialized programmatically")
    }

    override func didMove(to view: SKView) {
        super.didMove(to: view)
        if worldContainer == nil {
            buildSceneGraph()
        }
        syncAllVisuals(interpolationFraction: 0.0)
        publishHUD()
    }

    func enqueue(_ command: PlayerCommand) {
        pendingCommands.append(command)
    }

    func handleScenePhaseActive(_ isActive: Bool) {
        isPaused = !isActive
        lastUpdateTime = nil
        if isActive {
            soundEngine.start()
            hapticsEngine.restartIfNeeded()
        } else {
            soundEngine.stop()
        }
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let touch = touches.first, let worldContainer else { return }
        let location = touch.location(in: worldContainer)
        let bellCenter = CGPoint(x: content.constants.world.bellX, y: 26.0)
        let dx = location.x - bellCenter.x
        let dy = location.y - bellCenter.y

        // Spec Section 5.1: 120x120 pt minimum hit area around the Great Bell.
        if abs(dx) <= Self.bellHitRadius && abs(dy) <= Self.bellHitRadius {
            triggerImmediateBellTap()
        }
    }

    override func update(_ currentTime: TimeInterval) {
        guard let previous = lastUpdateTime else {
            lastUpdateTime = currentTime
            return
        }
        lastUpdateTime = currentTime

        let frameDelta = min(max(currentTime - previous, 0.0), 0.1)
        accumulator += frameDelta
        hudAccumulator += frameDelta

        let fixedDT = Simulation.fixedDeltaTime
        var steps = 0
        while accumulator >= fixedDT && steps < Self.maxStepsPerFrame {
            let commands = pendingCommands
            pendingCommands.removeAll(keepingCapacity: true)
            let events = simulation.step(commands)
            fanOut(events: events)
            accumulator -= fixedDT
            steps += 1
        }

        if steps == Self.maxStepsPerFrame && accumulator > fixedDT {
            accumulator = 0.0
        }

        let interpolationFraction = min(max(accumulator / fixedDT, 0.0), 1.0)
        syncAllVisuals(interpolationFraction: interpolationFraction)

        if hudAccumulator >= Self.hudPublishInterval {
            hudAccumulator = 0.0
            publishHUD()
        }
    }

    private func triggerImmediateBellTap() {
        let state = simulation.snapshot
        let effectiveA0 = simulation.stats.value(for: .greatBellA0) * simulation.pileDampeningFactor
        soundEngine.playStrikeImmediately(pitch: state.greatBellPitch, amplitude: effectiveA0)
        hapticsEngine.playStrikeImmediately(amplitude: effectiveA0)
        nodePools?.playBellStrike(isTrueStrike: false)
        pendingCommands.append(.strike(bellID: 0))
    }

    private func fanOut(events: [GameEvent]) {
        let tick = simulation.snapshot.tick
        for event in events {
            soundEngine.handle(event: event, currentTick: tick)
            hapticsEngine.handle(event: event)
            handleVisualEvent(event)
        }
    }

    private func handleVisualEvent(_ event: GameEvent) {
        switch event {
        case .crystalHit(let crystalID, let k, _):
            nodePools?.flashCrystal(socketID: crystalID, k: k)
        case .crystalFractured(let crystalID, let pitch, _, _):
            nodePools?.fractureCrystal(socketID: crystalID, pitch: pitch)
        case .trueStrike:
            nodePools?.playBellStrike(isTrueStrike: true)
        case .shardsBanked:
            nodePools?.flashChutes()
        case .discovery(let id):
            latestDiscoveryID = id
            publishHUD()
        default:
            break
        }
    }

    private func syncAllVisuals(interpolationFraction: Double) {
        let state = simulation.snapshot
        let topWaves = simulation.topWavesForRendering(limit: WaveRingRenderer.maxRenderedWaves)
        waveRenderer?.update(
            waves: topWaves,
            currentTick: state.tick,
            interpolationFraction: interpolationFraction
        )

        guard let pools = nodePools else { return }
        pools.syncCrystals(state.crystals, content: content)
        pools.syncShards(
            simulation.airborneShards,
            interpolationDT: interpolationFraction * Simulation.fixedDeltaTime
        )
        pools.syncHeightmap(state.floorHeightmap, constants: content.constants)
        pools.syncMites(state.mites)
        pools.syncBell(
            dampening: simulation.pileDampeningFactor,
            strikerUnlocked: simulation.stats.isUnlocked(.featureStriker),
            beatProgress: simulation.strikerBeatProgress
        )
    }

    private func publishHUD() {
        let state = simulation.snapshot
        let snapshot = SceneHUDSnapshot(
            quartzBalance: state.balance(of: .quartz),
            lifetimeQuartz: state.lifetimeCurrencies[.quartz] ?? 0.0,
            miteCount: state.mites.count,
            strikerUnlocked: simulation.stats.isUnlocked(.featureStriker),
            pileDampeningFactor: simulation.pileDampeningFactor,
            upgradeLevels: state.upgradeLevels,
            unlockedDiscoveries: Set(state.unlockedDiscoveries),
            lastDiscoveryID: latestDiscoveryID
        )
        onHUDUpdate?(snapshot)
    }

    private func buildSceneGraph() {
        let world = content.constants.world
        let worldSize = CGSize(width: world.width, height: world.chamberHeight)

        let container = SKNode()
        container.position = .zero
        addChild(container)
        self.worldContainer = container

        // Cavern backdrop
        let backdrop = SKSpriteNode(color: CavernVisualPalette.backgroundTop, size: worldSize)
        backdrop.anchorPoint = .zero
        backdrop.position = .zero
        backdrop.zPosition = 0
        container.addChild(backdrop)

        // Side stone walls and floor
        let wallWidth: CGFloat = 8.0
        let leftWall = SKShapeNode(rect: CGRect(x: 0.0, y: 0.0, width: wallWidth, height: worldSize.height))
        leftWall.fillColor = CavernVisualPalette.stoneWall
        leftWall.strokeColor = .clear
        leftWall.zPosition = 10
        container.addChild(leftWall)

        let rightWall = SKShapeNode(
            rect: CGRect(x: worldSize.width - wallWidth, y: 0.0, width: wallWidth, height: worldSize.height)
        )
        rightWall.fillColor = CavernVisualPalette.stoneWall
        rightWall.strokeColor = .clear
        rightWall.zPosition = 10
        container.addChild(rightWall)

        // Left & right chute recesses
        let leftChute = SKShapeNode(rect: CGRect(x: 0.0, y: 0.0, width: world.leftChuteX, height: 10.0))
        leftChute.fillColor = CavernVisualPalette.chuteFill
        leftChute.strokeColor = CavernVisualPalette.chuteRim
        leftChute.lineWidth = 1.0
        leftChute.zPosition = 11
        container.addChild(leftChute)

        let rightChuteWidth = world.width - world.rightChuteX
        let rightChute = SKShapeNode(
            rect: CGRect(x: world.rightChuteX, y: 0.0, width: rightChuteWidth, height: 10.0)
        )
        rightChute.fillColor = CavernVisualPalette.chuteFill
        rightChute.strokeColor = CavernVisualPalette.chuteRim
        rightChute.lineWidth = 1.0
        rightChute.zPosition = 11
        container.addChild(rightChute)

        // Wave ring shader overlay
        let renderer = WaveRingRenderer(worldSize: worldSize)
        container.addChild(renderer.node)
        self.waveRenderer = renderer

        // Node pools
        self.nodePools = CavernNodePools(parent: container, content: content)
    }
}
