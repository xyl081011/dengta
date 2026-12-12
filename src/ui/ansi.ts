// Zero-dependency ANSI styling + CJK-aware terminal layout helpers

const ESC = "\x1b[";

export const ansi = {
  reset: `${ESC}0m`,
  bold: (s: string) => `${ESC}1m${s}${ESC}0m`,
  dim: (s: string) => `${ESC}2m${s}${ESC}0m`,
  italic: (s: string) => `${ESC}3m${s}${ESC}0m`,
  underline: (s: string) => `${ESC}4m${s}${ESC}0m`,
  inverse: (s: string) => `${ESC}7m${s}${ESC}0m`,

  black: (s: string) => `${ESC}30m${s}${ESC}0m`,
  red: (s: string) => `${ESC}31m${s}${ESC}0m`,
  green: (s: string) => `${ESC}32m${s}${ESC}0m`,
  yellow: (s: string) => `${ESC}33m${s}${ESC}0m`,
  blue: (s: string) => `${ESC}34m${s}${ESC}0m`,
  magenta: (s: string) => `${ESC}35m${s}${ESC}0m`,
  cyan: (s: string) => `${ESC}36m${s}${ESC}0m`,
  white: (s: string) => `${ESC}37m${s}${ESC}0m`,
  gray: (s: string) => `${ESC}90m${s}${ESC}0m`,
  brightRed: (s: string) => `${ESC}91m${s}${ESC}0m`,
  brightGreen: (s: string) => `${ESC}92m${s}${ESC}0m`,
  brightYellow: (s: string) => `${ESC}93m${s}${ESC}0m`,
  brightBlue: (s: string) => `${ESC}94m${s}${ESC}0m`,
  brightMagenta: (s: string) => `${ESC}95m${s}${ESC}0m`,
  brightCyan: (s: string) => `${ESC}96m${s}${ESC}0m`,
  brightWhite: (s: string) => `${ESC}97m${s}${ESC}0m`,

  bgBlue: (s: string) => `${ESC}44m${s}${ESC}0m`,
  bgCyan: (s: string) => `${ESC}46m${s}${ESC}0m`,
  bgDark: (s: string) => `${ESC}48;5;236m${s}${ESC}0m`,
  bgSelect: (s: string) => `${ESC}48;5;238m${s}${ESC}0m`,
  bgOk: (s: string) => `${ESC}48;5;22m${ESC}97m${s}${ESC}0m`,
  bgWarn: (s: string) => `${ESC}48;5;136m${ESC}97m${s}${ESC}0m`,
  bgCrit: (s: string) => `${ESC}48;5;124m${ESC}97m${s}${ESC}0m`,
  bgTabActive: (s: string) => `${ESC}48;5;31m${ESC}97m${ESC}1m${s}${ESC}0m`,
  fgAccent: (s: string) => `${ESC}38;5;81m${s}${ESC}0m`,
  fgMuted: (s: string) => `${ESC}38;5;245m${s}${ESC}0m`,
  fgBorder: (s: string) => `${ESC}38;5;240m${s}${ESC}0m`,
  fgOrange: (s: string) => `${ESC}38;5;214m${s}${ESC}0m`,
};

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1b\[[0-9;?]*[a-zA-Z]/g;

export function stripAnsi(input: string): string {
  return input.replace(ANSI_REGEX, "");
}

/**
 * Determine display width (1 or 2 columns) of a single Unicode code point.
 * Covers CJK Unified Ideographs, Hiragana/Katakana, Hangul, Fullwidth punctuation, and common Emoji.
 */
export function codePointWidth(cp: number): number {
  if (cp === 0) return 0;
  // Control chars & combining marks
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0x200d
  ) {
    return 0;
  }

  // Wide East Asian & Emoji blocks
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f9ff) ||
    (cp >= 0x1fa00 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }

  return 1;
}

export function visualWidth(input: string): number {
  const plain = stripAnsi(input);
  let width = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) {
      width += codePointWidth(cp);
    }
  }
  return width;
}

export function truncateVisual(input: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  const plain = stripAnsi(input);
  if (visualWidth(plain) <= maxWidth) return input;

  // For ANSI-styled text, fall back to truncating plain text to keep escape codes balanced
  let out = "";
  let w = 0;
  const target = Math.max(1, maxWidth - 1);
  for (const ch of plain) {
    const cp = ch.codePointAt(0) ?? 0;
    const cw = codePointWidth(cp);
    if (w + cw > target) break;
    out += ch;
    w += cw;
  }
  return maxWidth === 1 ? out : `${out}…`;
}

export function padEndVisual(input: string, targetWidth: number): string {
  const cur = visualWidth(input);
  if (cur >= targetWidth) {
    return cur > targetWidth ? truncateVisual(input, targetWidth) : input;
  }
  return input + " ".repeat(targetWidth - cur);
}

export function padStartVisual(input: string, targetWidth: number): string {
  const cur = visualWidth(input);
  if (cur >= targetWidth) {
    return cur > targetWidth ? truncateVisual(input, targetWidth) : input;
  }
  return " ".repeat(targetWidth - cur) + input;
}

export function renderBar(ratio: number | undefined, width: number, status: "ok" | "warn" | "crit" | "error"): string {
  if (ratio === undefined || Number.isNaN(ratio)) {
    return ansi.fgMuted("─".repeat(width));
  }
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * width);
  const empty = Math.max(0, width - filled);
  const barFilled = "█".repeat(filled);
  const barEmpty = "░".repeat(empty);

  const colorFn =
    status === "ok"
      ? ansi.brightGreen
      : status === "warn"
      ? ansi.brightYellow
      : ansi.brightRed;

  return colorFn(barFilled) + ansi.fgBorder(barEmpty);
}

export function renderStatusBadge(status: "ok" | "warn" | "crit" | "error"): string {
  switch (status) {
    case "ok":
      return ansi.brightGreen("● 正常");
    case "warn":
      return ansi.brightYellow("▲ 预警");
    case "crit":
      return ansi.brightRed("✖ 告急");
    case "error":
      return ansi.magenta("! 异常");
  }
}

export function renderCategoryTag(category: string): string {
  switch (category) {
    case "ai":
      return ansi.brightCyan("AI余额");
    case "ssl":
      return ansi.brightGreen("SSL证书");
    case "domain":
      return ansi.brightBlue("域名");
    case "http":
      return ansi.brightMagenta("探活");
    case "renewal":
      return ansi.fgOrange("续费");
    default:
      return category;
  }
}

export function boxLine(content: string, innerWidth: number, highlight = false): string {
  const padded = padEndVisual(content, innerWidth);
  const border = ansi.fgBorder("│");
  if (highlight) {
    return `${border}${ansi.bgSelect(padded)}${border}`;
  }
  return `${border}${padded}${border}`;
}

export function boxTop(title: string, innerWidth: number): string {
  const titleStyled = title ? ` ${title} ` : "";
  const titleW = visualWidth(titleStyled);
  const left = 2;
  const right = Math.max(0, innerWidth - left - titleW);
  return ansi.fgBorder(`╭${"─".repeat(left)}`) + titleStyled + ansi.fgBorder(`${"─".repeat(right)}╮`);
}

export function boxSep(innerWidth: number): string {
  return ansi.fgBorder(`├${"─".repeat(innerWidth)}┤`);
}

export function boxBottom(innerWidth: number): string {
  return ansi.fgBorder(`╰${"─".repeat(innerWidth)}╯`);
}
