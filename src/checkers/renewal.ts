import type { CheckResult, RenewalCheckConfig, Status } from "../types.js";
import { formatCurrency } from "./ai.js";

const CYCLE_LABELS: Record<string, string> = {
  monthly: "按月",
  quarterly: "按季",
  yearly: "按年",
  once: "一次性",
};

const CYCLE_TOTAL_DAYS: Record<string, number> = {
  monthly: 30,
  quarterly: 90,
  yearly: 365,
  once: 365,
};

export function checkRenewal(
  cfg: RenewalCheckConfig,
  defaultWarnDays: number,
  defaultCritDays: number,
  now: Date = new Date()
): CheckResult {
  const start = Date.now();
  const checkedAt = now.toISOString();
  const id = `renewal:${cfg.name}`;

  const parsed = new Date(`${cfg.expires_at}T23:59:59`);
  if (Number.isNaN(parsed.getTime())) {
    return {
      id,
      category: "renewal",
      name: cfg.name,
      target: cfg.vendor ?? "续费提醒",
      status: "error",
      metric: "日期无效",
      summary: `expires_at "${cfg.expires_at}" 格式应为 YYYY-MM-DD`,
      details: {
        配置日期: cfg.expires_at,
        错误信息: "日期格式无效，请使用 YYYY-MM-DD",
      },
      durationMs: Date.now() - start,
      checkedAt,
      urgency: 20,
      error: "日期格式无效",
    };
  }

  const diffMs = parsed.getTime() - now.getTime();
  const daysLeft = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const warnDays = cfg.warn_days ?? defaultWarnDays;
  const critDays = cfg.crit_days ?? defaultCritDays;

  let status: Status = "ok";
  if (daysLeft <= critDays || daysLeft < 0) {
    status = "crit";
  } else if (daysLeft <= warnDays) {
    status = "warn";
  }

  const cycle = cfg.cycle ?? "yearly";
  const cycleDays = CYCLE_TOTAL_DAYS[cycle] ?? 365;
  const ratio = Math.max(0, Math.min(1, daysLeft / cycleDays));
  const metric = daysLeft < 0 ? `已过期 ${Math.abs(daysLeft)} 天` : `剩 ${daysLeft} 天`;

  const costText =
    cfg.cost !== undefined
      ? `${formatCurrency(cfg.cost, cfg.currency ?? "CNY")}/${CYCLE_LABELS[cycle] ?? cycle}`
      : undefined;

  const summaryParts = [
    `${cfg.expires_at} 到期`,
    cfg.vendor,
    costText,
  ].filter(Boolean);

  const details: Record<string, string> = {
    项目名称: cfg.name,
    服务商: cfg.vendor ?? "-",
    到期日期: cfg.expires_at,
    剩余天数: `${daysLeft} 天`,
    续费周期: CYCLE_LABELS[cycle] ?? cycle,
    费用估算: costText ?? "未设置",
    预警阈值: `< ${warnDays} 天`,
  };
  if (cfg.note) {
    details["备注"] = cfg.note;
  }

  return {
    id,
    category: "renewal",
    name: cfg.name,
    target: cfg.vendor ?? cfg.expires_at,
    status,
    metric,
    summary: summaryParts.join(" · "),
    ratio,
    details,
    durationMs: Date.now() - start,
    checkedAt,
    urgency:
      status === "crit"
        ? 10 + Math.max(0, daysLeft)
        : status === "warn"
        ? 100 + daysLeft
        : 500 + daysLeft,
  };
}
