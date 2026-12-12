import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface HotkeyPreference {
  shortcut: string;
  updatedAt: string;
}

export const DEFAULT_HOTKEY = "option+d";

export function getHotkeyPrefsPath(): string {
  const xdg = process.env.XDG_CONFIG_HOME;
  const base = xdg ? xdg : path.join(os.homedir(), ".config");
  return path.join(base, "dengta", "hotkey.json");
}

const MODIFIER_ALIASES: Record<string, string> = {
  cmd: "cmd",
  command: "cmd",
  meta: "cmd",
  super: "cmd",
  "⌘": "cmd",
  opt: "option",
  option: "option",
  alt: "option",
  "⌥": "option",
  ctrl: "ctrl",
  control: "ctrl",
  "⌃": "ctrl",
  shift: "shift",
  "⇧": "shift",
};

const VALID_KEYS = new Set([
  ..."abcdefghijklmnopqrstuvwxyz".split(""),
  ..."0123456789".split(""),
  "space",
  "f1",
  "f2",
  "f3",
  "f4",
  "f5",
  "f6",
  "f7",
  "f8",
  "f9",
  "f10",
  "f11",
  "f12",
  "-",
  "=",
  "[",
  "]",
  ";",
  "'",
  ",",
  ".",
  "/",
  "`",
]);

const MOD_ORDER = ["ctrl", "option", "shift", "cmd"];

/**
 * Validates and normalizes a shortcut string like "Cmd + Shift + D" -> "shift+cmd+d".
 */
export function normalizeHotkey(input: string): string {
  const parts = input
    .replace(/([⌘⌥⌃⇧])/g, " $1 ")
    .trim()
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);

  if (parts.length < 2) {
    throw new Error(
      `快捷键 "${input}" 必须包含至少一个修饰键和一个主键（例如 "option+d"、"cmd+shift+d"、"ctrl+option+k"）。`
    );
  }

  const mods = new Set<string>();
  let key = "";

  for (const part of parts) {
    const mapped = MODIFIER_ALIASES[part];
    if (mapped) {
      mods.add(mapped);
    } else if (!key && VALID_KEYS.has(part)) {
      key = part;
    } else {
      throw new Error(
        `无法识别的按键 "${part}"。支持修饰键 cmd/option/ctrl/shift 与主键 a-z、0-9、space、f1-f12。`
      );
    }
  }

  if (mods.size === 0 || !key) {
    throw new Error(
      `快捷键 "${input}" 无效，请至少指定一个修饰键（cmd/option/ctrl/shift）和一个主键。`
    );
  }

  const orderedMods = MOD_ORDER.filter((m) => mods.has(m));
  return [...orderedMods, key].join("+");
}

export function formatHotkeySymbols(normalized: string): string {
  const map: Record<string, string> = {
    ctrl: "⌃",
    option: "⌥",
    shift: "⇧",
    cmd: "⌘",
    space: "Space",
  };
  return normalized
    .split("+")
    .map((p) => map[p] ?? p.toUpperCase())
    .join(" ");
}

export function loadHotkeyPref(fallback?: string): string {
  const prefPath = getHotkeyPrefsPath();
  if (fs.existsSync(prefPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(prefPath, "utf8")) as Partial<HotkeyPreference>;
      if (parsed.shortcut) {
        return normalizeHotkey(parsed.shortcut);
      }
    } catch {
      // fallback
    }
  }
  if (fallback) {
    try {
      return normalizeHotkey(fallback);
    } catch {
      // fallback
    }
  }
  return DEFAULT_HOTKEY;
}

export function saveHotkeyPref(shortcut: string): { path: string; normalized: string } {
  const normalized = normalizeHotkey(shortcut);
  const prefPath = getHotkeyPrefsPath();
  fs.mkdirSync(path.dirname(prefPath), { recursive: true });
  const data: HotkeyPreference = {
    shortcut: normalized,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(prefPath, JSON.stringify(data, null, 2) + "\n", "utf8");
  return { path: prefPath, normalized };
}
