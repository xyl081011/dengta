import type { AICheckConfig, CheckResult, Status } from "../types.js";

export interface ParsedAIBalance {
  balance: number;
  currency: string;
  summary: string;
  details: Record<string, string>;
  available?: boolean;
}

export function formatCurrency(amount: number, currency: string): string {
  const code = (currency || "CNY").toUpperCase();
  const formatted = amount.toFixed(2);
  if (code === "CNY" || code === "RMB") return `¥${formatted}`;
  if (code === "USD") return `$${formatted}`;
  if (code === "EUR") return `€${formatted}`;
  return `${formatted} ${code}`;
}

export function evaluateBalanceStatus(
  balance: number,
  warnBelow: number,
  critBelow: number,
  available = true
): Status {
  if (!available || balance <= critBelow) return "crit";
  if (balance <= warnBelow) return "warn";
  return "ok";
}

export function extractDotPath(obj: unknown, dotPath: string): unknown {
  const segments = dotPath.split(".").filter(Boolean);
  let cur: unknown = obj;
  for (const seg of segments) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx)) return undefined;
      cur = cur[idx];
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function parseDeepSeekResponse(data: Record<string, unknown>): ParsedAIBalance {
  const available = data.is_available !== false;
  const infos = Array.isArray(data.balance_infos)
    ? (data.balance_infos as Array<Record<string, unknown>>)
    : [];

  if (infos.length === 0) {
    return {
      balance: 0,
      currency: "CNY",
      summary: available ? "余额信息为空" : "账户不可用",
      details: { 状态: available ? "可用" : "已停用/欠费" },
      available,
    };
  }

  // Prefer CNY if both CNY and USD exist, otherwise first entry
  const primary =
    infos.find((i) => String(i.currency ?? "").toUpperCase() === "CNY") ?? infos[0];
  const currency = String(primary.currency ?? "CNY").toUpperCase();
  const total = Number(primary.total_balance ?? 0);
  const granted = Number(primary.granted_balance ?? 0);
  const toppedUp = Number(primary.topped_up_balance ?? 0);

  const details: Record<string, string> = {
    平台: "DeepSeek",
    币种: currency,
    总余额: formatCurrency(total, currency),
    充值余额: formatCurrency(toppedUp, currency),
    赠送额度: formatCurrency(granted, currency),
    账户状态: available ? "可用" : "不可用",
  };

  if (infos.length > 1) {
    for (const info of infos) {
      const cur = String(info.currency ?? "");
      if (cur && cur.toUpperCase() !== currency) {
        details[`其他币种(${cur})`] = formatCurrency(Number(info.total_balance ?? 0), cur);
      }
    }
  }

  return {
    balance: total,
    currency,
    summary: `充值 ${formatCurrency(toppedUp, currency)} · 赠送 ${formatCurrency(granted, currency)}`,
    details,
    available,
  };
}

export function parseSiliconFlowResponse(data: Record<string, unknown>): ParsedAIBalance {
  const inner = (data.data ?? data) as Record<string, unknown>;
  const total = Number(inner.totalBalance ?? inner.balance ?? 0);
  const charge = Number(inner.chargeBalance ?? 0);
  const gift = Number(inner.balance ?? 0);
  const statusStr = String(inner.status ?? "normal");

  return {
    balance: total,
    currency: "CNY",
    summary: `充值 ${formatCurrency(charge, "CNY")} · 赠金 ${formatCurrency(gift, "CNY")}`,
    details: {
      平台: "硅基流动 SiliconFlow",
      总余额: formatCurrency(total, "CNY"),
      充值余额: formatCurrency(charge, "CNY"),
      赠送余额: formatCurrency(gift, "CNY"),
      账户名: String(inner.name ?? inner.email ?? "-"),
      账户状态: statusStr,
    },
    available: statusStr !== "disabled" && statusStr !== "suspended",
  };
}

export function parseMoonshotResponse(data: Record<string, unknown>): ParsedAIBalance {
  const inner = (data.data ?? data) as Record<string, unknown>;
  const availableBalance = Number(inner.available_balance ?? 0);
  const cash = Number(inner.cash_balance ?? 0);
  const voucher = Number(inner.voucher_balance ?? 0);

  return {
    balance: availableBalance,
    currency: "CNY",
    summary: `现金 ${formatCurrency(cash, "CNY")} · 代金券 ${formatCurrency(voucher, "CNY")}`,
    details: {
      平台: "月之暗面 Moonshot (Kimi)",
      可用余额: formatCurrency(availableBalance, "CNY"),
      现金余额: formatCurrency(cash, "CNY"),
      代金券余额: formatCurrency(voucher, "CNY"),
    },
    available: availableBalance > 0,
  };
}

export function parseOpenRouterCreditsResponse(data: Record<string, unknown>): ParsedAIBalance {
  const inner = (data.data ?? data) as Record<string, unknown>;
  const totalCredits = Number(inner.total_credits ?? 0);
  const totalUsage = Number(inner.total_usage ?? 0);
  const remaining = Math.max(0, totalCredits - totalUsage);

  return {
    balance: remaining,
    currency: "USD",
    summary: `总额 ${formatCurrency(totalCredits, "USD")} · 已用 ${formatCurrency(totalUsage, "USD")}`,
    details: {
      平台: "OpenRouter",
      剩余额度: formatCurrency(remaining, "USD"),
      累计充值: formatCurrency(totalCredits, "USD"),
      累计消耗: formatCurrency(totalUsage, "USD"),
    },
    available: remaining > 0,
  };
}

export function parseOpenRouterKeyResponse(data: Record<string, unknown>): ParsedAIBalance {
  const inner = (data.data ?? data) as Record<string, unknown>;
  const usage = Number(inner.usage ?? 0);
  const limit = inner.limit === null || inner.limit === undefined ? null : Number(inner.limit);
  const remaining =
    inner.limit_remaining !== null && inner.limit_remaining !== undefined
      ? Number(inner.limit_remaining)
      : limit !== null
      ? Math.max(0, limit - usage)
      : 0;

  if (limit === null) {
    return {
      balance: Math.max(0, usage),
      currency: "USD",
      summary: `当前 Key 无上限 · 累计已用 ${formatCurrency(usage, "USD")}`,
      details: {
        平台: "OpenRouter (Key 模式)",
        Key标签: String(inner.label ?? "-"),
        额度上限: "无限制 (需 Management Key 查账户总余额)",
        已用金额: formatCurrency(usage, "USD"),
      },
      available: true,
    };
  }

  return {
    balance: remaining,
    currency: "USD",
    summary: `Key 限额 ${formatCurrency(limit, "USD")} · 已用 ${formatCurrency(usage, "USD")}`,
    details: {
      平台: "OpenRouter (Key 模式)",
      Key标签: String(inner.label ?? "-"),
      Key剩余: formatCurrency(remaining, "USD"),
      Key上限: formatCurrency(limit, "USD"),
      Key已用: formatCurrency(usage, "USD"),
    },
    available: remaining > 0,
  };
}

export function parseNewAPIResponse(
  data: Record<string, unknown>,
  quotaPerUnit = 500000,
  currency = "USD"
): ParsedAIBalance {
  const inner = (data.data ?? data) as Record<string, unknown>;
  const quota = Number(inner.quota ?? 0);
  const usedQuota = Number(inner.used_quota ?? 0);
  const remaining = quota / quotaPerUnit;
  const used = usedQuota / quotaPerUnit;
  const reqCount = Number(inner.request_count ?? 0);

  return {
    balance: remaining,
    currency,
    summary: `已用 ${formatCurrency(used, currency)} · 请求 ${reqCount} 次`,
    details: {
      平台: "New-API / One-API",
      用户名: String(inner.username ?? "-"),
      剩余额度: formatCurrency(remaining, currency),
      历史已用: formatCurrency(used, currency),
      原始Quota: `${quota.toLocaleString()} (换算 ${quotaPerUnit}/单位)`,
      总请求数: String(reqCount),
    },
    available: remaining > 0,
  };
}

async function fetchJson(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<{ status: number; data: Record<string, unknown>; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "dengta-cli/0.1.0",
        ...headers,
      },
      signal: controller.signal,
    });
    const rawText = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      // Non-JSON response
    }
    return { status: res.status, data, rawText };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkAI(
  cfg: AICheckConfig,
  defaultTimeoutMs: number
): Promise<CheckResult> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const timeoutMs = cfg.timeout_ms ?? defaultTimeoutMs;
  const id = `ai:${cfg.name}`;

  if (!cfg.api_key && cfg.provider !== "custom") {
    return {
      id,
      category: "ai",
      name: cfg.name,
      target: cfg.provider,
      status: "error",
      metric: "未配置 Key",
      summary: "API Key 为空，请检查环境变量或配置文件",
      details: { 平台: cfg.provider, 错误: "api_key 为空" },
      durationMs: Date.now() - start,
      checkedAt,
      urgency: 5,
      error: "API Key 为空",
    };
  }

  try {
    let parsed: ParsedAIBalance;
    let endpointLabel: string = cfg.provider;

    switch (cfg.provider) {
      case "deepseek": {
        const base = (cfg.base_url ?? "https://api.deepseek.com").replace(/\/+$/, "");
        const url = `${base}/user/balance`;
        endpointLabel = url;
        const res = await fetchJson(url, { Authorization: `Bearer ${cfg.api_key}` }, timeoutMs);
        if (res.status >= 400) {
          throw new Error(`HTTP ${res.status}: ${res.rawText.slice(0, 160)}`);
        }
        parsed = parseDeepSeekResponse(res.data);
        break;
      }

      case "siliconflow": {
        const base = (cfg.base_url ?? "https://api.siliconflow.cn").replace(/\/+$/, "");
        const url = `${base}/v1/user/info`;
        endpointLabel = url;
        const res = await fetchJson(url, { Authorization: `Bearer ${cfg.api_key}` }, timeoutMs);
        if (res.status >= 400 || res.data.status === false) {
          throw new Error(
            `HTTP ${res.status}: ${String(res.data.message ?? res.rawText.slice(0, 160))}`
          );
        }
        parsed = parseSiliconFlowResponse(res.data);
        break;
      }

      case "moonshot": {
        const base = (cfg.base_url ?? "https://api.moonshot.cn").replace(/\/+$/, "");
        const url = `${base}/v1/users/me/balance`;
        endpointLabel = url;
        const res = await fetchJson(url, { Authorization: `Bearer ${cfg.api_key}` }, timeoutMs);
        if (res.status >= 400 || res.data.status === false) {
          throw new Error(`HTTP ${res.status}: ${res.rawText.slice(0, 160)}`);
        }
        parsed = parseMoonshotResponse(res.data);
        break;
      }

      case "openrouter": {
        const base = (cfg.base_url ?? "https://openrouter.ai").replace(/\/+$/, "");
        const creditsUrl = `${base}/api/v1/credits`;
        endpointLabel = creditsUrl;
        const creditsRes = await fetchJson(
          creditsUrl,
          { Authorization: `Bearer ${cfg.api_key}` },
          timeoutMs
        );
        if (creditsRes.status < 400 && creditsRes.data.data) {
          parsed = parseOpenRouterCreditsResponse(creditsRes.data);
        } else {
          // Fallback to per-key info when using a regular inference key
          const keyUrl = `${base}/api/v1/key`;
          endpointLabel = keyUrl;
          const keyRes = await fetchJson(
            keyUrl,
            { Authorization: `Bearer ${cfg.api_key}` },
            timeoutMs
          );
          if (keyRes.status >= 400) {
            throw new Error(`HTTP ${keyRes.status}: ${keyRes.rawText.slice(0, 160)}`);
          }
          parsed = parseOpenRouterKeyResponse(keyRes.data);
        }
        break;
      }

      case "newapi":
      case "oneapi": {
        if (!cfg.base_url) {
          throw new Error(`${cfg.provider} 必须配置 base_url`);
        }
        const base = cfg.base_url.replace(/\/+$/, "");
        const url = `${base}/api/user/self`;
        endpointLabel = url;
        const headers: Record<string, string> = {
          Authorization: `Bearer ${cfg.api_key}`,
        };
        if (cfg.user_id !== undefined && cfg.user_id !== "") {
          headers["New-Api-User"] = String(cfg.user_id);
          headers["Rix-Api-User"] = String(cfg.user_id);
        }
        const res = await fetchJson(url, headers, timeoutMs);
        if (res.status >= 400 || res.data.success === false) {
          throw new Error(
            `HTTP ${res.status}: ${String(res.data.message ?? res.rawText.slice(0, 160))}`
          );
        }
        parsed = parseNewAPIResponse(
          res.data,
          cfg.quota_per_unit ?? 500000,
          cfg.currency ?? "USD"
        );
        break;
      }

      case "custom": {
        if (!cfg.url || !cfg.balance_path) {
          throw new Error("custom 类型必须配置 url 和 balance_path");
        }
        endpointLabel = cfg.url;
        const headers: Record<string, string> = { ...(cfg.headers ?? {}) };
        if (cfg.api_key && !headers.Authorization && !headers.authorization) {
          headers.Authorization = `Bearer ${cfg.api_key}`;
        }
        const res = await fetchJson(cfg.url, headers, timeoutMs);
        if (res.status >= 400) {
          throw new Error(`HTTP ${res.status}: ${res.rawText.slice(0, 160)}`);
        }
        const rawVal = extractDotPath(res.data, cfg.balance_path);
        const numeric = Number(rawVal);
        if (rawVal === undefined || Number.isNaN(numeric)) {
          throw new Error(`未在路径 "${cfg.balance_path}" 解析到有效数字`);
        }
        const currency = cfg.currency ?? "CNY";
        parsed = {
          balance: numeric,
          currency,
          summary: `自定义路径 ${cfg.balance_path}`,
          details: {
            接口地址: cfg.url,
            提取路径: cfg.balance_path,
            当前余额: formatCurrency(numeric, currency),
          },
          available: numeric > 0,
        };
        break;
      }

      default:
        throw new Error(`不支持的 AI 平台类型: ${String(cfg.provider)}`);
    }

    const currency = cfg.currency ?? parsed.currency;
    const warnBelow = cfg.warn_below ?? 10;
    const critBelow = cfg.crit_below ?? 3;
    const status = evaluateBalanceStatus(
      parsed.balance,
      warnBelow,
      critBelow,
      parsed.available ?? true
    );
    const maxRef = cfg.max_balance ?? Math.max(warnBelow * 5, parsed.balance, 100);
    const ratio = maxRef > 0 ? Math.min(1, Math.max(0, parsed.balance / maxRef)) : 0;

    return {
      id,
      category: "ai",
      name: cfg.name,
      target: endpointLabel,
      status,
      metric: formatCurrency(parsed.balance, currency),
      summary: parsed.summary,
      ratio,
      details: {
        ...parsed.details,
        预警阈值: `< ${formatCurrency(warnBelow, currency)}`,
        告急阈值: `< ${formatCurrency(critBelow, currency)}`,
        检查耗时: `${Date.now() - start} ms`,
      },
      durationMs: Date.now() - start,
      checkedAt,
      urgency:
        status === "crit"
          ? 10 + parsed.balance
          : status === "warn"
          ? 100 + parsed.balance
          : 500 + parsed.balance,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      id,
      category: "ai",
      name: cfg.name,
      target: cfg.base_url ?? cfg.url ?? cfg.provider,
      status: "error",
      metric: "请求失败",
      summary: msg,
      details: {
        平台: cfg.provider,
        错误信息: msg,
        检查耗时: `${Date.now() - start} ms`,
      },
      durationMs: Date.now() - start,
      checkedAt,
      urgency: 20,
      error: msg,
    };
  }
}
