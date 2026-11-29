import SpriteKit
import SwiftUI

/// `UIViewRepresentable` host for `CavernScene` providing direct touch latency and 120 Hz support.
struct CavernView: UIViewRepresentable {
    let scene: CavernScene

    func makeUIView(context: Context) -> SKView {
        let view = SKView()
        view.backgroundColor = CavernVisualPalette.backgroundBottom
        view.ignoresSiblingOrder = true
        view.preferredFramesPerSecond = 120
        view.isMultipleTouchEnabled = true
        view.presentScene(scene)
        return view
    }

    func updateUIView(_ uiView: SKView, context: Context) {
        if uiView.scene !== scene {
            uiView.presentScene(scene)
        }
    }
}
