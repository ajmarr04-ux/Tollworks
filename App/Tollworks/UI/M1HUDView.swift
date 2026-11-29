import GameCore
import SwiftUI

/// Top safe-area HUD overlay: Quartz counter, sound/haptics toggles, and discovery caption.
struct M1TopHUDView: View {
    @Bindable var viewModel: GameViewModel

    private let quartzColor = Color(red: 237.0 / 255.0, green: 239.0 / 255.0, blue: 245.0 / 255.0)
    private let panelFill = Color(red: 14.0 / 255.0, green: 17.0 / 255.0, blue: 22.0 / 255.0).opacity(0.84)

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 10) {
                if viewModel.unlockedDiscoveries.contains("discovery.first_strike") {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(quartzColor)
                            .frame(width: 8, height: 8)
                        Text(viewModel.formattedQuartz)
                            .font(.headline.monospacedDigit())
                            .foregroundStyle(quartzColor)
                        if viewModel.miteCount > 0 {
                            Text("· \(viewModel.miteCount) Mites")
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(panelFill, in: Capsule())
                    .overlay(Capsule().stroke(quartzColor.opacity(0.2), lineWidth: 1))
                }

                Spacer()

                HStack(spacing: 8) {
                    Button {
                        viewModel.soundEnabled.toggle()
                    } label: {
                        Image(systemName: viewModel.soundEnabled ? "speaker.wave.2.fill" : "speaker.slash.fill")
                            .font(.subheadline)
                            .foregroundStyle(viewModel.soundEnabled ? quartzColor : .secondary)
                            .frame(width: 34, height: 34)
                            .background(panelFill, in: Circle())
                    }
                    .accessibilityLabel(viewModel.soundEnabled ? "Mute sound" : "Enable sound")

                    Button {
                        viewModel.hapticsEnabled.toggle()
                    } label: {
                        Image(
                            systemName: viewModel.hapticsEnabled
                                ? "iphone.radiowaves.left.and.right"
                                : "iphone.slash"
                        )
                        .font(.subheadline)
                        .foregroundStyle(viewModel.hapticsEnabled ? quartzColor : .secondary)
                        .frame(width: 34, height: 34)
                        .background(panelFill, in: Circle())
                    }
                    .accessibilityLabel(viewModel.hapticsEnabled ? "Disable haptics" : "Enable haptics")
                }
            }

            if viewModel.showSoundHint {
                Text("Best with sound · Tap the bell")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else if let captionKey = viewModel.activeDiscoveryCaptionKey {
                Text(LocalizedStringKey(captionKey))
                    .font(.footnote.italic())
                    .foregroundStyle(quartzColor.opacity(0.85))
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 8)
    }
}

/// Docked bottom quick-upgrade strip kept outside the cavern tap area for M1 playtesting.
struct M1QuickUpgradeBar: View {
    @Bindable var viewModel: GameViewModel

    private let quartzColor = Color(red: 237.0 / 255.0, green: 239.0 / 255.0, blue: 245.0 / 255.0)
    private let barFill = Color(red: 14.0 / 255.0, green: 17.0 / 255.0, blue: 22.0 / 255.0)
    private let cardFill = Color(red: 26.0 / 255.0, green: 32.0 / 255.0, blue: 41.0 / 255.0)

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(viewModel.visibleUpgrades) { item in
                    Button {
                        viewModel.buyUpgrade(id: item.id)
                    } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 4) {
                                Text(item.title)
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(quartzColor)
                                    .lineLimit(1)
                                Spacer(minLength: 4)
                                Text("\(item.level)/\(item.maxLevel)")
                                    .font(.caption2.monospacedDigit())
                                    .foregroundStyle(.secondary)
                            }
                            if item.isMaxed {
                                Text("MAX")
                                    .font(.caption2.weight(.bold))
                                    .foregroundStyle(.secondary)
                            } else {
                                Text("\(TollworksNumberFormat.format(item.nextCost)) Q")
                                    .font(.caption2.monospacedDigit().weight(.medium))
                                    .foregroundStyle(item.isAffordable ? quartzColor : .secondary)
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .frame(minWidth: 118)
                        .background(
                            item.isAffordable ? quartzColor.opacity(0.18) : cardFill,
                            in: RoundedRectangle(cornerRadius: 10, style: .continuous)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .stroke(
                                    item.isAffordable ? quartzColor.opacity(0.75) : quartzColor.opacity(0.18),
                                    lineWidth: 1
                                )
                        )
                    }
                    .buttonStyle(.plain)
                    .disabled(!item.isAffordable)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
        }
        .background(barFill)
    }
}
