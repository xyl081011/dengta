import type { Category, CheckResult, DengtaConfig, RunSummary } from "../types.js";
import { runAllChecks } from "../runner.js";
import { buildDemoSummary } from "../demo.js";
import { dispatchNotifications } from "../notifiers/index.js";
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

type TabKey = "all" | Category;

const TABS: Array<{ key: TabKey; label: string; shortcut: string }> = [
  { key: "all", label: "全部", shortcut: "1" },
  { key: "ai", label: "AI余额", shortcut: "2" },
  { key: "ssl", label: "SSL证书", shortcut: "3" },
  { key: "domain", label: "域名", shortcut: "4" },
  { key: "http", label: "服务探活", shortcut: "5" },
  { key: "renewal", label: "续费倒计时", shortcut: "6" },
];

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export interface TUIOptions {
  config?: DengtaConfig;
  configPath?: string;
  initialDemo?: boolean;
}

export async function startTUI(options: TUIOptions): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('当前终端不是交互式 TTY，请改用 "dengta check" 输出静态报表。');
  }

  let isDemo = options.initialDemo ?? !options.config;
  let activeTab: TabKey = "all";
  let onlyAlerts = false;
  let selectedIndex = 0;
  let scrollOffset = 0;
  let loading = false;
  let progressText = "";
  let toastMessage = "";
  let toastTimer: NodeJS.Timeout | null = null;
  let spinnerIdx = 0;
  let summary: RunSummary = isDemo
    ? buildDemoSummary()
    : {
        total: 0,
        ok: 0,
        warn: 0,
        crit: 0,
        error: 0,
        checkedAt: new Date().toISOString(),
        durationMs: 0,
        results: [],
      };

  function showToast(msg: string, ms = 3200): void {
    toastMessage = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastMessage = "";
      render();
    }, ms);
    render();
  }

  function getFilteredItems(): CheckResult[] {
    return summary.results.filter((r) => {
      if (activeTab !== "all" && r.category !== activeTab) return false;
      if (onlyAlerts && r.status === "ok") return false;
      return true;
    });
  }

  function clampSelection(items: CheckResult[]): void {
    if (items.length === 0) {
      selectedIndex = 0;
      scrollOffset = 0;
      return;
    }
    if (selectedIndex >= items.length) selectedIndex = items.length - 1;
    if (selectedIndex < 0) selectedIndex = 0;
  }

  function render(): void {
    const cols = Math.max(76, Math.min(process.stdout.columns || 108, 128));
    const rows = Math.max(22, process.stdout.rows || 32);
    const inner = cols - 2;
    const items = getFilteredItems();
    clampSelection(items);

    const out: string[] = [];

    // Header
    const modeBadge = isDemo
      ? ansi.bgWarn(" DEMO 演示 ")
      : ansi.bgOk(" LIVE 实时 ");
    const spinner = loading
      ? ansi.brightCyan(` ${SPINNER_FRAMES[spinnerIdx % SPINNER_FRAMES.length]} ${progressText || "巡检中..."}`)
      : "";
    const topTitle = `${ansi.bold(ansi.brightCyan("🏮 灯塔 Dengta"))} ${ansi.fgMuted("终端余额与到期雷达")} ${modeBadge}${spinner}`;
    out.push(boxTop(topTitle, inner));

    // Summary stats bar
    const compact = inner < 96;
    const stats =
      `  总计 ${ansi.bold(String(summary.total))} │ ` +
      `${ansi.brightGreen(`●正常 ${summary.ok}`)}  ` +
      `${ansi.brightYellow(`▲预警 ${summary.warn}`)}  ` +
      `${ansi.brightRed(`✖告急 ${summary.crit}`)}  ` +
      `${ansi.magenta(`!异常 ${summary.error}`)}` +
      (onlyAlerts ? `  ${ansi.bgCrit(" 仅告警 ")}` : "");
    const timeLabel = ansi.fgMuted(
      `${new Date(summary.checkedAt).toLocaleTimeString("zh-CN", { hour12: false })} (${summary.durationMs}ms)  `
    );
    const statsGap = Math.max(1, inner - visualWidth(stats) - visualWidth(timeLabel));
    out.push(boxLine(stats + " ".repeat(statsGap) + timeLabel, inner));

    // Tab bar
    const shortLabels: Record<TabKey, string> = {
      all: "全部",
      ai: "AI",
      ssl: "SSL",
      domain: "域名",
      http: "探活",
      renewal: "续费",
    };
    const tabParts = TABS.map((t) => {
      const count =
        t.key === "all"
          ? summary.results.length
          : summary.results.filter((r) => r.category === t.key).length;
      const lbl = compact ? shortLabels[t.key] : t.label;
      const text = ` ${t.shortcut}:${lbl}(${count}) `;
      return t.key === activeTab ? ansi.bgTabActive(text) : ansi.fgMuted(text);
    });
    out.push(boxLine("  " + tabParts.join(compact ? "" : " "), inner));
    out.push(boxSep(inner));

    // Responsive column layout
    const sep = compact ? " " : "  ";
    const wStatus = 6;
    const wCat = 7;
    const wName = compact ? 17 : 22;
    const wMetric = 12;
    const wBar = compact ? 8 : 10;
    const usedCols = 3 + wStatus + wCat + wName + wMetric + wBar + sep.length * 5;
    const wSummary = Math.max(8, inner - usedCols - 1);

    const headerRow =
      "   " +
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
      padEndVisual(ansi.fgMuted("摘要"), wSummary);
    out.push(boxLine(headerRow, inner));
    out.push(boxSep(inner));

    // Calculate list viewport height (leave room for header 6 + detail panel 8 + footer 2)
    const detailPanelLines = 6;
    const listHeight = Math.max(5, rows - 6 - detailPanelLines - 4);

    if (selectedIndex < scrollOffset) scrollOffset = selectedIndex;
    if (selectedIndex >= scrollOffset + listHeight) {
      scrollOffset = selectedIndex - listHeight + 1;
    }

    const visibleItems = items.slice(scrollOffset, scrollOffset + listHeight);

    if (items.length === 0) {
      out.push(
        boxLine(
          loading
            ? ansi.brightCyan("  正在并发执行各项检测，请稍候...")
            : ansi.fgMuted("  当前筛选条件下没有监控项（按 1 切换全部，或按 a 取消“仅看告警”）"),
          inner
        )
      );
      for (let i = 1; i < listHeight; i++) {
        out.push(boxLine("", inner));
      }
    } else {
      for (let i = 0; i < listHeight; i++) {
        const item = visibleItems[i];
        if (!item) {
          out.push(boxLine("", inner));
          continue;
        }
        const absoluteIdx = scrollOffset + i;
        const isSelected = absoluteIdx === selectedIndex;
        const pointer = isSelected ? ansi.brightCyan("❯") : " ";

        const metricText =
          item.status === "ok"
            ? ansi.brightWhite(item.metric)
            : item.status === "warn"
            ? ansi.brightYellow(ansi.bold(item.metric))
            : item.status === "crit"
            ? ansi.brightRed(ansi.bold(item.metric))
            : ansi.magenta(item.metric);

        const rowStr =
          ` ${pointer} ` +
          padEndVisual(renderStatusBadge(item.status), wStatus) +
          sep +
          padEndVisual(renderCategoryTag(item.category), wCat) +
          sep +
          padEndVisual(
            isSelected
              ? ansi.bold(ansi.brightWhite(truncateVisual(item.name, wName)))
              : truncateVisual(item.name, wName),
            wName
          ) +
          sep +
          padStartVisual(metricText, wMetric) +
          sep +
          renderBar(item.ratio, wBar, item.status) +
          sep +
          padEndVisual(ansi.fgMuted(truncateVisual(item.summary, wSummary)), wSummary);

        out.push(boxLine(rowStr, inner, isSelected));
      }
    }

    // Detail inspector panel
    out.push(boxSep(inner));
    const current = items[selectedIndex];
    if (!current) {
      out.push(boxLine(ansi.fgMuted("  详情面板：选择任意监控项查看完整字段"), inner));
      for (let i = 1; i < detailPanelLines; i++) out.push(boxLine("", inner));
    } else {
      const detailHeader =
        `  ${ansi.bold(ansi.fgAccent("◈ 详情透视"))}  ` +
        `${ansi.bold(current.name)}  ${ansi.fgMuted(`(${truncateVisual(current.target, Math.max(20, inner - 36))})`)}`;
      out.push(boxLine(detailHeader, inner));

      const entries = Object.entries(current.details);
      // Display 2 columns per line to fit richly in compact space
      const pairWidth = Math.floor((inner - 6) / 2);
      const maxPairs = (detailPanelLines - 1) * 2;
      const shown = entries.slice(0, maxPairs);

      for (let rowIdx = 0; rowIdx < detailPanelLines - 1; rowIdx++) {
        const left = shown[rowIdx * 2];
        const right = shown[rowIdx * 2 + 1];
        const leftStr = left
          ? padEndVisual(
              `${ansi.fgMuted(left[0] + ":")} ${truncateVisual(left[1], Math.max(8, pairWidth - visualWidth(left[0]) - 3))}`,
              pairWidth
            )
          : padEndVisual("", pairWidth);
        const rightStr = right
          ? padEndVisual(
              `${ansi.fgMuted(right[0] + ":")} ${truncateVisual(right[1], Math.max(8, pairWidth - visualWidth(right[0]) - 3))}`,
              pairWidth
            )
          : "";
        out.push(boxLine(`  ${leftStr}  ${rightStr}`, inner));
      }
    }

    // Footer keybindings & toast
    out.push(boxSep(inner));
    const footerContent = toastMessage
      ? `  ${ansi.brightCyan("★")} ${ansi.brightWhite(toastMessage)}`
      : `  ${ansi.bold("↑/↓")} 选择  ${ansi.bold("Tab/1-6")} 分类  ${ansi.bold("a")} 仅看告警  ${ansi.bold("r")} 刷新  ${ansi.bold("n")} 推送测试  ${ansi.bold("d")} 演示切换  ${ansi.bold("q")} 退出`;
    out.push(boxLine(footerContent, inner));
    out.push(boxBottom(inner));

    // Clear and draw from top-left
    process.stdout.write("\x1b[H\x1b[2J" + out.join("\n"));
  }

  async function refresh(): Promise<void> {
    if (loading) return;
    if (isDemo || !options.config) {
      summary = buildDemoSummary();
      showToast("已刷新演示数据（按 d 可切换到真实配置，需先运行 dengta init）");
      return;
    }

    loading = true;
    progressText = "准备巡检...";
    render();

    try {
      summary = await runAllChecks(options.config, {
        onProgress: (done, total, latest) => {
          progressText = `${done}/${total} · ${latest.name}`;
          render();
        },
      });
      loading = false;
      progressText = "";
      showToast(`巡检完成：共 ${summary.total} 项，耗时 ${summary.durationMs}ms`);
    } catch (err) {
      loading = false;
      progressText = "";
      showToast(`刷新失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function triggerNotify(): Promise<void> {
    if (!options.config?.notifiers || options.config.notifiers.length === 0) {
      showToast("未配置任何推送渠道（请在 dengta.yaml 中配置 notifiers）");
      return;
    }
    showToast("正在推送当前报告到已配置渠道...");
    const outcomes = await dispatchNotifications(options.config.notifiers, summary, {
      onlyOnAlert: false,
      forceAllItems: false,
    });
    const okCount = outcomes.filter((o) => o.ok).length;
    const failDetails = outcomes
      .filter((o) => !o.ok)
      .map((o) => `${o.channel}:${o.message}`)
      .join("; ");
    if (okCount === outcomes.length) {
      showToast(`推送成功（${okCount}/${outcomes.length} 个渠道）`);
    } else {
      showToast(`推送完成：成功 ${okCount}/${outcomes.length} · 失败: ${failDetails}`, 5000);
    }
  }

  // Enter alternate screen & raw mode
  process.stdout.write("\x1b[?1049h\x1b[?25l");
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");

  const spinnerTimer = setInterval(() => {
    if (loading) {
      spinnerIdx++;
      render();
    }
  }, 90);

  return new Promise<void>((resolve) => {
    function cleanup(): void {
      clearInterval(spinnerTimer);
      if (toastTimer) clearTimeout(toastTimer);
      process.stdout.off("resize", onResize);
      process.stdin.off("data", onKey);
      try {
        process.stdin.setRawMode(false);
      } catch {
        // ignore
      }
      process.stdin.pause();
      process.stdout.write("\x1b[?25h\x1b[?1049l");
      resolve();
    }

    function onResize(): void {
      render();
    }

    function onKey(chunk: string): void {
      // Ctrl+C or q
      if (chunk === "\u0003" || chunk === "q" || chunk === "Q") {
        cleanup();
        return;
      }

      const items = getFilteredItems();

      // Up / k
      if (chunk === "\x1b[A" || chunk === "k") {
        if (items.length > 0) {
          selectedIndex = (selectedIndex - 1 + items.length) % items.length;
        }
        render();
        return;
      }

      // Down / j
      if (chunk === "\x1b[B" || chunk === "j") {
        if (items.length > 0) {
          selectedIndex = (selectedIndex + 1) % items.length;
        }
        render();
        return;
      }

      // Tab / Right arrow -> next tab
      if (chunk === "\t" || chunk === "\x1b[C" || chunk === "l") {
        const idx = TABS.findIndex((t) => t.key === activeTab);
        activeTab = TABS[(idx + 1) % TABS.length].key;
        selectedIndex = 0;
        scrollOffset = 0;
        render();
        return;
      }

      // Shift+Tab / Left arrow -> prev tab
      if (chunk === "\x1b[Z" || chunk === "\x1b[D" || chunk === "h") {
        const idx = TABS.findIndex((t) => t.key === activeTab);
        activeTab = TABS[(idx - 1 + TABS.length) % TABS.length].key;
        selectedIndex = 0;
        scrollOffset = 0;
        render();
        return;
      }

      // Number shortcuts 1..6
      const numIdx = Number(chunk) - 1;
      if (Number.isInteger(numIdx) && numIdx >= 0 && numIdx < TABS.length) {
        activeTab = TABS[numIdx].key;
        selectedIndex = 0;
        scrollOffset = 0;
        render();
        return;
      }

      // Toggle only alerts
      if (chunk === "a" || chunk === "A") {
        onlyAlerts = !onlyAlerts;
        selectedIndex = 0;
        scrollOffset = 0;
        render();
        return;
      }

      // Refresh
      if (chunk === "r" || chunk === "R") {
        void refresh();
        return;
      }

      // Toggle demo mode
      if (chunk === "d" || chunk === "D") {
        if (!options.config && isDemo) {
          showToast('当前未加载真实配置，请先运行 "dengta init" 创建 dengta.yaml');
          return;
        }
        isDemo = !isDemo;
        selectedIndex = 0;
        scrollOffset = 0;
        if (isDemo) {
          summary = buildDemoSummary();
          showToast("已切换到 DEMO 演示模式");
        } else {
          void refresh();
        }
        return;
      }

      // Send notification test
      if (chunk === "n" || chunk === "N") {
        void triggerNotify();
        return;
      }
    }

    process.stdout.on("resize", onResize);
    process.stdin.on("data", onKey);

    render();
    if (!isDemo && options.config) {
      void refresh();
    }
  });
}
