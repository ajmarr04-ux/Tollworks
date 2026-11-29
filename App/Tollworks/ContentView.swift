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
                VStack(spacing: 12) {
                    Text("app.title")
                        .font(.title2.weight(.medium))
                        .foregroundStyle(Color(red: 237.0 / 255.0, green: 239.0 / 255.0, blue: 245.0 / 255.0))
                    Text("discovery.first_strike.caption")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                    Text("\(content.chambers.count) chambers · \(content.upgrades.count) upgrades loaded")
                        .font(.caption2.monospaced())
                        .foregroundStyle(.tertiary)
                }
                .padding()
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
