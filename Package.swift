// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "TollworksCore",
    platforms: [
        .iOS(.v17),
        .macOS(.v14)
    ],
    products: [
        .library(name: "Content", targets: ["Content"]),
        .library(name: "GameCore", targets: ["GameCore"]),
        .executable(name: "BalanceBot", targets: ["BalanceBot"])
    ],
    targets: [
        .target(
            name: "Content",
            dependencies: [],
            path: "Sources/Content"
        ),
        .target(
            name: "GameCore",
            dependencies: ["Content"],
            path: "Sources/GameCore"
        ),
        .executableTarget(
            name: "BalanceBot",
            dependencies: ["GameCore", "Content"],
            path: "Sources/BalanceBot"
        ),
        .testTarget(
            name: "ContentTests",
            dependencies: ["Content"],
            path: "Tests/ContentTests"
        ),
        .testTarget(
            name: "GameCoreTests",
            dependencies: ["GameCore", "Content"],
            path: "Tests/GameCoreTests"
        ),
        .testTarget(
            name: "BalanceBotTests",
            dependencies: ["BalanceBot", "GameCore", "Content"],
            path: "Tests/BalanceBotTests"
        )
    ]
)
