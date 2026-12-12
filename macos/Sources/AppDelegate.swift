import AppKit
import SwiftUI

final class FloatingHUDPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }

    init(contentView: NSView) {
        super.init(
            contentRect: NSRect(x: 0, y: 0, width: 740, height: 575),
            styleMask: [.borderless, .nonactivatingPanel, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        self.isFloatingPanel = true
        self.level = .floating
        self.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
        self.isOpaque = false
        self.backgroundColor = .clear
        self.hasShadow = true
        self.isMovableByWindowBackground = true
        self.hidesOnDeactivate = false
        self.contentView = contentView
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private var statusItem: NSStatusItem!
    private var panel: FloatingHUDPanel!
    private var store: DengtaStore!
    private var hotkeyManager: GlobalHotkeyManager!
    private var localKeyMonitor: Any?

    private let launchAgentLabel = "com.dengta.hud"

    private var launchAgentPath: String {
        NSHomeDirectory() + "/Library/LaunchAgents/\(launchAgentLabel).plist"
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Single-instance check: if another DengtaHUD is running, ping it to toggle and exit!
        let myPID = ProcessInfo.processInfo.processIdentifier
        let running = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "com.dengta.hud")
        if running.contains(where: { $0.processIdentifier != myPID }) {
            DistributedNotificationCenter.default().postNotificationName(
                .init("com.dengta.hud.toggle"),
                object: nil,
                userInfo: nil,
                deliverImmediately: true
            )
            NSApp.terminate(nil)
            return
        }

        NSApp.setActivationPolicy(.accessory)

        store = DengtaStore()

        hotkeyManager = GlobalHotkeyManager { [weak self] in
            Task { @MainActor in
                self?.togglePanel()
            }
        }

        let initialCombo = hotkeyManager.loadSavedOrDefault()
        if !hotkeyManager.register(initialCombo, persist: false) {
            _ = hotkeyManager.register(.defaultCombo, persist: false)
        }
        store.hotkey = hotkeyManager.currentCombo

        store.onUpdateHotkey = { [weak self] newCombo in
            guard let self = self else { return false }
            let ok = self.hotkeyManager.register(newCombo, persist: true)
            if ok {
                self.rebuildMenu()
            }
            return ok
        }

        store.onMenuBadgeChange = { [weak self] critCount, warnCount in
            self?.updateStatusItemTitle(critCount: critCount, warnCount: warnCount)
        }

        store.onHidePanel = { [weak self] in
            self?.hidePanel()
        }

        store.onQuitApp = {
            NSApp.terminate(nil)
        }

        // Build SwiftUI floating panel
        let hosting = NSHostingView(rootView: DengtaHUDView(store: store))
        hosting.frame = NSRect(x: 0, y: 0, width: 740, height: 575)
        panel = FloatingHUDPanel(contentView: hosting)
        panel.delegate = self

        // Menu bar icon
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        updateStatusItemTitle(critCount: 0, warnCount: 0)
        rebuildMenu()

        // Local keyboard monitor (Esc, arrows, Cmd+R, and live Hotkey Recorder!)
        localKeyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self = self, self.panel.isVisible else { return event }

            // 1. Live Hotkey Recording Mode
            if self.store.isRecordingHotkey {
                if event.keyCode == 53 { // Esc cancels recording
                    self.store.cancelRecordingHotkey()
                    return nil
                }
                if let combo = HotkeyCombo.fromNSEvent(event) {
                    self.store.applyRecordedHotkey(combo)
                    return nil
                }
                return nil
            }

            // 2. Normal Panel Shortcuts
            if event.keyCode == 53 { // Esc closes floating panel
                self.hidePanel()
                return nil
            }
            if event.keyCode == 126 { // Up arrow
                self.store.moveSelection(delta: -1)
                return nil
            }
            if event.keyCode == 125 { // Down arrow
                self.store.moveSelection(delta: 1)
                return nil
            }
            if event.modifierFlags.contains(.command) && event.charactersIgnoringModifiers?.lowercased() == "r" {
                self.store.refresh()
                return nil
            }
            if event.modifierFlags.contains(.command) && event.charactersIgnoringModifiers == "," {
                self.store.openConfigFile()
                return nil
            }
            return event
        }

        // Listen for CLI remote commands (toggle / reload hotkey)
        let dnc = DistributedNotificationCenter.default()
        dnc.addObserver(forName: .init("com.dengta.hud.toggle"), object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                self?.showPanel()
            }
        }
        dnc.addObserver(forName: .init("com.dengta.hud.reloadHotkey"), object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                guard let self = self else { return }
                let loaded = self.hotkeyManager.loadSavedOrDefault()
                if self.hotkeyManager.register(loaded, persist: false) {
                    self.store.hotkey = loaded
                    self.rebuildMenu()
                    self.store.showToast("✓ 全局快捷键已同步为 \(loaded.displaySymbols)")
                }
            }
        }

        // Initial background data load
        store.refresh()

        if CommandLine.arguments.contains("--show") {
            showPanel()
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let m = localKeyMonitor {
            NSEvent.removeMonitor(m)
        }
        hotkeyManager?.unregister()
    }

    func windowDidResignKey(_ notification: Notification) {
        if !store.isRecordingHotkey {
            hidePanel()
        }
    }

    private func updateStatusItemTitle(critCount: Int, warnCount: Int) {
        guard let button = statusItem?.button else { return }
        if critCount > 0 {
            button.title = "🏮\(critCount)"
        } else if warnCount > 0 {
            button.title = "🏮•"
        } else {
            button.title = "🏮"
        }
    }

    private func rebuildMenu() {
        let menu = NSMenu()
        let toggleItem = NSMenuItem(
            title: "打开 / 收起灯塔浮窗（\(store.hotkey.displaySymbols)）",
            action: #selector(menuTogglePanel),
            keyEquivalent: ""
        )
        toggleItem.target = self
        menu.addItem(toggleItem)

        let refreshItem = NSMenuItem(title: "立即刷新巡检", action: #selector(menuRefresh), keyEquivalent: "r")
        refreshItem.target = self
        menu.addItem(refreshItem)

        let recordItem = NSMenuItem(title: "自定义全局快捷键...", action: #selector(menuRecordHotkey), keyEquivalent: "")
        recordItem.target = self
        menu.addItem(recordItem)

        let modeItem = NSMenuItem(title: "切换 LIVE 实时 / DEMO 演示", action: #selector(menuToggleMode), keyEquivalent: "")
        modeItem.target = self
        menu.addItem(modeItem)

        menu.addItem(.separator())

        let configItem = NSMenuItem(title: "编辑配置文件 (dengta.yaml)", action: #selector(menuOpenConfig), keyEquivalent: ",")
        configItem.target = self
        menu.addItem(configItem)

        let autoStartItem = NSMenuItem(
            title: isLaunchAtLoginEnabled() ? "✓ 开机自动启动（已开启）" : "开机自动启动",
            action: #selector(menuToggleLaunchAtLogin),
            keyEquivalent: ""
        )
        autoStartItem.target = self
        menu.addItem(autoStartItem)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(title: "退出灯塔", action: #selector(menuQuit), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    func togglePanel() {
        if panel.isVisible {
            hidePanel()
        } else {
            showPanel()
        }
    }

    func showPanel() {
        // Position like Spotlight / Raycast on the screen currently under mouse cursor
        let mouseLoc = NSEvent.mouseLocation
        let screen = NSScreen.screens.first(where: { NSMouseInRect(mouseLoc, $0.frame, false) }) ?? NSScreen.main
        if let vis = screen?.visibleFrame {
            let x = vis.midX - panel.frame.width / 2.0
            let y = vis.midY - panel.frame.height / 2.0 + vis.height * 0.08
            panel.setFrameOrigin(NSPoint(x: round(x), y: round(y)))
        } else {
            panel.center()
        }

        panel.alphaValue = 0.0
        panel.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.14
            panel.animator().alphaValue = 1.0
        }
    }

    func hidePanel() {
        store.isRecordingHotkey = false
        panel.orderOut(nil)
    }

    private func isLaunchAtLoginEnabled() -> Bool {
        FileManager.default.fileExists(atPath: launchAgentPath)
    }

    @objc private func menuTogglePanel() { togglePanel() }
    @objc private func menuRefresh() { store.refresh() }
    @objc private func menuToggleMode() {
        store.toggleMode()
        showPanel()
    }
    @objc private func menuOpenConfig() { store.openConfigFile() }
    @objc private func menuRecordHotkey() {
        showPanel()
        store.startRecordingHotkey()
    }
    @objc private func menuToggleLaunchAtLogin() {
        let fm = FileManager.default
        if isLaunchAtLoginEnabled() {
            try? fm.removeItem(atPath: launchAgentPath)
            store.showToast("已关闭开机自动启动")
        } else {
            let execPath = Bundle.main.executablePath ?? ""
            let plist: [String: Any] = [
                "Label": launchAgentLabel,
                "ProgramArguments": [execPath],
                "RunAtLoad": true,
                "KeepAlive": false,
                "EnvironmentVariables": [
                    "DENGTA_NODE_BIN": store.nodeBin,
                    "DENGTA_CLI_PATH": store.cliPath,
                    "DENGTA_WORK_DIR": store.workDir,
                ],
            ]
            let dir = URL(fileURLWithPath: launchAgentPath).deletingLastPathComponent()
            try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
            if let data = try? PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0) {
                try? data.write(to: URL(fileURLWithPath: launchAgentPath))
            }
            store.showToast("✓ 已开启开机自动启动")
        }
        rebuildMenu()
    }
    @objc private func menuQuit() { NSApp.terminate(nil) }
}
