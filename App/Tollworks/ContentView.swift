import Content
import GameCore
import SwiftUI

struct ContentView: View {
    let bootstrapResult: Result<ContentDB, Error>

    var body: some View {
        ZStack {
            Color(red: 14.0 / 255.0, green: 17.0 / 255.0, blue: 22.0 / 255.0)
                .ignoresSafeArea()

            switch bootstrapResult {
            case .success(let content):
                CavernPlayView(content: content)
            case .failure(let error):
                VStack(spacing: 8) {
                    Text("Content load failed")
                        .font(.headline)
                        .foregroundStyle(.red)
                    Text(error.localizedDescription)
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding()
            }
        }
    }
}

private struct CavernPlayView: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var viewModel: GameViewModel

    init(content: ContentDB) {
        self._viewModel = State(initialValue: GameViewModel(content: content))
    }

    var body: some View {
        VStack(spacing: 0) {
            ZStack(alignment: .top) {
                CavernView(scene: viewModel.scene)
                M1TopHUDView(viewModel: viewModel)
            }
            if !viewModel.visibleUpgrades.isEmpty {
                M1QuickUpgradeBar(viewModel: viewModel)
            }
        }
        .onAppear {
            viewModel.setSceneActive(scenePhase == .active)
        }
        .onChange(of: scenePhase) { _, newPhase in
            viewModel.setSceneActive(newPhase == .active)
        }
    }
}
