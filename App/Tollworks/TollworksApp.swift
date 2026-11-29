import Content
import GameCore
import SwiftUI

@main
struct TollworksApp: App {
    private let bootstrapResult: Result<ContentDB, Error>

    init() {
        if let contentURL = Bundle.main.url(forResource: "content", withExtension: nil) {
            self.bootstrapResult = Result { try ContentLoader.load(from: contentURL) }
        } else {
            self.bootstrapResult = .failure(
                ContentLoadError.unreadableFile(
                    file: "content",
                    underlying: "Missing content folder in app bundle"
                )
            )
        }
    }

    var body: some Scene {
        WindowGroup {
            ContentView(bootstrapResult: bootstrapResult)
                .preferredColorScheme(.dark)
        }
    }
}
