import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import type { DengtaConfig } from "./types.js";

export const DEFAULT_CONFIG_FILENAMES = [
  "dengta.yaml",
  "dengta.yml",
  ".dengta.yaml",
  ".dengta.yml",
];

export function getUserConfigPath(): string {
  const xdg = process.env.XDG_CONFIG_HOME;
  const base = xdg ? xdg : path.join(os.homedir(), ".config");
  return path.join(base, "dengta", "config.yaml");
}

/**
 * Load simple KEY=VALUE lines from local .env file without overriding existing process.env.
 */
export function loadDotEnv(cwd: string = process.cwd()): void {
  const envPath = path.join(cwd, ".env");
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // Ignore unreadable .env
  }
}

export interface InterpolateReport {
  missingEnvVars: string[];
}

/**
 * Recursively replace ${VAR} and ${VAR:-default} in strings.
 */
export function interpolateEnv<T>(
  value: T,
  env: Record<string, string | undefined> = process.env,
  report: InterpolateReport = { missingEnvVars: [] }
): T {
  if (typeof value === "string") {
    return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-(.*?))?\}/g, (_m, varName: string, fallback?: string) => {
      const resolved = env[varName];
      if (resolved !== undefined && resolved !== "") {
        return resolved;
      }
      if (fallback !== undefined) {
        return fallback;
      }
      if (!report.missingEnvVars.includes(varName)) {
        report.missingEnvVars.push(varName);
      }
      return "";
    }) as unknown as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => interpolateEnv(item, env, report)) as unknown as T;
  }

  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = interpolateEnv(v, env, report);
    }
    return out as T;
  }

  return value;
}

export function resolveConfigPath(explicitPath?: string, cwd: string = process.cwd()): string | null {
  if (explicitPath) {
    const resolved = path.resolve(cwd, explicitPath);
    return fs.existsSync(resolved) ? resolved : null;
  }
  for (const name of DEFAULT_CONFIG_FILENAMES) {
    const candidate = path.join(cwd, name);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const userPath = getUserConfigPath();
  if (fs.existsSync(userPath)) {
    return userPath;
  }
  return null;
}

export interface LoadedConfig {
  path: string;
  config: DengtaConfig;
  missingEnvVars: string[];
}

export function loadConfig(explicitPath?: string, cwd: string = process.cwd()): LoadedConfig {
  loadDotEnv(cwd);
  const configPath = resolveConfigPath(explicitPath, cwd);
  if (!configPath) {
    const expected = explicitPath
      ? path.resolve(cwd, explicitPath)
      : `${path.join(cwd, "dengta.yaml")} 或 ${getUserConfigPath()}`;
    throw new Error(
      `未找到配置文件（查找路径: ${expected}）。\n提示：运行 "dengta init" 快速生成配置，或运行 "dengta demo" 直接体验演示看板！`
    );
  }

  const raw = fs.readFileSync(configPath, "utf8");
  const parsed = (YAML.parse(raw) ?? {}) as DengtaConfig;
  const report: InterpolateReport = { missingEnvVars: [] };
  const config = interpolateEnv(parsed, process.env, report);
  return {
    path: configPath,
    config,
    missingEnvVars: report.missingEnvVars,
  };
}

export const STARTER_CONFIG_TEMPLATE = `# ============================================================
# 灯塔 (Dengta) 配置文件
# 支持使用 \${ENV_VAR} 引用环境变量（也会自动读取当前目录的 .env）
# 文档与示例: https://github.com/xyl081011/dengta
# ============================================================

settings:
  timeout_ms: 10000
  concurrency: 6
  warn_days: 30
  crit_days: 7
  notify_only_on_alert: true
  hotkey: "option+d"  # 桌面全局悬浮窗呼出快捷键（可在浮窗内直接点击录制修改）

# 1. AI API 余额监控（按需取消注释并配置对应环境变量）
ai:
  # - name: DeepSeek 官方
  #   provider: deepseek
  #   api_key: \${DEEPSEEK_API_KEY}
  #   warn_below: 20
  #   crit_below: 5
  #   max_balance: 100

  # - name: 硅基流动 SiliconFlow
  #   provider: siliconflow
  #   api_key: \${SILICONFLOW_API_KEY}
  #   warn_below: 15
  #   crit_below: 5
  #   max_balance: 100

  # - name: 月之暗面 Kimi
  #   provider: moonshot
  #   api_key: \${MOONSHOT_API_KEY}
  #   warn_below: 20
  #   crit_below: 5
  #   max_balance: 100

  # - name: OpenRouter
  #   provider: openrouter
  #   api_key: \${OPENROUTER_API_KEY}
  #   warn_below: 10
  #   crit_below: 2
  #   max_balance: 50

  # - name: 自建 New-API 中转站
  #   provider: newapi
  #   base_url: https://your-newapi.example.com
  #   api_key: \${NEWAPI_ACCESS_TOKEN}
  #   user_id: 1
  #   quota_per_unit: 500000
  #   currency: USD
  #   warn_below: 5
  #   crit_below: 1

  # - name: 自定义 JSON 余额接口（适配任意平台）
  #   provider: custom
  #   url: https://api.example.com/v1/balance
  #   headers:
  #     Authorization: "Bearer \${CUSTOM_API_KEY}"
  #   balance_path: data.balance
  #   currency: CNY
  #   warn_below: 10
  #   crit_below: 3

# 2. SSL 证书到期监控（零密钥，开箱即用！）
ssl:
  - name: GitHub 证书
    host: github.com
    warn_days: 30
    crit_days: 7
  - name: 百度 HTTPS 证书
    host: www.baidu.com
    warn_days: 30
    crit_days: 7

# 3. 域名到期监控（内置 RDAP + WHOIS 双引擎，支持 .com/.cn/.dev/.ai 等）
domains:
  - name: GitHub 域名
    domain: github.com
    warn_days: 60
    crit_days: 15

# 4. 服务 / 接口探活监控
http:
  - name: GitHub 首页
    url: https://github.com
    expect_status: 200
    warn_ms: 1500

# 5. 服务器 / 订阅 / 备案等手动续费倒计时
renewals:
  - name: 阿里云轻量服务器（示例）
    vendor: 阿里云
    expires_at: "2027-02-15"
    cycle: yearly
    cost: 99
    currency: CNY
    warn_days: 30
    crit_days: 7
    note: 记得检查是否自动续费

  - name: Apple Developer 开发者账号（示例）
    vendor: Apple
    expires_at: "2027-01-05"
    cycle: yearly
    cost: 688
    currency: CNY
    warn_days: 30
    crit_days: 10

# 6. 告警推送渠道（按需取消注释，支持同时配置多个渠道）
notifiers:
  # - type: feishu
  #   name: 飞书运维群
  #   webhook: \${FEISHU_WEBHOOK}
  #   secret: \${FEISHU_SECRET}   # 可选：签名校验密钥

  # - type: dingtalk
  #   name: 钉钉机器人
  #   webhook: \${DINGTALK_WEBHOOK}
  #   secret: \${DINGTALK_SECRET} # 可选：加签密钥

  # - type: wecom
  #   name: 企业微信群
  #   webhook: \${WECOM_WEBHOOK}

  # - type: bark
  #   name: 我的 iPhone
  #   url: \${BARK_URL}           # 例如 https://api.day.app/your_key
  #   group: Dengta

  # - type: serverchan
  #   name: 微信 Server酱
  #   send_key: \${SERVERCHAN_KEY}

  # - type: telegram
  #   name: Telegram Bot
  #   bot_token: \${TG_BOT_TOKEN}
  #   chat_id: \${TG_CHAT_ID}
`;
