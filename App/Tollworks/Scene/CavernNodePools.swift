import Content
import Foundation
import GameCore
import SpriteKit

/// Visual node for a single wall crystal socket (hexagon silhouette + damage/regrow cues).
@MainActor
final class CrystalNode {
    let container: SKNode
    let body: SKShapeNode
    let crackRing: SKShapeNode
    let regrowOutline: SKShapeNode

    init(crystal: CrystalState, radius: CGFloat) {
        self.container = SKNode()
        container.position = CGPoint(x: crystal.position.x, y: crystal.position.y)
        container.zPosition = 30

        let path = CavernVisualPalette.crystalPath(for: crystal.pitch, radius: radius)
        let color = CavernVisualPalette.uiColor(for: crystal.pitch)

        self.body = SKShapeNode(path: path)
        body.fillColor = color.withAlphaComponent(0.85)
        body.strokeColor = color
        body.lineWidth = 1.5
        body.glowWidth = 2.0
        container.addChild(body)

        self.crackRing = SKShapeNode(path: path)
        crackRing.fillColor = .clear
        crackRing.strokeColor = UIColor.white
        crackRing.lineWidth = 2.0
        crackRing.alpha = 0.0
        container.addChild(crackRing)

        self.regrowOutline = SKShapeNode(path: path)
        regrowOutline.fillColor = .clear
        regrowOutline.strokeColor = color.withAlphaComponent(0.25)
        regrowOutline.lineWidth = 1.0
        regrowOutline.isHidden = true
        container.addChild(regrowOutline)
    }

    func sync(with crystal: CrystalState, regrowDuration: Double) {
        if crystal.isAlive {
            body.isHidden = false
            regrowOutline.isHidden = true
            let damageRatio = crystal.maxHP > 0.0 ? max(0.0, min(1.0, 1.0 - crystal.hp / crystal.maxHP)) : 0.0
            let scale = CGFloat(1.0 - 0.12 * damageRatio)
            body.setScale(scale)
            body.fillColor = CavernVisualPalette.uiColor(
                for: crystal.pitch,
                alpha: CGFloat(0.85 - 0.35 * damageRatio)
            )
            crackRing.alpha = CGFloat(damageRatio * 0.9)
            crackRing.setScale(scale)
        } else {
            body.isHidden = true
            crackRing.alpha = 0.0
            regrowOutline.isHidden = false
            let progress = regrowDuration > 0.0
                ? max(0.0, min(1.0, 1.0 - crystal.regrowTimer / regrowDuration))
                : 0.0
            regrowOutline.setScale(CGFloat(0.35 + 0.65 * progress))
            regrowOutline.alpha = CGFloat(0.25 + 0.45 * progress)
        }
    }

    func playHitFlash(intensity: CGFloat) {
        let flash = SKAction.sequence([
            SKAction.scale(to: 1.15 + 0.08 * intensity, duration: 0.04),
            SKAction.scale(to: 1.0, duration: 0.09),
        ])
        container.run(flash, withKey: "hitFlash")
    }

    func playFractureBurst(in parent: SKNode, pitch: Pitch) {
        let burst = SKShapeNode(circleOfRadius: 10.0)
        burst.position = container.position
        burst.fillColor = CavernVisualPalette.uiColor(for: pitch, alpha: 0.85)
        burst.strokeColor = .white
        burst.lineWidth = 2.0
        burst.blendMode = .add
        burst.zPosition = 38
        parent.addChild(burst)

        let expand = SKAction.group([
            SKAction.scale(to: 2.8, duration: 0.22),
            SKAction.fadeOut(withDuration: 0.22),
        ])
        burst.run(SKAction.sequence([expand, SKAction.removeFromParent()]))
    }
}

/// Visual node for a Carrier Mite (8 pt round body, antennae, held shard, stunned wobble).
@MainActor
final class MiteNode {
    let container: SKNode
    let body: SKShapeNode
    let carriedShard: SKShapeNode

    init() {
        self.container = SKNode()
        container.zPosition = 32

        self.body = SKShapeNode(circleOfRadius: 4.0)
        body.fillColor = CavernVisualPalette.miteBody
        body.strokeColor = UIColor.white.withAlphaComponent(0.6)
        body.lineWidth = 0.75
        container.addChild(body)

        let antennaePath = CGMutablePath()
        antennaePath.move(to: CGPoint(x: -2.0, y: 3.5))
        antennaePath.addLine(to: CGPoint(x: -4.0, y: 7.0))
        antennaePath.move(to: CGPoint(x: 2.0, y: 3.5))
        antennaePath.addLine(to: CGPoint(x: 4.0, y: 7.0))
        let antennae = SKShapeNode(path: antennaePath)
        antennae.strokeColor = CavernVisualPalette.miteBody
        antennae.lineWidth = 0.8
        container.addChild(antennae)

        self.carriedShard = SKShapeNode(circleOfRadius: 2.5)
        carriedShard.position = CGPoint(x: 0.0, y: 6.5)
        carriedShard.lineWidth = 0.0
        carriedShard.isHidden = true
        container.addChild(carriedShard)
    }

    func sync(with mite: MiteState, floorY: CGFloat) {
        let bob: CGFloat
        if mite.state == .stunned {
            bob = 0.0
            let wobble = sin(mite.stunRemaining * 42.0) * 0.45
            container.zRotation = CGFloat(wobble)
            body.alpha = 0.65
        } else {
            let stepFrame = Int(mite.walkPhase * 2.0) % 2
            bob = stepFrame == 0 ? 0.0 : 1.5
            container.zRotation = 0.0
            body.alpha = 1.0
        }

        container.position = CGPoint(x: CGFloat(mite.x), y: floorY + 4.5 + bob)

        if let pitch = mite.carriedPitch, mite.carriedAmount > 0.0 {
            carriedShard.isHidden = false
            carriedShard.fillColor = CavernVisualPalette.uiColor(for: pitch)
        } else {
            carriedShard.isHidden = true
        }
    }
}

/// Manages pooled SpriteKit nodes for crystals, shards, mites, heightmap piles, and the Great Bell.
@MainActor
final class CavernNodePools {
    let bellNode: SKNode
    let bellBody: SKShapeNode
    let bellGlow: SKShapeNode
    let beatRing: SKShapeNode
    let heightmapNode: SKShapeNode
    let leftChuteGlow: SKShapeNode
    let rightChuteGlow: SKShapeNode

    private let parent: SKNode
    private var crystalNodes: [Int: CrystalNode] = [:]
    private var shardPool: [SKShapeNode] = []
    private var mitePool: [MiteNode] = []

    init(parent: SKNode, content: ContentDB) {
        self.parent = parent
        let world = content.constants.world

        // Floor heightmap polygon
        self.heightmapNode = SKShapeNode()
        heightmapNode.fillColor = CavernVisualPalette.uiColor(for: .quartz, alpha: 0.82)
        heightmapNode.strokeColor = CavernVisualPalette.uiColor(for: .quartz, alpha: 0.95)
        heightmapNode.lineWidth = 1.0
        heightmapNode.zPosition = 15
        parent.addChild(heightmapNode)

        // Chute bank glow indicators
        self.leftChuteGlow = SKShapeNode(rect: CGRect(x: 0.0, y: 0.0, width: world.leftChuteX, height: 18.0))
        leftChuteGlow.fillColor = CavernVisualPalette.uiColor(for: .quartz, alpha: 0.0)
        leftChuteGlow.strokeColor = .clear
        leftChuteGlow.blendMode = .add
        leftChuteGlow.zPosition = 16
        parent.addChild(leftChuteGlow)

        let rightWidth = world.width - world.rightChuteX
        self.rightChuteGlow = SKShapeNode(
            rect: CGRect(x: world.rightChuteX, y: 0.0, width: rightWidth, height: 18.0)
        )
        rightChuteGlow.fillColor = CavernVisualPalette.uiColor(for: .quartz, alpha: 0.0)
        rightChuteGlow.strokeColor = .clear
        rightChuteGlow.blendMode = .add
        rightChuteGlow.zPosition = 16
        parent.addChild(rightChuteGlow)

        // Great Bell at (bellX, 26) with 120x120 hit target centered around the bell
        self.bellNode = SKNode()
        bellNode.position = CGPoint(x: world.bellX, y: 26.0)
        bellNode.zPosition = 34

        self.bellGlow = SKShapeNode(circleOfRadius: 34.0)
        bellGlow.fillColor = CavernVisualPalette.uiColor(for: .quartz, alpha: 0.14)
        bellGlow.strokeColor = .clear
        bellGlow.blendMode = .add
        bellNode.addChild(bellGlow)

        self.beatRing = SKShapeNode(circleOfRadius: 46.0)
        beatRing.fillColor = .clear
        beatRing.strokeColor = CavernVisualPalette.bellStroke.withAlphaComponent(0.75)
        beatRing.lineWidth = 2.0
        beatRing.isHidden = true
        bellNode.addChild(beatRing)

        self.bellBody = SKShapeNode(path: Self.makeBellPath())
        bellBody.fillColor = CavernVisualPalette.bellBronze
        bellBody.strokeColor = CavernVisualPalette.bellStroke
        bellBody.lineWidth = 2.0
        bellNode.addChild(bellBody)

        parent.addChild(bellNode)
    }

    func syncCrystals(_ crystals: [CrystalState], content: ContentDB) {
        let plainRadius = CGFloat(
            content.crystals.archetypes.first(where: { $0.kind == .plain })?.radius ?? 18.0
        )
        let regrowDuration = content.constants.crystals.socketRegrowTime

        for crystal in crystals {
            let node: CrystalNode
            if let existing = crystalNodes[crystal.socketID] {
                node = existing
            } else {
                let created = CrystalNode(crystal: crystal, radius: plainRadius)
                parent.addChild(created.container)
                crystalNodes[crystal.socketID] = created
                node = created
            }
            node.sync(with: crystal, regrowDuration: regrowDuration)
        }
    }

    func flashCrystal(socketID: Int, k: Int) {
        crystalNodes[socketID]?.playHitFlash(intensity: CGFloat(min(k, 4)))
    }

    func fractureCrystal(socketID: Int, pitch: Pitch) {
        crystalNodes[socketID]?.playFractureBurst(in: parent, pitch: pitch)
    }

    func syncShards(_ shards: [ShardParticle], interpolationDT: Double) {
        while shardPool.count < shards.count {
            let sprite = SKShapeNode(rectOf: CGSize(width: 4.5, height: 4.5), cornerRadius: 1.0)
            sprite.lineWidth = 0.0
            sprite.zPosition = 28
            sprite.isHidden = true
            parent.addChild(sprite)
            shardPool.append(sprite)
        }

        for index in 0..<shardPool.count {
            let node = shardPool[index]
            if index < shards.count {
                let shard = shards[index]
                let interpX = shard.position.x + shard.velocity.x * interpolationDT
                let interpY = max(0.0, shard.position.y + shard.velocity.y * interpolationDT)
                node.isHidden = false
                node.position = CGPoint(x: interpX, y: interpY)
                let bundledScale = shard.value > 1.0 ? min(1.0 + 0.2 * log10(shard.value), 1.8) : 1.0
                node.setScale(CGFloat(bundledScale))
                node.fillColor = CavernVisualPalette.uiColor(for: shard.pitch)
                node.glowWidth = shard.value > 1.0 ? 1.5 : 0.4
            } else {
                node.isHidden = true
            }
        }
    }

    func syncHeightmap(_ heightmap: FloorHeightmap, constants: ConstantsDef) {
        let binCount = heightmap.bins.count
        guard binCount > 0 else {
            heightmapNode.path = nil
            return
        }

        let path = CGMutablePath()
        let binWidth = heightmap.binWidth
        let heightPerValue = constants.shards.heightPerShardValue
        var hasPile = false

        path.move(to: CGPoint(x: 0.0, y: 0.0))
        for index in 0..<binCount {
            let binHeight = min(
                heightmap.height(atBin: index, heightPerShardValue: heightPerValue),
                constants.shards.maxBinHeight
            )
            if binHeight > 0.05 {
                hasPile = true
            }
            let xCenter = (Double(index) + 0.5) * binWidth
            path.addLine(to: CGPoint(x: xCenter, y: binHeight))
        }
        path.addLine(to: CGPoint(x: constants.world.width, y: 0.0))
        path.closeSubpath()

        heightmapNode.path = hasPile ? path : nil
    }

    func syncMites(_ mites: [MiteState]) {
        while mitePool.count < mites.count {
            let miteNode = MiteNode()
            parent.addChild(miteNode.container)
            mitePool.append(miteNode)
        }

        for index in 0..<mitePool.count {
            let node = mitePool[index]
            if index < mites.count {
                node.container.isHidden = false
                node.sync(with: mites[index], floorY: 0.0)
            } else {
                node.container.isHidden = true
            }
        }
    }

    func syncBell(dampening: Double, strikerUnlocked: Bool, beatProgress: Double) {
        let clampedDampening = min(max(dampening, 0.25), 1.0)
        bellBody.alpha = CGFloat(0.55 + 0.45 * clampedDampening)

        if strikerUnlocked {
            beatRing.isHidden = false
            // Contract smoothly toward the bell rim as the beat approaches 1.0
            let scale = CGFloat(1.35 - 0.55 * min(max(beatProgress, 0.0), 1.0))
            beatRing.setScale(scale)
            beatRing.alpha = CGFloat(0.2 + 0.65 * beatProgress)
        } else {
            beatRing.isHidden = true
        }
    }

    func playBellStrike(isTrueStrike: Bool) {
        let peakScale: CGFloat = isTrueStrike ? 1.22 : 1.12
        let recoil = SKAction.sequence([
            SKAction.scale(to: peakScale, duration: 0.035),
            SKAction.scale(to: 0.96, duration: 0.055),
            SKAction.scale(to: 1.0, duration: 0.08),
        ])
        bellBody.run(recoil, withKey: "bellRecoil")

        let flashAlpha: CGFloat = isTrueStrike ? 0.65 : 0.35
        let glowAction = SKAction.sequence([
            SKAction.fadeAlpha(to: flashAlpha, duration: 0.03),
            SKAction.fadeAlpha(to: 0.14, duration: 0.22),
        ])
        bellGlow.run(glowAction, withKey: "bellGlow")
    }

    func flashChutes() {
        let pulse = SKAction.sequence([
            SKAction.fadeAlpha(to: 0.55, duration: 0.05),
            SKAction.fadeAlpha(to: 0.0, duration: 0.20),
        ])
        leftChuteGlow.fillColor = CavernVisualPalette.uiColor(for: .quartz, alpha: 0.6)
        rightChuteGlow.fillColor = CavernVisualPalette.uiColor(for: .quartz, alpha: 0.6)
        leftChuteGlow.run(pulse, withKey: "chuteFlash")
        rightChuteGlow.run(pulse, withKey: "chuteFlash")
    }

    private static func makeBellPath() -> CGPath {
        let path = CGMutablePath()
        path.move(to: CGPoint(x: -24.0, y: -18.0))
        path.addQuadCurve(to: CGPoint(x: -16.0, y: 12.0), control: CGPoint(x: -22.0, y: -2.0))
        path.addQuadCurve(to: CGPoint(x: 0.0, y: 24.0), control: CGPoint(x: -12.0, y: 24.0))
        path.addQuadCurve(to: CGPoint(x: 16.0, y: 12.0), control: CGPoint(x: 12.0, y: 24.0))
        path.addQuadCurve(to: CGPoint(x: 24.0, y: -18.0), control: CGPoint(x: 22.0, y: -2.0))
        path.closeSubpath()
        return path
    }
}
