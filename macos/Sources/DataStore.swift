import AppKit
import Foundation

struct CheckItem: Identifiable, Decodable, Equatable {
    let id: String
    let category: String
    let name: String
    let target: String
    let status: String
    let metric: String
    let summary: String
    let ratio: Double?
    let details: [String: String]
    let durationMs: Int
    let checkedAt: String
    let urgency: Double
    let error: String?
}

struct CheckSummary: Decodable {
    let total: Int
    let ok: Int
    let warn: Int
    let crit: Int
    let error: Int
    let checkedAt: String
    let durationMs: Int
    let results: [CheckItem]
}

enum CategoryFilter: String, CaseIterable, Identifiable {
    case all = "all"
    case ai = "ai"
    case ssl = "ssl"
    case domain = "domain"
    case http = "http"
    case renewal = "renewal"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .all: return "全部"
        case .ai: return "AI余额"
        case .ssl: return "SSL证书"
        case .domain: return "域名"
        case .http: return "探活"
        case .renewal: return "续费"
        }
    }
}

@MainActor
final class DengtaStore: ObservableObject {
    @Published var summary: CheckSummary?
    @Published var isLoading = false
    @Published var isDemo: Bool
    @Published var activeCategory: CategoryFilter = .all
    @Published var onlyAlerts = false
    @Published var searchText = ""
    @Published var selectedID: String?
    @Published var hotkey: HotkeyCombo = .defaultCombo
    @Published var isRecordingHotkey = false
    @Published var toastMessage: String?
    @Published var statusError: String?

    var onUpdateHotkey: ((HotkeyCombo) -> Bool)?
    var onMenuBadgeChange: ((Int, Int) -> Void)?
    var onHidePanel: (() -> Void)?
    var onQuitApp: (() -> Void)?

    private var toastTask: Task<Void, Never>?
    private var autoRefreshTimer: Timer?

    let nodeBin: String
    let cliPath: String
    let workDir: String
    var configPath: String?

    init() {
        let env = ProcessInfo.processInfo.environment
        self.nodeBin = Self.findNodeBinary(env["DENGTA_NODE_BIN"])
        self.cliPath = Self.findCLIPath(env["DENGTA_CLI_PATH"])
        self.workDir = env["DENGTA_WORK_DIR"] ?? FileManager.default.currentDirectoryPath
        self.configPath = Self.findConfigPath(explicit: env["DENGTA_CONFIG_PATH"], workDir: self.workDir)

        if env["DENGTA_INITIAL_DEMO"] == "1" {
            self.isDemo = true
        } else {
            self.isDemo = (self.configPath == nil)
        }

        // Auto-refresh silently every 5 minutes so menu bar badge stays fresh
        self.autoRefreshTimer = Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.refresh()
            }
        }
    }

    var filteredItems: [CheckItem] {
        guard let all = summary?.results else { return [] }
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return all.filter { item in
            if activeCategory != .all && item.category != activeCategory.rawValue {
                return false
            }
            if onlyAlerts && item.status == "ok" {
                return false
            }
            if !query.isEmpty {
                let hay = "\(item.name) \(item.target) \(item.summary) \(item.metric) \(item.category)".lowercased()
                if !hay.contains(query) { return false }
            }
            return true
        }
    }

    var selectedItem: CheckItem? {
        let list = filteredItems
        if let id = selectedID, let found = list.first(where: { $0.id == id }) {
            return found
        }
        return list.first
    }

    func countFor(_ cat: CategoryFilter) -> Int {
        guard let all = summary?.results else { return 0 }
        if cat == .all { return all.count }
        return all.filter { $0.category == cat.rawValue }.count
    }

    func moveSelection(delta: Int) {
        let list = filteredItems
        guard !list.isEmpty else { return }
        let curIdx = list.firstIndex(where: { $0.id == selectedItem?.id }) ?? 0
        let nextIdx = (curIdx + delta + list.count) % list.count
        selectedID = list[nextIdx].id
    }

    func showToast(_ message: String, duration: Double = 2.8) {
        toastTask?.cancel()
        toastMessage = message
        toastTask = Task {
            try? await Task.sleep(nanoseconds: UInt64(duration * 1_000_000_000))
            if !Task.isCancelled {
                toastMessage = nil
            }
        }
    }

    func toggleMode() {
        if isDemo {
            // Re-discover config in case user created one
            self.configPath = Self.findConfigPath(explicit: configPath, workDir: workDir)
            if configPath == nil {
                showToast("未找到 dengta.yaml，点右下角“配置”可自动创建")
                return
            }
            isDemo = false
            showToast("已切换到 LIVE 实时巡检")
        } else {
            isDemo = true
            showToast("已切换到 DEMO 演示数据")
        }
        refresh()
    }

    func startRecordingHotkey() {
        isRecordingHotkey = true
        showToast("请直接按下新的快捷键组合（如 ⌘⇧D / ⌥Space），按 Esc 取消", duration: 6.0)
    }

    func cancelRecordingHotkey() {
        isRecordingHotkey = false
        showToast("已取消修改快捷键", duration: 1.5)
    }

    func applyRecordedHotkey(_ combo: HotkeyCombo) {
        isRecordingHotkey = false
        if let apply = onUpdateHotkey, apply(combo) {
            hotkey = combo
            showToast("✓ 全局快捷键已设为 \(combo.displaySymbols)（任意界面即按即显）", duration: 3.5)
        } else {
            showToast("⚠ 该快捷键已被系统占用，请换一个组合键", duration: 3.5)
        }
    }

    func refresh() {
        guard !isLoading else { return }
        isLoading = true
        statusError = nil

        let node = nodeBin
        let cli = cliPath
        let demo = isDemo
        let cfg = configPath
        let cwd = workDir

        Task.detached(priority: .userInitiated) {
            let result = Self.runCLIJson(nodeBin: node, cliPath: cli, workDir: cwd, configPath: cfg, isDemo: demo)
            await MainActor.run {
                self.isLoading = false
                switch result {
                case .success(let decoded):
                    self.summary = decoded
                    self.statusError = nil
                    if self.selectedID == nil || !decoded.results.contains(where: { $0.id == self.selectedID }) {
                        self.selectedID = decoded.results.first?.id
                    }
                    self.onMenuBadgeChange?(decoded.crit + decoded.error, decoded.warn)
                case .failure(let err):
                    self.statusError = err.localizedDescription
                    self.showToast("刷新失败：\(err.localizedDescription)", duration: 4.0)
                }
            }
        }
    }

    func openConfigFile() {
        let fm = FileManager.default
        if let existing = Self.findConfigPath(explicit: configPath, workDir: workDir) {
            configPath = existing
            NSWorkspace.shared.open(URL(fileURLWithPath: existing))
            showToast("已打开配置文件，保存后点刷新生效")
            return
        }

        // Auto-init ~/.config/dengta/config.yaml via CLI
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeBin)
        proc.arguments = [cliPath, "init", "--global"]
        try? proc.run()
        proc.waitUntilExit()

        let globalPath = NSHomeDirectory() + "/.config/dengta/config.yaml"
        if fm.fileExists(atPath: globalPath) {
            configPath = globalPath
            NSWorkspace.shared.open(URL(fileURLWithPath: globalPath))
            showToast("已创建并打开 ~/.config/dengta/config.yaml")
        } else {
            showToast("无法创建配置文件，请在终端运行 dengta init")
        }
    }

    func triggerNotifyTest() {
        guard let cfg = configPath else {
            showToast("请先点击“配置”设置飞书/钉钉/企微推送渠道")
            return
        }
        showToast("正在发送测试告警推送...", duration: 4.0)
        let node = nodeBin
        let cli = cliPath
        let cwd = workDir
        Task.detached {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: node)
            proc.arguments = [cli, "notify-test", "--config", cfg]
            proc.currentDirectoryURL = URL(fileURLWithPath: cwd)
            let pipe = Pipe()
            proc.standardOutput = pipe
            proc.standardError = pipe
            do {
                try proc.run()
                proc.waitUntilExit()
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                let out = String(data: data, encoding: .utf8)?
                    .replacingOccurrences(of: #"\x1B\[[0-9;?]*[a-zA-Z]"#, with: "", options: .regularExpression)
                    .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                let firstLine = out.components(separatedBy: .newlines).last ?? "推送完成"
                await MainActor.run {
                    self.showToast(proc.terminationStatus == 0 ? "✓ \(firstLine)" : "⚠ \(firstLine)", duration: 4.0)
                }
            } catch {
                await MainActor.run {
                    self.showToast("推送执行失败：\(error.localizedDescription)")
                }
            }
        }
    }

    // MARK: - Helpers

    nonisolated private static func runCLIJson(
        nodeBin: String,
        cliPath: String,
        workDir: String,
        configPath: String?,
        isDemo: Bool
    ) -> Result<CheckSummary, Error> {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeBin)
        if isDemo {
            proc.arguments = [cliPath, "demo", "--json"]
        } else if let cfg = configPath {
            proc.arguments = [cliPath, "check", "--config", cfg, "--json"]
        } else {
            proc.arguments = [cliPath, "demo", "--json"]
        }
        proc.currentDirectoryURL = URL(fileURLWithPath: workDir)

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        do {
            try proc.run()
            let outData = outPipe.fileHandleForReading.readDataToEndOfFile()
            let errData = errPipe.fileHandleForReading.readDataToEndOfFile()
            proc.waitUntilExit()

            guard proc.terminationStatus == 0 else {
                let errText = String(data: errData, encoding: .utf8)?
                    .replacingOccurrences(of: #"\x1B\[[0-9;?]*[a-zA-Z]"#, with: "", options: .regularExpression)
                    .trimmingCharacters(in: .whitespacesAndNewlines) ?? "未知错误"
                return .failure(NSError(domain: "DengtaHUD", code: Int(proc.terminationStatus), userInfo: [NSLocalizedDescriptionKey: errText]))
            }
            let decoded = try JSONDecoder().decode(CheckSummary.self, from: outData)
            return .success(decoded)
        } catch {
            return .failure(error)
        }
    }

    private static func findNodeBinary(_ explicit: String?) -> String {
        let candidates = [
            explicit,
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "/usr/bin/node",
        ].compactMap { $0 }
        for path in candidates where FileManager.default.isExecutableFile(atPath: path) {
            return path
        }
        return "/opt/homebrew/bin/node"
    }

    private static func findCLIPath(_ explicit: String?) -> String {
        if let e = explicit, FileManager.default.fileExists(atPath: e) {
            return e
        }
        // Resolve relative to macos/Dengta.app/Contents/MacOS/DengtaHUD -> ../../../../dist/cli.js
        let bundleURL = Bundle.main.bundleURL
        let repoRoot = bundleURL.deletingLastPathComponent().deletingLastPathComponent()
        let candidate = repoRoot.appendingPathComponent("dist/cli.js").path
        if FileManager.default.fileExists(atPath: candidate) {
            return candidate
        }
        return candidate
    }

    private static func findConfigPath(explicit: String?, workDir: String) -> String? {
        let fm = FileManager.default
        if let e = explicit, fm.fileExists(atPath: e) { return e }
        let bundleRepo = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent().path
        let candidates = [
            workDir + "/dengta.yaml",
            workDir + "/dengta.yml",
            bundleRepo + "/dengta.yaml",
            NSHomeDirectory() + "/.config/dengta/config.yaml",
        ]
        for c in candidates where fm.fileExists(atPath: c) {
            return c
        }
        return nil
    }
}
