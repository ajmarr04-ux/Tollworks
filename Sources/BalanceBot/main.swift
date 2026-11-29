import Content
import Foundation

struct CLIOptions {
    var contentPath: String = "content"
    var policy: PolicyKind = .active
    var seed: UInt64 = 42
    var ticks: UInt64 = 3_600
    var outCSVPath: String?
}

func applyFlag(_ arg: String, value: String, to options: inout CLIOptions) -> Bool {
    switch arg {
    case "--content":
        options.contentPath = value
        return true
    case "--policy":
        guard let parsed = PolicyKind(rawValue: value) else { return false }
        options.policy = parsed
        return true
    case "--seed":
        guard let parsed = UInt64(value) else { return false }
        options.seed = parsed
        return true
    case "--ticks":
        guard let parsed = UInt64(value) else { return false }
        options.ticks = parsed
        return true
    case "--out-csv":
        options.outCSVPath = value
        return true
    default:
        return false
    }
}

func parseArgs(_ args: [String]) -> CLIOptions {
    var options = CLIOptions()
    var index = 1
    while index < args.count {
        if index + 1 < args.count, applyFlag(args[index], value: args[index + 1], to: &options) {
            index += 2
        } else {
            index += 1
        }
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
