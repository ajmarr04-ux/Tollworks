import Content
import Foundation

struct CLIOptions {
    var contentPath: String = "content"
    var policy: PolicyKind = .active
    var seed: UInt64 = 42
    var ticks: UInt64 = 3_600
    var outCSVPath: String?
}

func parseArgs(_ args: [String]) -> CLIOptions {
    var options = CLIOptions()
    var index = 1
    while index < args.count {
        let arg = args[index]
        let nextValue: String? = (index + 1 < args.count) ? args[index + 1] : nil
        switch arg {
        case "--content":
            if let value = nextValue {
                options.contentPath = value
                index += 2
                continue
            }
        case "--policy":
            if let value = nextValue, let parsed = PolicyKind(rawValue: value) {
                options.policy = parsed
                index += 2
                continue
            }
        case "--seed":
            if let value = nextValue, let parsed = UInt64(value) {
                options.seed = parsed
                index += 2
                continue
            }
        case "--ticks":
            if let value = nextValue, let parsed = UInt64(value) {
                options.ticks = parsed
                index += 2
                continue
            }
        case "--out-csv":
            if let value = nextValue {
                options.outCSVPath = value
                index += 2
                continue
            }
        default:
            break
        }
        index += 1
    }
    return options
}

let options = parseArgs(CommandLine.arguments)
let contentURL = URL(fileURLWithPath: options.contentPath, isDirectory: true)

do {
    let content = try ContentLoader.load(from: contentURL)
    let summary = try BotRunner.run(
        content: content,
        policyKind: options.policy,
        seed: options.seed,
        ticks: options.ticks
    )
    let csv = "\(BotSummary.csvHeader)\n\(summary.csvRow)\n"
    if let outPath = options.outCSVPath {
        try csv.write(toFile: outPath, atomically: true, encoding: .utf8)
    } else {
        print(csv, terminator: "")
    }
} catch {
    let message = "BalanceBot error: \(error.localizedDescription)\n"
    if let data = message.data(using: .utf8) {
        try? FileHandle.standardError.write(contentsOf: data)
    }
    exit(1)
}
