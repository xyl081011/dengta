import AppKit
import Carbon.HIToolbox
import Foundation

struct HotkeyCombo: Equatable {
    let keyCode: UInt32
    let carbonModifiers: UInt32
    let normalized: String
    let displaySymbols: String

    static let defaultCombo = HotkeyCombo.parse("option+d")!

    private static let keyToCode: [String: UInt32] = [
        "a": UInt32(kVK_ANSI_A), "b": UInt32(kVK_ANSI_B), "c": UInt32(kVK_ANSI_C),
        "d": UInt32(kVK_ANSI_D), "e": UInt32(kVK_ANSI_E), "f": UInt32(kVK_ANSI_F),
        "g": UInt32(kVK_ANSI_G), "h": UInt32(kVK_ANSI_H), "i": UInt32(kVK_ANSI_I),
        "j": UInt32(kVK_ANSI_J), "k": UInt32(kVK_ANSI_K), "l": UInt32(kVK_ANSI_L),
        "m": UInt32(kVK_ANSI_M), "n": UInt32(kVK_ANSI_N), "o": UInt32(kVK_ANSI_O),
        "p": UInt32(kVK_ANSI_P), "q": UInt32(kVK_ANSI_Q), "r": UInt32(kVK_ANSI_R),
        "s": UInt32(kVK_ANSI_S), "t": UInt32(kVK_ANSI_T), "u": UInt32(kVK_ANSI_U),
        "v": UInt32(kVK_ANSI_V), "w": UInt32(kVK_ANSI_W), "x": UInt32(kVK_ANSI_X),
        "y": UInt32(kVK_ANSI_Y), "z": UInt32(kVK_ANSI_Z),
        "0": UInt32(kVK_ANSI_0), "1": UInt32(kVK_ANSI_1), "2": UInt32(kVK_ANSI_2),
        "3": UInt32(kVK_ANSI_3), "4": UInt32(kVK_ANSI_4), "5": UInt32(kVK_ANSI_5),
        "6": UInt32(kVK_ANSI_6), "7": UInt32(kVK_ANSI_7), "8": UInt32(kVK_ANSI_8),
        "9": UInt32(kVK_ANSI_9),
        "space": UInt32(kVK_Space),
        "f1": UInt32(kVK_F1), "f2": UInt32(kVK_F2), "f3": UInt32(kVK_F3),
        "f4": UInt32(kVK_F4), "f5": UInt32(kVK_F5), "f6": UInt32(kVK_F6),
        "f7": UInt32(kVK_F7), "f8": UInt32(kVK_F8), "f9": UInt32(kVK_F9),
        "f10": UInt32(kVK_F10), "f11": UInt32(kVK_F11), "f12": UInt32(kVK_F12),
        "-": UInt32(kVK_ANSI_Minus), "=": UInt32(kVK_ANSI_Equal),
        "[": UInt32(kVK_ANSI_LeftBracket), "]": UInt32(kVK_ANSI_RightBracket),
        ";": UInt32(kVK_ANSI_Semicolon), "'": UInt32(kVK_ANSI_Quote),
        ",": UInt32(kVK_ANSI_Comma), ".": UInt32(kVK_ANSI_Period),
        "/": UInt32(kVK_ANSI_Slash), "`": UInt32(kVK_ANSI_Grave),
    ]

    private static let codeToKey: [UInt32: String] = {
        var inv: [UInt32: String] = [:]
        for (k, v) in keyToCode { inv[v] = k }
        return inv
    }()

    static func parse(_ raw: String) -> HotkeyCombo? {
        let parts = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .components(separatedBy: CharacterSet(charactersIn: "+ "))
            .filter { !$0.isEmpty }
        guard parts.count >= 2 else { return nil }

        var mods: UInt32 = 0
        var modNames: [String] = []
        var keyName: String?
        var code: UInt32?

        for p in parts {
            switch p {
            case "ctrl", "control", "⌃":
                if (mods & UInt32(controlKey)) == 0 {
                    mods |= UInt32(controlKey)
                    modNames.append("ctrl")
                }
            case "opt", "option", "alt", "⌥":
                if (mods & UInt32(optionKey)) == 0 {
                    mods |= UInt32(optionKey)
                    modNames.append("option")
                }
            case "shift", "⇧":
                if (mods & UInt32(shiftKey)) == 0 {
                    mods |= UInt32(shiftKey)
                    modNames.append("shift")
                }
            case "cmd", "command", "meta", "super", "⌘":
                if (mods & UInt32(cmdKey)) == 0 {
                    mods |= UInt32(cmdKey)
                    modNames.append("cmd")
                }
            default:
                if keyName == nil, let mapped = keyToCode[p] {
                    keyName = p
                    code = mapped
                } else {
                    return nil
                }
            }
        }

        guard mods != 0, let finalKey = keyName, let finalCode = code else {
            return nil
        }

        let order = ["ctrl", "option", "shift", "cmd"]
        let sortedMods = order.filter { modNames.contains($0) }
        let normalized = (sortedMods + [finalKey]).joined(separator: "+")
        return HotkeyCombo(
            keyCode: finalCode,
            carbonModifiers: mods,
            normalized: normalized,
            displaySymbols: formatSymbols(mods: sortedMods, key: finalKey)
        )
    }

    static func fromNSEvent(_ event: NSEvent) -> HotkeyCombo? {
        let code = UInt32(event.keyCode)
        guard let keyName = codeToKey[code] else { return nil }

        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        var carbon: UInt32 = 0
        var modNames: [String] = []

        if flags.contains(.control) {
            carbon |= UInt32(controlKey)
            modNames.append("ctrl")
        }
        if flags.contains(.option) {
            carbon |= UInt32(optionKey)
            modNames.append("option")
        }
        if flags.contains(.shift) {
            carbon |= UInt32(shiftKey)
            modNames.append("shift")
        }
        if flags.contains(.command) {
            carbon |= UInt32(cmdKey)
            modNames.append("cmd")
        }

        // Require at least one modifier so normal typing is never hijacked
        guard carbon != 0 else { return nil }

        let normalized = (modNames + [keyName]).joined(separator: "+")
        return HotkeyCombo(
            keyCode: code,
            carbonModifiers: carbon,
            normalized: normalized,
            displaySymbols: formatSymbols(mods: modNames, key: keyName)
        )
    }

    private static func formatSymbols(mods: [String], key: String) -> String {
        let map: [String: String] = [
            "ctrl": "⌃", "option": "⌥", "shift": "⇧", "cmd": "⌘", "space": "Space",
        ]
        let renderedMods = mods.map { map[$0] ?? $0.uppercased() }
        let renderedKey = map[key] ?? key.uppercased()
        return (renderedMods + [renderedKey]).joined(separator: " ")
    }
}

struct HotkeyPrefPayload: Codable {
    let shortcut: String
    let updatedAt: String
}

final class GlobalHotkeyManager {
    private var hotKeyRef: EventHotKeyRef?
    private var eventHandlerRef: EventHandlerRef?
    private var onTrigger: (() -> Void)?
    private(set) var currentCombo: HotkeyCombo = .defaultCombo

    static let prefPath: String = {
        let xdg = ProcessInfo.processInfo.environment["XDG_CONFIG_HOME"]
        let base = xdg ?? (NSHomeDirectory() + "/.config")
        return base + "/dengta/hotkey.json"
    }()

    init(onTrigger: @escaping () -> Void) {
        self.onTrigger = onTrigger
        installHandler()
    }

    deinit {
        unregister()
        if let handler = eventHandlerRef {
            RemoveEventHandler(handler)
        }
    }

    private func installHandler() {
        var eventType = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )

        let selfPtr = Unmanaged.passUnretained(self).toOpaque()
        InstallEventHandler(
            GetApplicationEventTarget(),
            { (_: EventHandlerCallRef?, event: EventRef?, userData: UnsafeMutableRawPointer?) -> OSStatus in
                guard let userData = userData, let event = event else { return noErr }
                var hotKeyID = EventHotKeyID()
                let status = GetEventParameter(
                    event,
                    EventParamName(kEventParamDirectObject),
                    EventParamType(typeEventHotKeyID),
                    nil,
                    MemoryLayout<EventHotKeyID>.size,
                    nil,
                    &hotKeyID
                )
                if status == noErr && hotKeyID.signature == 0x444E4754 { // 'DNGT'
                    let mgr = Unmanaged<GlobalHotkeyManager>.fromOpaque(userData).takeUnretainedValue()
                    DispatchQueue.main.async {
                        mgr.onTrigger?()
                    }
                }
                return noErr
            },
            1,
            &eventType,
            selfPtr,
            &eventHandlerRef
        )
    }

    @discardableResult
    func register(_ combo: HotkeyCombo, persist: Bool = true) -> Bool {
        unregister()
        let hotKeyID = EventHotKeyID(signature: 0x444E4754, id: 1)
        let status = RegisterEventHotKey(
            combo.keyCode,
            combo.carbonModifiers,
            hotKeyID,
            GetApplicationEventTarget(),
            0,
            &hotKeyRef
        )
        guard status == noErr else {
            return false
        }
        currentCombo = combo
        if persist {
            savePreference(combo.normalized)
        }
        return true
    }

    func unregister() {
        if let ref = hotKeyRef {
            UnregisterEventHotKey(ref)
            hotKeyRef = nil
        }
    }

    func loadSavedOrDefault() -> HotkeyCombo {
        let url = URL(fileURLWithPath: Self.prefPath)
        if let data = try? Data(contentsOf: url),
           let payload = try? JSONDecoder().decode(HotkeyPrefPayload.self, from: data),
           let parsed = HotkeyCombo.parse(payload.shortcut) {
            return parsed
        }
        return .defaultCombo
    }

    private func savePreference(_ shortcut: String) {
        let url = URL(fileURLWithPath: Self.prefPath)
        let dir = url.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let iso = ISO8601DateFormatter().string(from: Date())
        let payload = HotkeyPrefPayload(shortcut: shortcut, updatedAt: iso)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        if let data = try? encoder.encode(payload) {
            try? data.write(to: url)
        }
    }
}
