import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { interpolateEnv } from "../config.js";
import {
  evaluateBalanceStatus,
  extractDotPath,
  parseDeepSeekResponse,
  parseMoonshotResponse,
  parseNewAPIResponse,
  parseOpenRouterCreditsResponse,
  parseOpenRouterKeyResponse,
  parseSiliconFlowResponse,
} from "../checkers/ai.js";
import { parseWhoisExpiryDate } from "../checkers/domain.js";
import { checkRenewal } from "../checkers/renewal.js";
import {
  ansi,
  padEndVisual,
  stripAnsi,
  truncateVisual,
  visualWidth,
} from "../ui/ansi.js";
import { renderStaticReport } from "../ui/table.js";
import { buildDemoSummary } from "../demo.js";
import {
  buildMarkdownBody,
  buildNotificationTitle,
  signDingTalk,
  signFeishu,
} from "../notifiers/index.js";
import { formatHotkeySymbols, normalizeHotkey } from "../hotkey.js";

describe("config env interpolation", () => {
  it("replaces env vars, supports defaults, and tracks missing vars", () => {
    const report = { missingEnvVars: [] as string[] };
    const result = interpolateEnv(
      {
        key: "${MY_KEY}",
        fallback: "${MISSING_WITH_DEFAULT:-https://api.deepseek.com}",
        missing: "${UNSET_TOKEN}",
        nested: ["prefix-${MY_KEY}-suffix"],
      },
      { MY_KEY: "sk-123" },
      report
    );

    assert.equal(result.key, "sk-123");
    assert.equal(result.fallback, "https://api.deepseek.com");
    assert.equal(result.missing, "");
    assert.deepEqual(result.nested, ["prefix-sk-123-suffix"]);
    assert.deepEqual(report.missingEnvVars, ["UNSET_TOKEN"]);
  });
});

describe("AI provider response parsers", () => {
  it("parses DeepSeek balance response preferring CNY", () => {
    const parsed = parseDeepSeekResponse({
      is_available: true,
      balance_infos: [
        {
          currency: "USD",
          total_balance: "12.00",
          granted_balance: "0.00",
          topped_up_balance: "12.00",
        },
        {
          currency: "CNY",
          total_balance: "88.50",
          granted_balance: "8.50",
          topped_up_balance: "80.00",
        },
      ],
    });
    assert.equal(parsed.currency, "CNY");
    assert.equal(parsed.balance, 88.5);
    assert.equal(parsed.available, true);
    assert.match(parsed.summary, /¥80\.00/);
  });

  it("parses SiliconFlow user info response", () => {
    const parsed = parseSiliconFlowResponse({
      code: 20000,
      status: true,
      data: {
        name: "tester",
        balance: "4.60",
        chargeBalance: "10.00",
        totalBalance: "14.60",
        status: "normal",
      },
    });
    assert.equal(parsed.balance, 14.6);
    assert.equal(parsed.currency, "CNY");
    assert.equal(parsed.available, true);
  });

  it("parses Moonshot balance response", () => {
    const parsed = parseMoonshotResponse({
      code: 0,
      status: true,
      data: {
        available_balance: 49.58,
        voucher_balance: 46.58,
        cash_balance: 3.0,
      },
    });
    assert.equal(parsed.balance, 49.58);
    assert.equal(parsed.currency, "CNY");
  });

  it("parses OpenRouter credits and key responses", () => {
    const credits = parseOpenRouterCreditsResponse({
      data: { total_credits: 50, total_usage: 12.25 },
    });
    assert.equal(credits.balance, 37.75);
    assert.equal(credits.currency, "USD");

    const keyInfo = parseOpenRouterKeyResponse({
      data: { label: "prod", limit: 20, usage: 5, limit_remaining: 15 },
    });
    assert.equal(keyInfo.balance, 15);
  });

  it("parses New-API / One-API quota response", () => {
    const parsed = parseNewAPIResponse(
      {
        success: true,
        data: {
          username: "admin",
          quota: 2500000,
          used_quota: 500000,
          request_count: 120,
        },
      },
      500000,
      "USD"
    );
    assert.equal(parsed.balance, 5);
    assert.equal(parsed.currency, "USD");
  });

  it("extracts nested dot paths and evaluates thresholds", () => {
    const val = extractDotPath({ data: { wallets: [{ amount: 42.5 }] } }, "data.wallets.0.amount");
    assert.equal(val, 42.5);
    assert.equal(evaluateBalanceStatus(2, 10, 3), "crit");
    assert.equal(evaluateBalanceStatus(8, 10, 3), "warn");
    assert.equal(evaluateBalanceStatus(50, 10, 3), "ok");
    assert.equal(evaluateBalanceStatus(50, 10, 3, false), "crit");
  });
});

describe("WHOIS expiry date parser", () => {
  it("parses Verisign .com WHOIS format", () => {
    const raw = `
      Domain Name: EXAMPLE.COM
      Registrar: Example Registrar LLC
      Registry Expiry Date: 2028-08-13T04:00:00Z
    `;
    const parsed = parseWhoisExpiryDate(raw);
    assert.ok(parsed.expiresAt);
    assert.equal(parsed.expiresAt.getUTCFullYear(), 2028);
    assert.equal(parsed.registrar, "Example Registrar LLC");
  });

  it("parses CNNIC .cn WHOIS format", () => {
    const raw = `
      Domain Name: example.cn
      Sponsoring Registrar: Alibaba Cloud Computing Ltd.
      Expiration Time: 2027-01-07 10:20:30
    `;
    const parsed = parseWhoisExpiryDate(raw);
    assert.ok(parsed.expiresAt);
    assert.equal(parsed.expiresAt.getUTCFullYear(), 2027);
    assert.equal(parsed.registrar, "Alibaba Cloud Computing Ltd.");
  });
});

describe("renewal countdown checker", () => {
  const fixedNow = new Date("2026-12-12T10:00:00Z");

  it("classifies ok, warn, crit, and invalid dates accurately", () => {
    const okRes = checkRenewal(
      { name: "VPS", expires_at: "2027-06-01", cost: 99, cycle: "yearly" },
      30,
      7,
      fixedNow
    );
    assert.equal(okRes.status, "ok");

    const warnRes = checkRenewal(
      { name: "ECS", expires_at: "2026-12-30" },
      30,
      7,
      fixedNow
    );
    assert.equal(warnRes.status, "warn");

    const critRes = checkRenewal(
      { name: "Cert", expires_at: "2026-12-15" },
      30,
      7,
      fixedNow
    );
    assert.equal(critRes.status, "crit");

    const errRes = checkRenewal(
      { name: "Broken", expires_at: "not-a-date" },
      30,
      7,
      fixedNow
    );
    assert.equal(errRes.status, "error");
  });
});

describe("CJK ANSI layout and static report alignment", () => {
  it("computes visual width correctly for mixed CJK, ASCII, and ANSI codes", () => {
    assert.equal(visualWidth("abc"), 3);
    assert.equal(visualWidth("灯塔"), 4);
    assert.equal(visualWidth(ansi.brightCyan("灯塔 Dengta")), 11);
    assert.equal(visualWidth(padEndVisual("灯塔", 10)), 10);
    assert.equal(visualWidth(truncateVisual("这是一段非常长的中文测试文本", 8)) <= 8, true);
  });

  it("renders aligned box borders for demo report", () => {
    const report = renderStaticReport(buildDemoSummary(), { isDemo: true });
    const lines = report.split("\n");
    assert.ok(lines.length > 10);
    const expectedWidth = visualWidth(stripAnsi(lines[0]));
    for (const line of lines) {
      assert.equal(
        visualWidth(stripAnsi(line)),
        expectedWidth,
        `Line width mismatch: ${stripAnsi(line)}`
      );
    }
  });
});

describe("notifiers formatting and signatures", () => {
  it("builds alert title/body and deterministic HMAC signatures", () => {
    const demo = buildDemoSummary();
    const title = buildNotificationTitle(demo);
    assert.match(title, /灯塔告警/);
    const body = buildMarkdownBody(demo, true);
    assert.match(body, /DeepSeek/);
    assert.ok(signFeishu("1700000000", "secret-key").length > 20);
    assert.ok(signDingTalk(1700000000000, "secret-key").length > 20);
  });
});

describe("global hotkey parser & formatter", () => {
  it("normalizes modifier order and aliases cleanly", () => {
    assert.equal(normalizeHotkey("Cmd + Shift + D"), "shift+cmd+d");
    assert.equal(normalizeHotkey("Alt+D"), "option+d");
    assert.equal(normalizeHotkey("⌃⌥Space"), "ctrl+option+space");
  });

  it("formats symbols cleanly and rejects invalid bare keys", () => {
    assert.equal(formatHotkeySymbols("option+d"), "⌥ D");
    assert.equal(formatHotkeySymbols("shift+cmd+d"), "⇧ ⌘ D");
    assert.throws(() => normalizeHotkey("d"), /修饰键/);
  });
});
