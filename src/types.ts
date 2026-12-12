export type Status = "ok" | "warn" | "crit" | "error";

export type Category = "ai" | "ssl" | "domain" | "http" | "renewal";

export type AIProvider =
  | "deepseek"
  | "siliconflow"
  | "moonshot"
  | "openrouter"
  | "newapi"
  | "oneapi"
  | "custom";

export interface AICheckConfig {
  name: string;
  provider: AIProvider;
  api_key: string;
  base_url?: string;
  /** Thresholds in the provider's currency (e.g., CNY or USD) */
  warn_below?: number;
  crit_below?: number;
  /** Optional reference max balance for rendering progress bar */
  max_balance?: number;
  currency?: string;
  /** For New-API / One-API */
  user_id?: string | number;
  /** Quota units per 1 currency unit (New-API default: 500000) */
  quota_per_unit?: number;
  /** For custom JSON provider */
  url?: string;
  headers?: Record<string, string>;
  balance_path?: string;
  timeout_ms?: number;
}

export interface SSLCheckConfig {
  name?: string;
  host: string;
  port?: number;
  warn_days?: number;
  crit_days?: number;
  timeout_ms?: number;
}

export interface DomainCheckConfig {
  name?: string;
  domain: string;
  warn_days?: number;
  crit_days?: number;
  whois_server?: string;
  timeout_ms?: number;
}

export interface HTTPCheckConfig {
  name: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  expect_status?: number;
  expect_body?: string;
  warn_ms?: number;
  timeout_ms?: number;
}

export interface RenewalCheckConfig {
  name: string;
  /** Format: YYYY-MM-DD */
  expires_at: string;
  vendor?: string;
  cycle?: "monthly" | "quarterly" | "yearly" | "once";
  cost?: number;
  currency?: string;
  warn_days?: number;
  crit_days?: number;
  note?: string;
}

export interface FeishuNotifierConfig {
  type: "feishu";
  name?: string;
  webhook: string;
  secret?: string;
}

export interface DingTalkNotifierConfig {
  type: "dingtalk";
  name?: string;
  webhook: string;
  secret?: string;
}

export interface WeComNotifierConfig {
  type: "wecom";
  name?: string;
  webhook: string;
}

export interface BarkNotifierConfig {
  type: "bark";
  name?: string;
  /** Full push URL like https://api.day.app/<device_key> */
  url: string;
  group?: string;
  sound?: string;
}

export interface ServerChanNotifierConfig {
  type: "serverchan";
  name?: string;
  send_key: string;
}

export interface TelegramNotifierConfig {
  type: "telegram";
  name?: string;
  bot_token: string;
  chat_id: string;
  api_base?: string;
}

export interface GenericWebhookNotifierConfig {
  type: "webhook";
  name?: string;
  url: string;
  headers?: Record<string, string>;
}

export type NotifierConfig =
  | FeishuNotifierConfig
  | DingTalkNotifierConfig
  | WeComNotifierConfig
  | BarkNotifierConfig
  | ServerChanNotifierConfig
  | TelegramNotifierConfig
  | GenericWebhookNotifierConfig;

export interface GlobalSettings {
  timeout_ms?: number;
  concurrency?: number;
  /** Default alert threshold for SSL / domain / renewal */
  warn_days?: number;
  crit_days?: number;
  /** Only send notification when there is at least warn/crit/error */
  notify_only_on_alert?: boolean;
  /** Global desktop HUD shortcut, e.g. "option+d" or "cmd+shift+d" */
  hotkey?: string;
}

export interface DengtaConfig {
  settings?: GlobalSettings;
  ai?: AICheckConfig[];
  ssl?: SSLCheckConfig[];
  domains?: DomainCheckConfig[];
  http?: HTTPCheckConfig[];
  renewals?: RenewalCheckConfig[];
  notifiers?: NotifierConfig[];
}

export interface CheckResult {
  id: string;
  category: Category;
  name: string;
  target: string;
  status: Status;
  /** Primary display metric, e.g. "¥42.80" or "18 天" or "200 · 84ms" */
  metric: string;
  /** Secondary summary text */
  summary: string;
  /** Optional 0..1 ratio for rendering progress bar */
  ratio?: number;
  /** Structured metadata shown in detail panel & JSON output */
  details: Record<string, string>;
  /** Duration of the check itself in ms */
  durationMs: number;
  checkedAt: string;
  /** Numeric sort score (lower = more urgent) */
  urgency: number;
  error?: string;
}

export interface RunSummary {
  total: number;
  ok: number;
  warn: number;
  crit: number;
  error: number;
  checkedAt: string;
  durationMs: number;
  results: CheckResult[];
}
