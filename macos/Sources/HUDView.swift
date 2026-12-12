import AppKit
import SwiftUI

struct VisualEffectBackground: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.material = .hudWindow
        view.blendingMode = .behindWindow
        view.state = .active
        view.appearance = NSAppearance(named: .darkAqua)
        return view
    }
    func updateNSView(_ nsView: NSVisualEffectView, context: Context) {}
}

struct DengtaHUDView: View {
    @ObservedObject var store: DengtaStore

    var body: some View {
        ZStack {
            VisualEffectBackground()
                .overlay(Color(red: 0.05, green: 0.07, blue: 0.11).opacity(0.62))

            VStack(spacing: 0) {
                topBar
                Divider().background(Color.white.opacity(0.08))
                filterBar
                Divider().background(Color.white.opacity(0.07))
                listSection
                if let detail = store.selectedItem {
                    Divider().background(Color.white.opacity(0.08))
                    detailDrawer(for: detail)
                }
                Divider().background(Color.white.opacity(0.08))
                bottomBar
            }

            // Floating Toast Banner
            if let toast = store.toastMessage {
                VStack {
                    Spacer()
                    Text(toast)
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(
                            Capsule()
                                .fill(Color(red: 0.10, green: 0.45, blue: 0.95).opacity(0.95))
                                .shadow(color: .black.opacity(0.45), radius: 10, y: 4)
                        )
                        .padding(.bottom, 48)
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .frame(width: 740, height: 575)
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .stroke(
                    LinearGradient(
                        colors: [Color.cyan.opacity(0.42), Color.white.opacity(0.12), Color.white.opacity(0.06)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    lineWidth: 1.2
                )
        )
        .preferredColorScheme(.dark)
        .animation(.easeOut(duration: 0.16), value: store.toastMessage)
        .animation(.easeOut(duration: 0.14), value: store.selectedID)
        .animation(.easeOut(duration: 0.14), value: store.isRecordingHotkey)
    }

    // MARK: - Top Search & Hotkey Recorder Bar

    private var topBar: some View {
        HStack(spacing: 12) {
            HStack(spacing: 7) {
                Text("🏮")
                    .font(.system(size: 20))
                Text("灯塔")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundColor(.white)
            }

            // Spotlight-style search input
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundColor(.white.opacity(0.45))
                TextField("搜索 DeepSeek、SSL证书、域名、服务器...", text: $store.searchText)
                    .textFieldStyle(.plain)
                    .font(.system(size: 13.5))
                    .foregroundColor(.white)
                if !store.searchText.isEmpty {
                    Button {
                        store.searchText = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundColor(.white.opacity(0.4))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(Color.white.opacity(0.07))
            .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))

            // Mode toggle (LIVE / DEMO)
            Button {
                store.toggleMode()
            } label: {
                Text(store.isDemo ? "DEMO" : "LIVE")
                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                    .foregroundColor(store.isDemo ? Color.black : Color.white)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(store.isDemo ? Color.yellow.opacity(0.92) : Color.green.opacity(0.75))
                    .clipShape(Capsule())
            }
            .buttonStyle(.plain)
            .help("切换真实巡检 / 演示数据")

            // Customizable Global Hotkey Recorder Pill!
            Button {
                if store.isRecordingHotkey {
                    store.cancelRecordingHotkey()
                } else {
                    store.startRecordingHotkey()
                }
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: store.isRecordingHotkey ? "record.circle.fill" : "keyboard")
                        .font(.system(size: 11.5, weight: .semibold))
                    Text(store.isRecordingHotkey ? "按下新快捷键..." : store.hotkey.displaySymbols)
                        .font(.system(size: 12, weight: .bold, design: .monospaced))
                }
                .foregroundColor(.white)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(
                    store.isRecordingHotkey
                        ? Color.red.opacity(0.85)
                        : Color.cyan.opacity(0.22)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .stroke(store.isRecordingHotkey ? Color.red : Color.cyan.opacity(0.55), lineWidth: 1)
                )
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            .buttonStyle(.plain)
            .help("点击自定义全局呼出快捷键")

            // Refresh Button
            Button {
                store.refresh()
            } label: {
                Group {
                    if store.isLoading {
                        ProgressView()
                            .scaleEffect(0.6)
                            .frame(width: 18, height: 18)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(.white.opacity(0.85))
                    }
                }
                .frame(width: 28, height: 28)
                .background(Color.white.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            .buttonStyle(.plain)
            .help("刷新巡检 (⌘R)")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    // MARK: - Category Filter Tabs

    private var filterBar: some View {
        HStack(spacing: 6) {
            ForEach(CategoryFilter.allCases) { cat in
                let isActive = store.activeCategory == cat
                let count = store.countFor(cat)
                Button {
                    store.activeCategory = cat
                    store.selectedID = store.filteredItems.first?.id
                } label: {
                    HStack(spacing: 4) {
                        Text(cat.label)
                        Text("\(count)")
                            .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                            .opacity(0.75)
                    }
                    .font(.system(size: 12, weight: isActive ? .semibold : .medium))
                    .foregroundColor(isActive ? .white : .white.opacity(0.65))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(isActive ? Color.blue.opacity(0.78) : Color.white.opacity(0.05))
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }

            Spacer()

            Button {
                store.onlyAlerts.toggle()
                store.selectedID = store.filteredItems.first?.id
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 10.5))
                    Text("仅看告警")
                        .font(.system(size: 12, weight: .semibold))
                }
                .foregroundColor(store.onlyAlerts ? .white : Color.orange.opacity(0.9))
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(store.onlyAlerts ? Color.red.opacity(0.82) : Color.orange.opacity(0.14))
                .clipShape(Capsule())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    // MARK: - Main Scrollable List

    private var listSection: some View {
        Group {
            let items = store.filteredItems
            if items.isEmpty {
                VStack(spacing: 8) {
                    Spacer()
                    if store.isLoading {
                        ProgressView()
                            .scaleEffect(0.9)
                        Text("正在并发检测余额、证书与域名...")
                            .font(.system(size: 13))
                            .foregroundColor(.white.opacity(0.6))
                    } else {
                        Image(systemName: "checkmark.shield.fill")
                            .font(.system(size: 32))
                            .foregroundColor(.green.opacity(0.75))
                        Text(store.onlyAlerts ? "所有监控项状态良好，暂无告警" : "没有匹配的监控项")
                            .font(.system(size: 13.5, weight: .medium))
                            .foregroundColor(.white.opacity(0.65))
                    }
                    Spacer()
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(spacing: 4) {
                            ForEach(items) { item in
                                rowView(item, isSelected: item.id == store.selectedItem?.id)
                                    .id(item.id)
                                    .onTapGesture {
                                        store.selectedID = item.id
                                    }
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                    }
                    .onChange(of: store.selectedID) { _, newID in
                        if let id = newID {
                            withAnimation(.easeOut(duration: 0.12)) {
                                proxy.scrollTo(id, anchor: .center)
                            }
                        }
                    }
                }
            }
        }
    }

    private func rowView(_ item: CheckItem, isSelected: Bool) -> some View {
        let color = statusColor(item.status)
        return HStack(spacing: 10) {
            Circle()
                .fill(color)
                .frame(width: 8, height: 8)
                .shadow(color: color.opacity(0.7), radius: 4)

            Text(categoryLabel(item.category))
                .font(.system(size: 10.5, weight: .semibold))
                .foregroundColor(categoryColor(item.category))
                .frame(width: 52)
                .padding(.vertical, 3)
                .background(categoryColor(item.category).opacity(0.14))
                .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))

            VStack(alignment: .leading, spacing: 2) {
                Text(item.name)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                Text(item.summary)
                    .font(.system(size: 11.5))
                    .foregroundColor(.white.opacity(0.55))
                    .lineLimit(1)
            }

            Spacer(minLength: 8)

            Text(item.metric)
                .font(.system(size: 13.5, weight: .bold, design: .monospaced))
                .foregroundColor(item.status == "ok" ? .white : color)
                .frame(minWidth: 84, alignment: .trailing)

            // Sleek visual ratio bar
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(Color.white.opacity(0.10))
                    .frame(width: 72, height: 7)
                Capsule()
                    .fill(color)
                    .frame(width: max(6, 72 * CGFloat(min(1, max(0, item.ratio ?? 0)))), height: 7)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(isSelected ? Color.white.opacity(0.13) : Color.clear)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(isSelected ? Color.cyan.opacity(0.45) : Color.clear, lineWidth: 1)
        )
        .contentShape(Rectangle())
    }

    // MARK: - Detail Drawer

    private func detailDrawer(for item: CheckItem) -> some View {
        let pairs = item.details.sorted(by: { $0.key < $1.key }).prefix(6)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text("◈ 详情透视")
                    .font(.system(size: 11.5, weight: .bold))
                    .foregroundColor(.cyan)
                Text(item.name)
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundColor(.white)
                Text("(\(item.target))")
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundColor(.white.opacity(0.45))
                    .lineLimit(1)
                Spacer()
                Text(statusBadgeText(item.status))
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(statusColor(item.status))
            }

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 5) {
                ForEach(Array(pairs), id: \.key) { k, v in
                    HStack(spacing: 5) {
                        Text("\(k):")
                            .font(.system(size: 11.5))
                            .foregroundColor(.white.opacity(0.48))
                        Text(v)
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundColor(.white.opacity(0.92))
                            .lineLimit(1)
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Color.black.opacity(0.22))
    }

    // MARK: - Bottom Action & Summary Bar

    private var bottomBar: some View {
        HStack(spacing: 12) {
            if let s = store.summary {
                HStack(spacing: 10) {
                    Label("\(s.ok)", systemImage: "checkmark.circle.fill")
                        .foregroundColor(.green)
                    Label("\(s.warn)", systemImage: "exclamationmark.triangle.fill")
                        .foregroundColor(.yellow)
                    Label("\(s.crit + s.error)", systemImage: "xmark.octagon.fill")
                        .foregroundColor(.red)
                }
                .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
            }

            Text("↑↓ 切换 · Esc 收起 · 点击右上角改快捷键")
                .font(.system(size: 11))
                .foregroundColor(.white.opacity(0.42))

            Spacer()

            Button {
                store.openConfigFile()
            } label: {
                Label("配置", systemImage: "slider.horizontal.3")
                    .font(.system(size: 11.5, weight: .medium))
            }
            .buttonStyle(.plain)
            .foregroundColor(.white.opacity(0.75))

            Button {
                store.triggerNotifyTest()
            } label: {
                Label("推送测试", systemImage: "bell.badge")
                    .font(.system(size: 11.5, weight: .medium))
            }
            .buttonStyle(.plain)
            .foregroundColor(.white.opacity(0.75))

            Button {
                store.onQuitApp?()
            } label: {
                Image(systemName: "power")
                    .font(.system(size: 11.5, weight: .semibold))
            }
            .buttonStyle(.plain)
            .foregroundColor(.white.opacity(0.5))
            .help("完全退出灯塔菜单栏常驻")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 9)
        .background(Color.black.opacity(0.28))
    }

    // MARK: - Styling Helpers

    private func statusColor(_ status: String) -> Color {
        switch status {
        case "ok": return Color(red: 0.25, green: 0.85, blue: 0.48)
        case "warn": return Color(red: 0.98, green: 0.80, blue: 0.16)
        case "crit": return Color(red: 1.0, green: 0.34, blue: 0.39)
        default: return Color(red: 0.78, green: 0.45, blue: 1.0)
        }
    }

    private func statusBadgeText(_ status: String) -> String {
        switch status {
        case "ok": return "● 状态正常"
        case "warn": return "▲ 触发预警"
        case "crit": return "✖ 余额/到期告急"
        default: return "! 检测异常"
        }
    }

    private func categoryLabel(_ cat: String) -> String {
        switch cat {
        case "ai": return "AI余额"
        case "ssl": return "SSL证书"
        case "domain": return "域名"
        case "http": return "探活"
        case "renewal": return "续费"
        default: return cat
        }
    }

    private func categoryColor(_ cat: String) -> Color {
        switch cat {
        case "ai": return .cyan
        case "ssl": return .green
        case "domain": return Color(red: 0.40, green: 0.68, blue: 1.0)
        case "http": return .purple
        case "renewal": return .orange
        default: return .gray
        }
    }
}
