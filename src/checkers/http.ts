import type { CheckResult, HTTPCheckConfig, Status } from "../types.js";

export async function checkHTTP(
  cfg: HTTPCheckConfig,
  defaultTimeoutMs: number
): Promise<CheckResult> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const timeoutMs = cfg.timeout_ms ?? defaultTimeoutMs;
  const method = (cfg.method ?? "GET").toUpperCase();
  const warnMs = cfg.warn_ms ?? 2000;
  const id = `http:${cfg.name}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(cfg.url, {
      method,
      headers: {
        "User-Agent": "dengta-cli/0.1.0",
        ...(cfg.headers ?? {}),
      },
      redirect: "follow",
      signal: controller.signal,
    });

    const elapsed = Date.now() - start;
    const statusOk = cfg.expect_status
      ? res.status === cfg.expect_status
      : res.status >= 200 && res.status < 400;

    let bodyMatch = true;
    if (cfg.expect_body) {
      const text = await res.text();
      bodyMatch = text.includes(cfg.expect_body);
    }

    let status: Status = "ok";
    let summary = `${method} ${res.status} · 响应正常`;

    if (!statusOk) {
      status = "crit";
      summary = `状态码异常（期望 ${cfg.expect_status ?? "2xx/3xx"}，实际 ${res.status}）`;
    } else if (!bodyMatch) {
      status = "crit";
      summary = `响应内容未包含预期关键字 "${cfg.expect_body}"`;
    } else if (elapsed > warnMs) {
      status = "warn";
      summary = `响应偏慢 (${elapsed}ms > ${warnMs}ms)`;
    }

    const ratio = statusOk && bodyMatch
      ? Math.max(0.05, Math.min(1, 1 - elapsed / Math.max(warnMs * 2, 1)))
      : 0;

    return {
      id,
      category: "http",
      name: cfg.name,
      target: cfg.url,
      status,
      metric: `${res.status} · ${elapsed}ms`,
      summary,
      ratio,
      details: {
        目标地址: cfg.url,
        请求方法: method,
        HTTP状态码: String(res.status),
        响应耗时: `${elapsed} ms`,
        慢响应阈值: `${warnMs} ms`,
        关键字校验: cfg.expect_body ? (bodyMatch ? "通过" : "未匹配") : "未启用",
      },
      durationMs: elapsed,
      checkedAt,
      urgency:
        status === "crit" ? 15 : status === "warn" ? 150 : 600 + elapsed / 100,
    };
  } catch (err) {
    const elapsed = Date.now() - start;
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? `请求超时 (${timeoutMs}ms)`
        : err instanceof Error
        ? err.message
        : String(err);

    return {
      id,
      category: "http",
      name: cfg.name,
      target: cfg.url,
      status: "crit",
      metric: "不可达",
      summary: msg,
      ratio: 0,
      details: {
        目标地址: cfg.url,
        请求方法: method,
        错误信息: msg,
        耗时: `${elapsed} ms`,
      },
      durationMs: elapsed,
      checkedAt,
      urgency: 5,
      error: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}
