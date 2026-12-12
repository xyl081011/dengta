import crypto from "node:crypto";
import type {
  BarkNotifierConfig,
  CheckResult,
  DingTalkNotifierConfig,
  FeishuNotifierConfig,
  GenericWebhookNotifierConfig,
  NotifierConfig,
  RunSummary,
  ServerChanNotifierConfig,
  TelegramNotifierConfig,
  WeComNotifierConfig,
} from "../types.js";

export interface NotifyOutcome {
  channel: string;
  ok: boolean;
  message: string;
}

const STATUS_ICON: Record<CheckResult["status"], string> = {
  ok: "🟢",
  warn: "🟡",
  crit: "🔴",
  error: "🟣",
};

const STATUS_LABEL: Record<CheckResult["status"], string> = {
  ok: "正常",
  warn: "预警",
  crit: "告急",
  error: "异常",
};

export function hasAlerts(summary: RunSummary): boolean {
  return summary.crit > 0 || summary.warn > 0 || summary.error > 0;
}

export function buildNotificationTitle(summary: RunSummary): string {
  if (summary.crit > 0 || summary.error > 0) {
    return `🔴 灯塔告警：${summary.crit} 项告急 · ${summary.warn} 项预警 · ${summary.error} 项异常`;
  }
  if (summary.warn > 0) {
    return `🟡 灯塔预警：${summary.warn} 项需要注意（共 ${summary.total} 项）`;
  }
  return `🟢 灯塔巡检正常：全部 ${summary.total} 项状态良好`;
}

export function buildMarkdownBody(summary: RunSummary, onlyAlerts = true): string {
  const items = onlyAlerts
    ? summary.results.filter((r) => r.status !== "ok")
    : summary.results;
  const list = items.length > 0 ? items : summary.results.slice(0, 10);

  const lines: string[] = [
    `> 共检查 **${summary.total}** 项：🟢 正常 ${summary.ok} · 🟡 预警 ${summary.warn} · 🔴 告急 ${summary.crit} · 🟣 异常 ${summary.error}`,
    "",
  ];

  for (const r of list) {
    lines.push(
      `- ${STATUS_ICON[r.status]} **[${STATUS_LABEL[r.status]}] ${r.name}**：\`${r.metric}\` — ${r.summary}`
    );
  }

  lines.push("");
  lines.push(`⏱ 检查时间：${new Date(summary.checkedAt).toLocaleString("zh-CN", { hour12: false })}`);
  return lines.join("\n");
}

export function buildPlainTextBody(summary: RunSummary, onlyAlerts = true): string {
  const items = onlyAlerts
    ? summary.results.filter((r) => r.status !== "ok")
    : summary.results;
  const list = items.length > 0 ? items : summary.results.slice(0, 8);
  return list
    .map((r) => `${STATUS_ICON[r.status]} ${r.name}: ${r.metric} (${r.summary})`)
    .join("\n");
}

export function signFeishu(timestampSec: string, secret: string): string {
  const stringToSign = `${timestampSec}\n${secret}`;
  return crypto.createHmac("sha256", stringToSign).digest("base64");
}

export function signDingTalk(timestampMs: number, secret: string): string {
  const stringToSign = `${timestampMs}\n${secret}`;
  return encodeURIComponent(
    crypto.createHmac("sha256", secret).update(stringToSign).digest("base64")
  );
}

async function postJson(
  url: string,
  payload: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; text: string }> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "User-Agent": "dengta-cli/0.1.0",
      ...headers,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  return { status: res.status, text };
}

async function sendFeishu(
  cfg: FeishuNotifierConfig,
  summary: RunSummary,
  onlyAlerts: boolean
): Promise<NotifyOutcome> {
  const label = cfg.name ?? "飞书";
  if (!cfg.webhook) {
    return { channel: label, ok: false, message: "webhook 为空" };
  }

  const headerTemplate =
    summary.crit > 0 || summary.error > 0
      ? "red"
      : summary.warn > 0
      ? "orange"
      : "green";

  const payload: Record<string, unknown> = {
    msg_type: "interactive",
    card: {
      header: {
        template: headerTemplate,
        title: {
          tag: "plain_text",
          content: buildNotificationTitle(summary),
        },
      },
      elements: [
        {
          tag: "markdown",
          content: buildMarkdownBody(summary, onlyAlerts),
        },
      ],
    },
  };

  if (cfg.secret) {
    const ts = String(Math.floor(Date.now() / 1000));
    payload.timestamp = ts;
    payload.sign = signFeishu(ts, cfg.secret);
  }

  const res = await postJson(cfg.webhook, payload);
  if (res.status >= 400) {
    return { channel: label, ok: false, message: `HTTP ${res.status}: ${res.text.slice(0, 120)}` };
  }
  try {
    const parsed = JSON.parse(res.text) as { code?: number; StatusCode?: number; msg?: string };
    const code = parsed.code ?? parsed.StatusCode ?? 0;
    if (code !== 0) {
      return { channel: label, ok: false, message: `飞书返回错误(${code}): ${parsed.msg ?? res.text}` };
    }
  } catch {
    // ignore
  }
  return { channel: label, ok: true, message: "推送成功" };
}

async function sendDingTalk(
  cfg: DingTalkNotifierConfig,
  summary: RunSummary,
  onlyAlerts: boolean
): Promise<NotifyOutcome> {
  const label = cfg.name ?? "钉钉";
  if (!cfg.webhook) {
    return { channel: label, ok: false, message: "webhook 为空" };
  }

  let url = cfg.webhook;
  if (cfg.secret) {
    const ts = Date.now();
    const sign = signDingTalk(ts, cfg.secret);
    const sep = url.includes("?") ? "&" : "?";
    url = `${url}${sep}timestamp=${ts}&sign=${sign}`;
  }

  const title = buildNotificationTitle(summary);
  const res = await postJson(url, {
    msgtype: "markdown",
    markdown: {
      title,
      text: `### ${title}\n\n${buildMarkdownBody(summary, onlyAlerts)}`,
    },
  });

  if (res.status >= 400) {
    return { channel: label, ok: false, message: `HTTP ${res.status}: ${res.text.slice(0, 120)}` };
  }
  try {
    const parsed = JSON.parse(res.text) as { errcode?: number; errmsg?: string };
    if (parsed.errcode && parsed.errcode !== 0) {
      return { channel: label, ok: false, message: `钉钉返回错误(${parsed.errcode}): ${parsed.errmsg}` };
    }
  } catch {
    // ignore
  }
  return { channel: label, ok: true, message: "推送成功" };
}

async function sendWeCom(
  cfg: WeComNotifierConfig,
  summary: RunSummary,
  onlyAlerts: boolean
): Promise<NotifyOutcome> {
  const label = cfg.name ?? "企业微信";
  if (!cfg.webhook) {
    return { channel: label, ok: false, message: "webhook 为空" };
  }

  const title = buildNotificationTitle(summary);
  const res = await postJson(cfg.webhook, {
    msgtype: "markdown",
    markdown: {
      content: `### ${title}\n${buildMarkdownBody(summary, onlyAlerts)}`,
    },
  });

  if (res.status >= 400) {
    return { channel: label, ok: false, message: `HTTP ${res.status}: ${res.text.slice(0, 120)}` };
  }
  try {
    const parsed = JSON.parse(res.text) as { errcode?: number; errmsg?: string };
    if (parsed.errcode && parsed.errcode !== 0) {
      return { channel: label, ok: false, message: `企微返回错误(${parsed.errcode}): ${parsed.errmsg}` };
    }
  } catch {
    // ignore
  }
  return { channel: label, ok: true, message: "推送成功" };
}

async function sendBark(
  cfg: BarkNotifierConfig,
  summary: RunSummary,
  onlyAlerts: boolean
): Promise<NotifyOutcome> {
  const label = cfg.name ?? "Bark";
  if (!cfg.url) {
    return { channel: label, ok: false, message: "url 为空" };
  }

  const endpoint = cfg.url.replace(/\/+$/, "");
  const payload: Record<string, unknown> = {
    title: buildNotificationTitle(summary),
    body: buildPlainTextBody(summary, onlyAlerts),
    group: cfg.group ?? "Dengta",
  };
  if (cfg.sound) payload.sound = cfg.sound;

  const res = await postJson(endpoint, payload);
  if (res.status >= 400) {
    return { channel: label, ok: false, message: `HTTP ${res.status}: ${res.text.slice(0, 120)}` };
  }
  return { channel: label, ok: true, message: "推送成功" };
}

async function sendServerChan(
  cfg: ServerChanNotifierConfig,
  summary: RunSummary,
  onlyAlerts: boolean
): Promise<NotifyOutcome> {
  const label = cfg.name ?? "Server酱";
  if (!cfg.send_key) {
    return { channel: label, ok: false, message: "send_key 为空" };
  }

  const isSC3 = cfg.send_key.startsWith("sctp");
  let url = `https://sctapi.ftqq.com/${encodeURIComponent(cfg.send_key)}.send`;
  if (isSC3) {
    const match = cfg.send_key.match(/^sctp(\d+)t/i);
    if (match?.[1]) {
      url = `https://${match[1]}.push.ft07.com/send/${encodeURIComponent(cfg.send_key)}.send`;
    }
  }

  const res = await postJson(url, {
    title: buildNotificationTitle(summary),
    desp: buildMarkdownBody(summary, onlyAlerts),
  });
  if (res.status >= 400) {
    return { channel: label, ok: false, message: `HTTP ${res.status}: ${res.text.slice(0, 120)}` };
  }
  return { channel: label, ok: true, message: "推送成功" };
}

async function sendTelegram(
  cfg: TelegramNotifierConfig,
  summary: RunSummary,
  onlyAlerts: boolean
): Promise<NotifyOutcome> {
  const label = cfg.name ?? "Telegram";
  if (!cfg.bot_token || !cfg.chat_id) {
    return { channel: label, ok: false, message: "bot_token 或 chat_id 为空" };
  }
  const base = (cfg.api_base ?? "https://api.telegram.org").replace(/\/+$/, "");
  const url = `${base}/bot${cfg.bot_token}/sendMessage`;
  const text = `${buildNotificationTitle(summary)}\n\n${buildPlainTextBody(summary, onlyAlerts)}`;

  const res = await postJson(url, {
    chat_id: cfg.chat_id,
    text,
    disable_web_page_preview: true,
  });
  if (res.status >= 400) {
    return { channel: label, ok: false, message: `HTTP ${res.status}: ${res.text.slice(0, 120)}` };
  }
  return { channel: label, ok: true, message: "推送成功" };
}

async function sendGenericWebhook(
  cfg: GenericWebhookNotifierConfig,
  summary: RunSummary
): Promise<NotifyOutcome> {
  const label = cfg.name ?? "Webhook";
  if (!cfg.url) {
    return { channel: label, ok: false, message: "url 为空" };
  }
  const res = await postJson(
    cfg.url,
    {
      title: buildNotificationTitle(summary),
      summary,
    },
    cfg.headers ?? {}
  );
  if (res.status >= 400) {
    return { channel: label, ok: false, message: `HTTP ${res.status}: ${res.text.slice(0, 120)}` };
  }
  return { channel: label, ok: true, message: "推送成功" };
}

export async function dispatchNotifications(
  notifiers: NotifierConfig[],
  summary: RunSummary,
  options: { onlyOnAlert?: boolean; forceAllItems?: boolean } = {}
): Promise<NotifyOutcome[]> {
  if (!notifiers || notifiers.length === 0) {
    return [];
  }

  const onlyOnAlert = options.onlyOnAlert ?? true;
  if (onlyOnAlert && !hasAlerts(summary)) {
    return [];
  }

  const onlyAlertsInBody = !options.forceAllItems && hasAlerts(summary);

  const tasks = notifiers.map(async (n): Promise<NotifyOutcome> => {
    try {
      switch (n.type) {
        case "feishu":
          return await sendFeishu(n, summary, onlyAlertsInBody);
        case "dingtalk":
          return await sendDingTalk(n, summary, onlyAlertsInBody);
        case "wecom":
          return await sendWeCom(n, summary, onlyAlertsInBody);
        case "bark":
          return await sendBark(n, summary, onlyAlertsInBody);
        case "serverchan":
          return await sendServerChan(n, summary, onlyAlertsInBody);
        case "telegram":
          return await sendTelegram(n, summary, onlyAlertsInBody);
        case "webhook":
          return await sendGenericWebhook(n, summary);
      }
    } catch (err) {
      return {
        channel: n.name ?? n.type,
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  });

  return Promise.all(tasks);
}
