import AVFoundation
import Content
import Foundation
import GameCore
import os

private enum SampleID: Hashable, Sendable {
    case greatBell(Pitch)
    case secondaryBell(Pitch)
    case ping(Pitch)
    case strikerTick
    case chuteChime

    var filename: String {
        switch self {
        case .greatBell(let pitch):
            return "bell_great_\(Self.noteSuffix(for: pitch))"
        case .secondaryBell(let pitch):
            return "bell_secondary_\(Self.noteSuffix(for: pitch))"
        case .ping(let pitch):
            return "ping_\(Self.noteSuffix(for: pitch))"
        case .strikerTick:
            return "striker_tick"
        case .chuteChime:
            return "chute_chime"
        }
    }

    static var allSamples: [SampleID] {
        var list: [SampleID] = []
        for pitch in Pitch.allCases {
            list.append(.greatBell(pitch))
            list.append(.secondaryBell(pitch))
            list.append(.ping(pitch))
        }
        list.append(.strikerTick)
        list.append(.chuteChime)
        return list
    }

    private static func noteSuffix(for pitch: Pitch) -> String {
        switch pitch {
        case .quartz: return "c"
        case .amber: return "d"
        case .cobalt: return "e"
        case .verdigris: return "g"
        case .violet: return "a"
        }
    }
}

private struct VoiceSlot {
    let node: AVAudioPlayerNode
    var isActive: Bool = false
    var currentGain: Float = 0.0
    var generation: UInt64 = 0
}

private struct PendingStrike {
    let pitch: Pitch
    let timestamp: TimeInterval
}

/// Low-latency 24-voice polyphonic audio engine with hall reverb (Spec Section 8).
final class AudioEngine: @unchecked Sendable {
    private static let voiceCount = 24
    private static let reverbWetDryMix: Float = 35.0
    private static let maxFracturesPerSecond = 12
    private static let fractureWindowSeconds: TimeInterval = 1.0
    private static let immediateStrikeDedupWindow: TimeInterval = 0.20
    private static let maxPendingStrikes = 8
    private static let minChuteInterval: TimeInterval = 0.12
    private static let defaultSampleRate: Double = 44_100.0

    private let queue = DispatchQueue(label: "com.tollworks.audio", qos: .userInteractive)
    private let enabledLock = OSAllocatedUnfairLock(initialState: true)
    private let engine = AVAudioEngine()
    private let subMixer = AVAudioMixerNode()
    private let reverb = AVAudioUnitReverb()

    private var voices: [VoiceSlot] = []
    private var buffers: [SampleID: AVAudioPCMBuffer] = [:]
    private var isGraphConfigured = false
    private var shouldBeRunning = false
    private var lastStruckPitch: Pitch = .quartz
    private var pendingStrikes: [PendingStrike] = []
    private var fractureTimestamps: [TimeInterval] = []
    private var lastChuteChimeTime: TimeInterval = -.infinity
    private var notificationTokens: [NSObjectProtocol] = []

    var isEnabled: Bool {
        get { enabledLock.withLock { $0 } }
        set {
            enabledLock.withLock { $0 = newValue }
            queue.async { [weak self] in
                self?.applyEnabledState(newValue)
            }
        }
    }

    init(bundle: Bundle = .main) {
        let sampleURLs = Self.resolveSampleURLs(in: bundle)
        installObservers()
        queue.async { [weak self] in
            self?.setupAudioSystem(sampleURLs: sampleURLs)
        }
    }

    deinit {
        for token in notificationTokens {
            NotificationCenter.default.removeObserver(token)
        }
    }

    func start() {
        queue.async { [weak self] in
            guard let self else { return }
            self.shouldBeRunning = true
            self.startEngineIfNeeded()
        }
    }

    func stop() {
        queue.async { [weak self] in
            guard let self else { return }
            self.shouldBeRunning = false
            self.stopAllVoices()
            if self.engine.isRunning {
                self.engine.pause()
            }
        }
    }

    func playStrikeImmediately(pitch: Pitch, amplitude: Double) {
        guard isEnabled else { return }
        let now = ProcessInfo.processInfo.systemUptime
        queue.async { [weak self] in
            guard let self, self.isEnabled else { return }
            self.prunePendingStrikes(now: now)
            if self.pendingStrikes.count >= Self.maxPendingStrikes {
                self.pendingStrikes.removeFirst()
            }
            self.pendingStrikes.append(PendingStrike(pitch: pitch, timestamp: now))
            self.lastStruckPitch = pitch
            let gain = Self.loudnessGain(forAmplitude: amplitude)
            self.play(sample: .greatBell(pitch), gain: gain)
        }
    }

    func handle(event: GameEvent, currentTick: UInt64) {
        _ = currentTick
        guard isEnabled else { return }
        let now = ProcessInfo.processInfo.systemUptime
        queue.async { [weak self] in
            self?.dispatchEvent(event, now: now)
        }
    }

    /// Spec Section 8 logarithmic loudness curve clamped to `[0.1, 1.0]`.
    static func loudnessGain(forAmplitude amplitude: Double) -> Float {
        guard !amplitude.isNaN, amplitude != -.infinity else { return 0.1 }
        if amplitude == .infinity { return 1.0 }
        let safeAmplitude = max(amplitude, 1e-6)
        let raw = 0.25 + 0.15 * log10(safeAmplitude / 10.0)
        return raw.isFinite ? Float(min(max(raw, 0.1), 1.0)) : 0.1
    }

    private static func resolveSampleURLs(in bundle: Bundle) -> [SampleID: URL] {
        var urls: [SampleID: URL] = [:]
        for sample in SampleID.allSamples {
            let name = sample.filename
            let url = bundle.url(forResource: name, withExtension: "wav", subdirectory: "Audio")
                ?? bundle.url(forResource: name, withExtension: "wav")
            if let url {
                urls[sample] = url
            }
        }
        return urls
    }

    private func installObservers() {
        let center = NotificationCenter.default
        let interruptionToken = center.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: nil
        ) { [weak self] notification in
            guard let self else { return }
            let typeRaw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            let optionsRaw = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt
            self.queue.async { [weak self] in
                self?.handleInterruption(typeRaw: typeRaw, optionsRaw: optionsRaw)
            }
        }
        let configToken = center.addObserver(
            forName: .AVAudioEngineConfigurationChange,
            object: engine,
            queue: nil
        ) { [weak self] _ in
            guard let self else { return }
            self.queue.async { [weak self] in
                self?.handleConfigurationChange()
            }
        }
        notificationTokens = [interruptionToken, configToken]
    }

    private func setupAudioSystem(sampleURLs: [SampleID: URL]) {
        configureAudioSession()
        loadBuffers(from: sampleURLs)
        configureAudioGraph()
        if shouldBeRunning {
            startEngineIfNeeded()
        }
    }

    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)
        } catch {
            // Audio session may fail on simulator or restricted audio states; fail softly.
        }
    }

    private func loadBuffers(from sampleURLs: [SampleID: URL]) {
        for (sample, url) in sampleURLs {
            if let buffer = readBuffer(from: url) {
                buffers[sample] = buffer
            }
        }
    }

    private func readBuffer(from url: URL) -> AVAudioPCMBuffer? {
        do {
            let file = try AVAudioFile(forReading: url)
            guard let frameCount = AVAudioFrameCount(exactly: file.length),
                  frameCount > 0,
                  let buffer = AVAudioPCMBuffer(
                      pcmFormat: file.processingFormat,
                      frameCapacity: frameCount
                  ) else {
                return nil
            }
            try file.read(into: buffer)
            return buffer
        } catch {
            return nil
        }
    }

    private func configureAudioGraph() {
        guard !isGraphConfigured else { return }

        let monoFormat = buffers.values.first?.format
            ?? AVAudioFormat(standardFormatWithSampleRate: Self.defaultSampleRate, channels: 1)

        engine.attach(subMixer)
        engine.attach(reverb)
        reverb.loadFactoryPreset(.largeHall)
        reverb.wetDryMix = Self.reverbWetDryMix

        voices = (0..<Self.voiceCount).map { _ in
            let node = AVAudioPlayerNode()
            engine.attach(node)
            engine.connect(node, to: subMixer, format: monoFormat)
            return VoiceSlot(node: node)
        }

        engine.connect(subMixer, to: reverb, format: nil)
        engine.connect(reverb, to: engine.mainMixerNode, format: nil)
        engine.mainMixerNode.outputVolume = isEnabled ? 1.0 : 0.0
        engine.prepare()
        isGraphConfigured = true
    }

    private func startEngineIfNeeded() {
        guard isGraphConfigured, isEnabled, !engine.isRunning else { return }
        do {
            try engine.start()
        } catch {
            // Leave stopped; next playback or configuration change will retry.
        }
    }

    private func applyEnabledState(_ enabled: Bool) {
        engine.mainMixerNode.outputVolume = enabled ? 1.0 : 0.0
        if enabled {
            if shouldBeRunning {
                startEngineIfNeeded()
            }
        } else {
            stopAllVoices()
        }
    }

    private func stopAllVoices() {
        for index in voices.indices {
            voices[index].node.stop()
            voices[index].isActive = false
            voices[index].currentGain = 0.0
            voices[index].generation &+= 1
        }
    }

    private func dispatchEvent(_ event: GameEvent, now: TimeInterval) {
        guard isEnabled else { return }
        switch event {
        case .waveSpawned(let wave):
            handleWaveSpawned(wave, now: now)
        case .crystalFractured(_, let pitch, _, let k):
            handleCrystalFractured(pitch: pitch, k: k, now: now)
        case .beat:
            play(sample: .strikerTick, gain: 0.28)
        case .trueStrike:
            play(sample: .secondaryBell(lastStruckPitch), gain: 0.55)
        case .shardsBanked(_, let amount):
            handleShardsBanked(amount: amount, now: now)
        default:
            break
        }
    }

    private func handleWaveSpawned(_ wave: Wave, now: TimeInterval) {
        switch wave.sourceKind {
        case .bell:
            prunePendingStrikes(now: now)
            if let matchIndex = pendingStrikes.firstIndex(where: { $0.pitch == wave.pitch }) {
                pendingStrikes.remove(at: matchIndex)
                return
            }
            lastStruckPitch = wave.pitch
            play(sample: .greatBell(wave.pitch), gain: Self.loudnessGain(forAmplitude: wave.a0))
        case .secondaryBell:
            play(sample: .secondaryBell(wave.pitch), gain: Self.loudnessGain(forAmplitude: wave.a0))
        default:
            break
        }
    }

    private func handleCrystalFractured(pitch: Pitch, k: Int, now: TimeInterval) {
        fractureTimestamps.removeAll { now - $0 > Self.fractureWindowSeconds }
        guard fractureTimestamps.count < Self.maxFracturesPerSecond else { return }
        fractureTimestamps.append(now)
        let comboBoost = 0.12 * Double(max(k, 1) - 1)
        let gain = Float(min(0.45 + comboBoost, 0.95))
        play(sample: .ping(pitch), gain: gain)
    }

    private func handleShardsBanked(amount: Double, now: TimeInterval) {
        guard now - lastChuteChimeTime >= Self.minChuteInterval else { return }
        lastChuteChimeTime = now
        let gain: Float
        if amount.isNaN || amount <= 0.0 {
            gain = 0.18
        } else if amount == .infinity {
            gain = 0.45
        } else {
            let raw = 0.18 + 0.08 * log10(max(amount, 1.0))
            gain = raw.isFinite ? Float(min(max(raw, 0.18), 0.45)) : 0.18
        }
        play(sample: .chuteChime, gain: gain)
    }

    private func prunePendingStrikes(now: TimeInterval) {
        pendingStrikes.removeAll { now - $0.timestamp > Self.immediateStrikeDedupWindow }
    }

    private func play(sample: SampleID, gain: Float) {
        guard gain.isFinite, isGraphConfigured, isEnabled, let buffer = buffers[sample] else { return }
        let safeGain = min(max(gain, 0.0), 1.0)
        if !engine.isRunning {
            startEngineIfNeeded()
        }
        guard engine.isRunning, let index = allocateVoiceIndex() else { return }

        if voices[index].isActive {
            voices[index].node.stop()
        }

        voices[index].generation &+= 1
        let token = voices[index].generation
        voices[index].isActive = true
        voices[index].currentGain = safeGain

        let node = voices[index].node
        node.volume = safeGain
        node.scheduleBuffer(
            buffer,
            at: nil,
            options: .interrupts,
            completionCallbackType: .dataPlayedBack
        ) { [weak self] _ in
            guard let self else { return }
            self.queue.async { [weak self] in
                self?.markVoiceIdle(index: index, token: token)
            }
        }
        node.play()
    }

    private func allocateVoiceIndex() -> Int? {
        guard !voices.isEmpty else { return nil }
        if let freeIndex = voices.firstIndex(where: { !$0.isActive }) {
            return freeIndex
        }
        var quietestIndex = 0
        for index in 1..<voices.count {
            let candidate = voices[index]
            let current = voices[quietestIndex]
            let isQuieter = candidate.currentGain < current.currentGain
            let isOlderTie = candidate.currentGain == current.currentGain
                && candidate.generation < current.generation
            if isQuieter || isOlderTie {
                quietestIndex = index
            }
        }
        return quietestIndex
    }

    private func markVoiceIdle(index: Int, token: UInt64) {
        guard voices.indices.contains(index), voices[index].generation == token else { return }
        voices[index].isActive = false
        voices[index].currentGain = 0.0
    }

    private func handleInterruption(typeRaw: UInt?, optionsRaw: UInt?) {
        guard let typeRaw,
              let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else {
            return
        }
        switch type {
        case .began:
            stopAllVoices()
        case .ended:
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsRaw ?? 0)
            if options.contains(.shouldResume), shouldBeRunning {
                configureAudioSession()
                startEngineIfNeeded()
            }
        @unknown default:
            break
        }
    }

    private func handleConfigurationChange() {
        stopAllVoices()
        if shouldBeRunning {
            startEngineIfNeeded()
        }
    }
}
