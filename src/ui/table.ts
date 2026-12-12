import type { CheckResult, RunSummary } from "../types.js";
import {
  ansi,
  boxBottom,
  boxLine,
  boxSep,
  boxTop,
  padEndVisual,
  padStartVisual,
  renderBar,
  renderCategoryTag,
  renderStatusBadge,
  truncateVisual,
  visualWidth,
} from "./ansi.js";

export interface TableRenderOptions {
  onlyAlerts?: boolean;
  isDemo?: boolean;
  configPath?: string;
}

export function renderStaticReport(
  summary: RunSummary,
  options: TableRenderOptions = {}
): string {
  const termWidth = Math.max(78, Math.min(process.stdout.columns || 104, 118));
  const inner = termWidth - 2;

  const rows: CheckResult[] = options.onlyAlerts
    ? summary.results.filter((r) => r.status !== "ok")
    : summary.results;

  const lines: string[] = [];

  const modeTag = options.isDemo
    ? ansi.bgWarn(" DEMO 演示模式 ")
    : ansi.bgOk(" LIVE 实时巡检 ");

  const title = `${ansi.bold(ansi.brightCyan("🏮 灯塔 Dengta"))} ${ansi.fgMuted("开发者余额与到期雷达")} ${modeTag}`;
  lines.push(boxTop(title, inner));

  const statLine =
    `  总计 ${ansi.bold(String(summary.total))} 项  │  ` +
    `${ansi.brightGreen(`● 正常 ${summary.ok}`)}  ` +
    `${ansi.brightYellow(`▲ 预警 ${summary.warn}`)}  ` +
    `${ansi.brightRed(`✖ 告急 ${summary.crit}`)}  ` +
    `${ansi.magenta(`! 异常 ${summary.error}`)}  │  ` +
    ansi.fgMuted(`耗时 ${summary.durationMs}ms`);
  lines.push(boxLine(statLine, inner));
  lines.push(boxSep(inner));

  // Responsive column widths (looks crisp on both 80-col and wide terminals)
  const compact = inner < 96;
  const sep = compact ? " " : "  ";
  const wStatus = 6;
  const wCat = 7;
  const wName = compact ? 17 : 22;
  const wMetric = 12;
  const wBar = compact ? 8 : 10;
  const usedCols = 2 + wStatus + wCat + wName + wMetric + wBar + sep.length * 5;
  const wSummary = Math.max(8, inner - usedCols - 1);

  const header =
    "  " +
    padEndVisual(ansi.fgMuted("状态"), wStatus) +
    sep +
    padEndVisual(ansi.fgMuted("分类"), wCat) +
    sep +
    padEndVisual(ansi.fgMuted("监控项"), wName) +
    sep +
    padStartVisual(ansi.fgMuted("当前值"), wMetric) +
    sep +
    padEndVisual(ansi.fgMuted("余量"), wBar) +
    sep +
    padEndVisual(ansi.fgMuted("详情摘要"), wSummary);

  lines.push(boxLine(header, inner));
  lines.push(boxSep(inner));

  if (rows.length === 0) {
    const emptyMsg = options.onlyAlerts
      ? ansi.brightGreen("  ✓ 当前所有监控项均处于正常状态，无预警或告急项目。")
      : ansi.fgMuted("  (未配置任何监控项，请检查 dengta.yaml)");
    lines.push(boxLine(emptyMsg, inner));
  } else {
    for (const r of rows) {
      const metricColored =
        r.status === "ok"
          ? ansi.brightWhite(r.metric)
          : r.status === "warn"
          ? ansi.brightYellow(ansi.bold(r.metric))
          : r.status === "crit"
          ? ansi.brightRed(ansi.bold(r.metric))
          : ansi.magenta(r.metric);

      const line =
        "  " +
        padEndVisual(renderStatusBadge(r.status), wStatus) +
        sep +
        padEndVisual(renderCategoryTag(r.category), wCat) +
        sep +
        padEndVisual(truncateVisual(r.name, wName), wName) +
        sep +
        padStartVisual(metricColored, wMetric) +
        sep +
        renderBar(r.ratio, wBar, r.status) +
        sep +
        padEndVisual(ansi.fgMuted(truncateVisual(r.summary, wSummary)), wSummary);

      lines.push(boxLine(line, inner));
    }
  }

  lines.push(boxSep(inner));
  const checkedTime = new Date(summary.checkedAt).toLocaleString("zh-CN", { hour12: false });
  const footerRight = `更新于 ${checkedTime}  `;
  const maxLeft = Math.max(12, inner - visualWidth(footerRight) - 2);
  const footerLeftRaw = options.configPath
    ? `  配置: ${options.configPath}`
    : `  提示: "dengta init" 创建配置 · "dengta tui" 交互看板`;
  const footerLeft = truncateVisual(footerLeftRaw, maxLeft);
  const gap = Math.max(1, inner - visualWidth(footerLeft) - visualWidth(footerRight));
  lines.push(
    boxLine(ansi.fgMuted(footerLeft) + " ".repeat(gap) + ansi.fgMuted(footerRight), inner)
  );
  lines.push(boxBottom(inner));

  return lines.join("\n");
}
