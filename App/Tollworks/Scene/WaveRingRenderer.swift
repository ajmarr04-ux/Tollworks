import Content
import Foundation
import GameCore
import SpriteKit

/// Manages the single full-screen `SKShader` quad rendering up to 64 active wave rings.
@MainActor
final class WaveRingRenderer {
    static let maxRenderedWaves = 64
    private static let textureWidth = 64
    private static let textureHeight = 3
    private static let maxRadiusEncoding: Double = 2400.0

    let node: SKSpriteNode

    private let worldSize: CGSize
    private let waveCountUniform: SKUniform
    private let waveDataUniform: SKUniform
    private var pixelBuffer: [UInt8]

    init(worldSize: CGSize, bundle: Bundle = .main) {
        self.worldSize = worldSize
        self.pixelBuffer = Array(repeating: 0, count: Self.textureWidth * Self.textureHeight * 4)

        let initialTexture = Self.makeTexture(from: pixelBuffer)
        self.waveCountUniform = SKUniform(name: "u_wave_count", float: 0.0)
        self.waveDataUniform = SKUniform(name: "u_wave_data", texture: initialTexture)
        let worldSizeUniform = SKUniform(
            name: "u_world_size",
            vectorFloat2: vector_float2(Float(worldSize.width), Float(worldSize.height))
        )

        let shader = Self.loadShader(bundle: bundle)
        shader.uniforms = [waveCountUniform, waveDataUniform, worldSizeUniform]

        let sprite = SKSpriteNode(color: .clear, size: worldSize)
        sprite.anchorPoint = .zero
        sprite.position = .zero
        sprite.blendMode = .add
        sprite.shader = shader
        sprite.zPosition = 20
        self.node = sprite
    }

    /// Updates the GPU wave-ring data texture with interpolated radii and amplitudes.
    func update(waves: [Wave], currentTick: UInt64, interpolationFraction: Double) {
        let count = min(waves.count, Self.maxRenderedWaves)
        waveCountUniform.floatValue = Float(count)

        guard count > 0 else { return }

        let rowStride = Self.textureWidth * 4
        let effectiveTick = Double(currentTick) + interpolationFraction
        let worldW = max(Double(worldSize.width), 1.0)
        let worldH = max(Double(worldSize.height), 1.0)

        for index in 0..<count {
            let wave = waves[index]
            let age = max(0.0, (effectiveTick - Double(wave.birthTick)) * Simulation.fixedDeltaTime)
            let radius = wave.radius(atAge: age)
            let amplitude = wave.amplitude(atAge: age)

            let originXNorm = clamp01(wave.origin.x / worldW)
            let originYNorm = clamp01(wave.origin.y / worldH)
            let radiusNorm = clamp01(radius / Self.maxRadiusEncoding)

            let (oxHi, oxLo) = encode16(originXNorm)
            let (oyHi, oyLo) = encode16(originYNorm)
            let (radHi, radLo) = encode16(radiusNorm)

            // Spec Section 8: width 1.5..5.0 px by A(t), alpha = (A(t)/a0) * 0.8
            let widthPx = min(max(1.5 + 1.2 * log10(max(amplitude, 1.0)), 1.5), 5.0)
            let widthNorm = clamp01((widthPx - 1.5) / 3.5)
            let alphaRatio = wave.a0 > 0.0 ? clamp01((amplitude / wave.a0) * 0.8) : 0.0

            let (colorR, colorG, colorB) = CavernVisualPalette.rgbBytes(for: wave.pitch)

            let colOffset = index * 4
            // Row 0: originX (16-bit), originY (16-bit)
            pixelBuffer[colOffset] = oxHi
            pixelBuffer[colOffset + 1] = oxLo
            pixelBuffer[colOffset + 2] = oyHi
            pixelBuffer[colOffset + 3] = oyLo

            // Row 1: radius (16-bit), widthNorm, alpha
            let row1 = rowStride + colOffset
            pixelBuffer[row1] = radHi
            pixelBuffer[row1 + 1] = radLo
            pixelBuffer[row1 + 2] = UInt8(widthNorm * 255.0 + 0.5)
            pixelBuffer[row1 + 3] = UInt8(alphaRatio * 255.0 + 0.5)

            // Row 2: pitch RGB
            let row2 = rowStride * 2 + colOffset
            pixelBuffer[row2] = colorR
            pixelBuffer[row2 + 1] = colorG
            pixelBuffer[row2 + 2] = colorB
            pixelBuffer[row2 + 3] = 255
        }

        waveDataUniform.textureValue = Self.makeTexture(from: pixelBuffer)
    }

    private func encode16(_ normalized: Double) -> (UInt8, UInt8) {
        let quantized = UInt16(min(max(normalized * 65535.0 + 0.5, 0.0), 65535.0))
        return (UInt8(quantized >> 8), UInt8(quantized & 0xFF))
    }

    private func clamp01(_ value: Double) -> Double {
        guard value.isFinite else { return 0.0 }
        return min(max(value, 0.0), 1.0)
    }

    private static func makeTexture(from bytes: [UInt8]) -> SKTexture {
        let data = Data(bytes)
        let texture = SKTexture(
            data: data,
            size: CGSize(width: textureWidth, height: textureHeight),
            flipped: false
        )
        texture.filteringMode = .nearest
        texture.usesMipmaps = false
        return texture
    }

    private static func loadShader(bundle: Bundle) -> SKShader {
        if let url = bundle.url(forResource: "WaveRingShader", withExtension: "fsh"),
           let source = try? String(contentsOf: url, encoding: .utf8) {
            return SKShader(source: source)
        }
        return SKShader(fileNamed: "WaveRingShader.fsh")
    }
}
