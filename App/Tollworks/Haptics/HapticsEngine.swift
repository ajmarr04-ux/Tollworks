import CoreHaptics
import Foundation
import GameCore
import os

/// CoreHaptics tactile feedback engine with 30 events/s throttle (Spec Section 8).
final class HapticsEngine: @unchecked Sendable {
    private static let maxEventsPerSecond = 30
    private static let throttleWindowSeconds: TimeInterval = 1.0
    private static let immediateStrikeDedupWindow: TimeInterval = 0.20
    private static let trueStrikeSecondTickDelay: TimeInterval = 0.04
    private static let maxPendingStrikes = 8

    private let queue = DispatchQueue(label: "com.tollworks.haptics", qos: .userInteractive)
    private let enabledLock = OSAllocatedUnfairLock(initialState: true)
    private let supportsHaptics: Bool

    private var engine: CHHapticEngine?
    private var isEngineRunning = false
    private var eventTimestamps: [TimeInterval] = []
    private var pendingImmediateStrikes: [TimeInterval] = []
    private var lastImmediateStrikeTime: TimeInterval = -.infinity

    var isEnabled: Bool {
        get { enabledLock.withLock { $0 } }
        set {
            enabledLock.withLock { $0 = newValue }
            if newValue {
                restartIfNeeded()
            }
        }
    }

    init() {
        let supported = CHHapticEngine.capabilitiesForHardware().supportsHaptics
        self.supportsHaptics = supported
        guard supported else { return }
        queue.async { [weak self] in
            self?.configureAndWarmEngine()
        }
    }

    func restartIfNeeded() {
        guard supportsHaptics, isEnabled else { return }
        queue.async { [weak self] in
            self?.startEngineIfNeeded()
        }
    }

    func playStrikeImmediately(amplitude: Double) {
        guard supportsHaptics, isEnabled else { return }
        let now = ProcessInfo.processInfo.systemUptime
        queue.async { [weak self] in
            guard let self, self.isEnabled else { return }
            self.prunePendingStrikes(now: now)
            if self.pendingImmediateStrikes.count >= Self.maxPendingStrikes {
                self.pendingImmediateStrikes.removeFirst()
            }
            self.pendingImmediateStrikes.append(now)
            self.lastImmediateStrikeTime = now
            let intensity = Self.strikeIntensity(forAmplitude: amplitude)
            self.playTransients([
                Self.makeTransient(intensity: intensity, sharpness: 0.6, relativeTime: 0.0),
            ], now: now)
        }
    }

    func handle(event: GameEvent) {
        guard supportsHaptics, isEnabled else { return }
        let now = ProcessInfo.processInfo.systemUptime
        queue.async { [weak self] in
            self?.dispatchEvent(event, now: now)
        }
    }

    /// Player strike intensity in `[0.5, 1.0]` scaled by `log10(max(amplitude, 1.0))`.
    static func strikeIntensity(forAmplitude amplitude: Double) -> Float {
        guard !amplitude.isNaN else { return 0.5 }
        if amplitude == .infinity { return 1.0 }
        let raw = 0.5 + 0.15 * log10(max(amplitude, 1.0))
        return clampUnit(Float(raw), min: 0.5, max: 1.0)
    }

    private func configureAndWarmEngine() {
        do {
            let hapticEngine = try CHHapticEngine()
            hapticEngine.isAutoShutdownEnabled = false
            hapticEngine.resetHandler = { [weak self] in
                guard let self else { return }
                self.queue.async { [weak self] in
                    self?.handleEngineReset()
                }
            }
            hapticEngine.stoppedHandler = { [weak self] _ in
                guard let self else { return }
                self.queue.async { [weak self] in
                    self?.isEngineRunning = false
                }
            }
            self.engine = hapticEngine
            startEngineIfNeeded()
        } catch {
            self.engine = nil
            self.isEngineRunning = false
        }
    }

    private func handleEngineReset() {
        isEngineRunning = false
        if isEnabled {
            startEngineIfNeeded()
        }
    }

    private func startEngineIfNeeded() {
        guard supportsHaptics, isEnabled, let engine, !isEngineRunning else { return }
        do {
            try engine.start()
            isEngineRunning = true
        } catch {
            isEngineRunning = false
        }
    }

    private func dispatchEvent(_ event: GameEvent, now: TimeInterval) {
        guard isEnabled else { return }
        switch event {
        case .waveSpawned(let wave):
            handleWaveSpawned(wave, now: now)
        case .trueStrike:
            handleTrueStrike(now: now)
        case .beat:
            playTransients([
                Self.makeTransient(intensity: 0.15, sharpness: 0.9, relativeTime: 0.0),
            ], now: now)
        case .crystalFractured(_, _, _, let k):
            handleFracture(k: k, now: now)
        default:
            break
        }
    }

    private func handleWaveSpawned(_ wave: Wave, now: TimeInterval) {
        guard wave.sourceKind == .bell else { return }
        prunePendingStrikes(now: now)
        if !pendingImmediateStrikes.isEmpty {
            pendingImmediateStrikes.removeFirst()
        }
    }

    private func handleTrueStrike(now: TimeInterval) {
        let recentImmediateStrike = (now - lastImmediateStrikeTime) <= Self.immediateStrikeDedupWindow
        if recentImmediateStrike {
            playTransients([
                Self.makeTransient(
                    intensity: 1.0,
                    sharpness: 0.6,
                    relativeTime: Self.trueStrikeSecondTickDelay
                ),
            ], now: now)
        } else {
            playTransients([
                Self.makeTransient(intensity: 0.85, sharpness: 0.6, relativeTime: 0.0),
                Self.makeTransient(
                    intensity: 1.0,
                    sharpness: 0.6,
                    relativeTime: Self.trueStrikeSecondTickDelay
                ),
            ], now: now)
        }
    }

    private func handleFracture(k: Int, now: TimeInterval) {
        let intensity: Float
        let sharpness: Float
        if k >= 3 {
            intensity = 0.6
            sharpness = 0.3
        } else if k == 2 {
            intensity = 0.35
            sharpness = 0.35
        } else {
            intensity = 0.2
            sharpness = 0.4
        }
        playTransients([
            Self.makeTransient(intensity: intensity, sharpness: sharpness, relativeTime: 0.0),
        ], now: now)
    }

    private func prunePendingStrikes(now: TimeInterval) {
        pendingImmediateStrikes.removeAll { now - $0 > Self.immediateStrikeDedupWindow }
    }

    private func playTransients(_ events: [CHHapticEvent], now: TimeInterval) {
        guard supportsHaptics, isEnabled, !events.isEmpty else { return }
        eventTimestamps.removeAll { now - $0 > Self.throttleWindowSeconds }
        guard eventTimestamps.count + events.count <= Self.maxEventsPerSecond else { return }

        if !isEngineRunning {
            startEngineIfNeeded()
        }
        guard isEngineRunning, let engine else { return }

        for _ in events {
            eventTimestamps.append(now)
        }

        do {
            let pattern = try CHHapticPattern(events: events, parameters: [])
            let player = try engine.makePlayer(with: pattern)
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            isEngineRunning = false
        }
    }

    private static func makeTransient(
        intensity: Float,
        sharpness: Float,
        relativeTime: TimeInterval
    ) -> CHHapticEvent {
        let clampedIntensity = clampUnit(intensity, min: 0.0, max: 1.0)
        let clampedSharpness = clampUnit(sharpness, min: 0.0, max: 1.0)
        return CHHapticEvent(
            eventType: .hapticTransient,
            parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: clampedIntensity),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: clampedSharpness),
            ],
            relativeTime: relativeTime
        )
    }

    private static func clampUnit(_ value: Float, min lower: Float, max upper: Float) -> Float {
        guard !value.isNaN else { return lower }
        return Swift.min(Swift.max(value, lower), upper)
    }
}
