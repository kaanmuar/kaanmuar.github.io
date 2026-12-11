import SwiftUI

/// Split-Horizon Entry — approved full-bleed proposed art + overlay controls/motion (#5092).
/// Resting pixels match `entry-06-split-horizon`; FX layers never filter the base image.
private enum SoftGate {
    static let cyan = Color(red: 0x22 / 255, green: 0xe5 / 255, blue: 0xff / 255)
    static let mint = Color(red: 0x28 / 255, green: 0xf5 / 255, blue: 0xb2 / 255)
    static let text = Color(red: 0xf2 / 255, green: 0xf7 / 255, blue: 0xff / 255)
    static let onMint = Color(red: 0x04 / 255, green: 0x10 / 255, blue: 0x14 / 255)
    static let bg = Color.black
}

private enum StandbyPick: String, CaseIterable, Identifiable {
    case pyramids = "Pyramids"
    case shield = "Shield"
    var id: String { rawValue }
}

private let FlawChips = ["Speed Trap", "SEO Leaks", "Trust Gaps", "UX Friction"]

/// Design canvas for the approved mock (720×1280).
private enum Canvas {
    static let w: CGFloat = 720
    static let h: CGFloat = 1280
}

struct EntryView: View {
    @State private var urlText = "https://"
    @State private var selectedChip: String? = "Speed Trap"
    @State private var standby: StandbyPick = .pyramids
    @State private var isRunning = false
    @State private var horizonPulse = false
    @State private var chipFlash: String?
    @State private var standbyPulse = false
    @State private var scanY: CGFloat = 420 / Canvas.h
    @State private var ctaSweep = false
    @FocusState private var urlFocused: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let onRun: (ReviewDraft) -> Void
    var onOpenAccount: (() -> Void)? = nil

    private var hasSpecimen: Bool {
        let t = urlText.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.count > "https://".count && t != "https://"
    }

    private var showsTypedURL: Bool {
        urlFocused || hasSpecimen
    }

    var body: some View {
        GeometryReader { geo in
            let sx = geo.size.width / Canvas.w
            let sy = geo.size.height / Canvas.h

            ZStack {
                SoftGate.bg.ignoresSafeArea()

                // Base: approved proposed raster (never animated)
                fullBleedArt
                    .frame(width: geo.size.width, height: geo.size.height)
                    .clipped()
                    .allowsHitTesting(false)

                // Motion overlays (opacity only)
                motionFX(size: geo.size)
                    .allowsHitTesting(false)

                // Hit targets + interactive field
                interactiveLayer(sx: sx, sy: sy)
            }
            .preferredColorScheme(.dark)
            .toolbar(.hidden, for: .navigationBar)
            .onAppear {
                if !reduceMotion {
                    withAnimation(.easeInOut(duration: 1.4).repeatForever(autoreverses: true)) {
                        horizonPulse = true
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                    urlFocused = true
                }
            }
            .onChange(of: isRunning) { _, running in
                guard running else { return }
                if !reduceMotion {
                    scanY = 420 / Canvas.h
                    ctaSweep = true
                    withAnimation(.linear(duration: 0.9).repeatCount(2, autoreverses: false)) {
                        scanY = 740 / Canvas.h
                    }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.28) {
                        ctaSweep = false
                    }
                }
            }
        }
        .ignoresSafeArea()
    }

    @ViewBuilder
    private var fullBleedArt: some View {
        if UIImage(named: "EntrySplitHorizonFull") != nil {
            Image("EntrySplitHorizonFull")
                .resizable()
                .scaledToFill()
        } else if UIImage(named: "EntryStageSplitHorizon") != nil {
            // Fallback if full asset missing from target
            Image("EntryStageSplitHorizon")
                .resizable()
                .scaledToFill()
        } else {
            SoftGate.bg
            Text("Missing EntrySplitHorizonFull in app target")
                .foregroundStyle(.white.opacity(0.6))
                .font(.caption)
        }
    }

    private func motionFX(size: CGSize) -> some View {
        ZStack {
            // Horizon calibration pulse
            RadialGradient(
                colors: [
                    SoftGate.cyan.opacity(reduceMotion ? 0 : (horizonPulse ? 0.12 : 0.04)),
                    .clear,
                ],
                center: UnitPoint(x: 0.5, y: 0.43),
                startRadius: 8,
                endRadius: size.width * 0.42,
            )
            .blendMode(.plusLighter)

            if standbyPulse && !reduceMotion {
                Circle()
                    .fill(
                        RadialGradient(
                            colors: [SoftGate.cyan.opacity(0.25), .clear],
                            center: .center,
                            startRadius: 4,
                            endRadius: 90,
                        ),
                    )
                    .frame(width: 180, height: 180)
                    .position(x: size.width * 0.5, y: size.height * (300 / Canvas.h))
                    .transition(.opacity)
            }

            if isRunning {
                LinearGradient(
                    colors: [.clear, SoftGate.mint.opacity(0.85), SoftGate.cyan.opacity(0.45), .clear],
                    startPoint: .leading,
                    endPoint: .trailing,
                )
                .frame(height: 3)
                .shadow(color: SoftGate.mint.opacity(0.55), radius: 8)
                .offset(y: size.height * scanY - size.height / 2)

                // Kick wash (overlay only)
                SoftGate.cyan.opacity(0.06)
                    .transition(.opacity)
            }

            if ctaSweep && !reduceMotion {
                let cta = rect(48, 1060, 624, 80, in: size)
                RoundedRectangle(cornerRadius: 12)
                    .fill(
                        LinearGradient(
                            colors: [.clear, .white.opacity(0.28), .clear],
                            startPoint: .leading,
                            endPoint: .trailing,
                        ),
                    )
                    .frame(width: cta.width, height: cta.height)
                    .position(x: cta.midX, y: cta.midY)
            }
        }
        .frame(width: size.width, height: size.height)
    }

    private func interactiveLayer(sx: CGFloat, sy: CGFloat) -> some View {
        ZStack(alignment: .topLeading) {
            hit(520, 48, 160, 36, sx: sx, sy: sy) {
                onOpenAccount?()
            }
            hit(210, 175, 120, 48, sx: sx, sy: sy) {
                pulseStandby(.pyramids)
            }
            hit(340, 175, 100, 48, sx: sx, sy: sy) {
                pulseStandby(.shield)
            }

            // Specimen URL — transparent until typing/focus with content
            urlField(sx: sx, sy: sy)

            ForEach(Array(zip(FlawChips, [CGFloat(48), 210, 365, 520])), id: \.0) { chip, x in
                hit(x, 970, 150, 56, sx: sx, sy: sy) {
                    flashChip(chip)
                }
                if chipFlash == chip && !reduceMotion {
                    Capsule()
                        .fill(SoftGate.mint.opacity(0.35))
                        .frame(width: 150 * sx, height: 56 * sy)
                        .position(x: (x + 75) * sx, y: (970 + 28) * sy)
                        .allowsHitTesting(false)
                }
            }

            hit(48, 1060, 624, 80, sx: sx, sy: sy) {
                runTapped()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func urlField(sx: CGFloat, sy: CGFloat) -> some View {
        let frame = CGRect(x: 48 * sx, y: 860 * sy, width: 624 * sx, height: 64 * sy)
        return TextField("", text: $urlText)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .keyboardType(.URL)
            .textContentType(.URL)
            .focused($urlFocused)
            .font(.system(size: 18 * min(sx, sy), design: .monospaced))
            .foregroundStyle(showsTypedURL && hasSpecimen ? SoftGate.text : .clear)
            .tint(SoftGate.cyan)
            .padding(.horizontal, 12 * sx)
            .frame(width: frame.width, height: frame.height, alignment: .leading)
            .background {
                if showsTypedURL && hasSpecimen {
                    RoundedRectangle(cornerRadius: 10)
                        .fill(SoftGate.bg.opacity(0.92))
                        .overlay(
                            RoundedRectangle(cornerRadius: 10)
                                .strokeBorder(SoftGate.cyan.opacity(0.55), lineWidth: 1),
                        )
                } else if urlFocused {
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(SoftGate.cyan.opacity(0.45), lineWidth: 1.5)
                        .shadow(color: SoftGate.cyan.opacity(0.25), radius: 10)
                }
            }
            .position(x: frame.midX, y: frame.midY)
    }

    private func hit(
        _ x: CGFloat,
        _ y: CGFloat,
        _ w: CGFloat,
        _ h: CGFloat,
        sx: CGFloat,
        sy: CGFloat,
        action: @escaping () -> Void,
    ) -> some View {
        Button(action: action) {
            Color.clear
                .frame(width: w * sx, height: h * sy)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .position(x: (x + w / 2) * sx, y: (y + h / 2) * sy)
    }

    private func rect(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, in size: CGSize) -> CGRect {
        let sx = size.width / Canvas.w
        let sy = size.height / Canvas.h
        return CGRect(x: x * sx, y: y * sy, width: w * sx, height: h * sy)
    }

    private func pulseStandby(_ pick: StandbyPick) {
        standby = pick
        guard !reduceMotion else { return }
        standbyPulse = false
        withAnimation(.easeOut(duration: 0.42)) {
            standbyPulse = true
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) {
            standbyPulse = false
        }
    }

    private func flashChip(_ chip: String) {
        let on = selectedChip == chip
        selectedChip = on ? nil : chip
        guard !reduceMotion else { return }
        chipFlash = chip
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
            if chipFlash == chip { chipFlash = nil }
        }
    }

    private func runTapped() {
        let trimmed = urlText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard hasSpecimen, !isRunning else {
            urlFocused = true
            return
        }
        isRunning = true
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        Task {
            let proceed: Bool
            do {
                _ = try await ReviewApi.preview(url: trimmed)
                proceed = true
            } catch {
                proceed = ReviewApi.useMock
            }
            try? await Task.sleep(nanoseconds: reduceMotion ? 200_000_000 : 900_000_000)
            await MainActor.run {
                isRunning = false
                guard proceed else { return }
                onRun(ReviewDraft(inputURL: trimmed, normalizedURL: Self.normalizeURL(trimmed)))
            }
        }
    }

    private static func normalizeURL(_ raw: String) -> URL? {
        var candidate = raw
        if !candidate.contains("://") {
            candidate = "https://\(candidate)"
        }
        guard var components = URLComponents(string: candidate),
              let host = components.host, !host.isEmpty else {
            return nil
        }
        if components.scheme == nil {
            components.scheme = "https"
        }
        return components.url
    }
}

#Preview {
    NavigationStack {
        EntryView { _ in }
    }
}
