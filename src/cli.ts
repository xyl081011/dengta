#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  STARTER_CONFIG_TEMPLATE,
  getUserConfigPath,
  loadConfig,
  resolveConfigPath,
} from "./config.js";
import {
  formatHotkeySymbols,
  loadHotkeyPref,
  saveHotkeyPref,
} from "./hotkey.js";
import { runAllChecks } from "./runner.js";
import { buildDemoSummary } from "./demo.js";
import { dispatchNotifications } from "./notifiers/index.js";
import { renderStaticReport } from "./ui/table.js";
import { startTUI } from "./ui/tui.js";
import { ansi } from "./ui/ansi.js";

const VERSION = "0.1.0";

interface ParsedArgs {
  command: string;
  positionals: string[];
  configPath?: string;
  json: boolean;
  notify: boolean;
  forceNotify: boolean;
  onlyAlerts: boolean;
  failOnWarn: boolean;
  failOnCrit: boolean;
  globalInit: boolean;
  forceOverwrite: boolean;
  demoMode: boolean;
  help: boolean;
  version: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  const args: ParsedArgs = {
    command: "",
    positionals: [],
    json: false,
    notify: false,
    forceNotify: false,
    onlyAlerts: false,
    failOnWarn: false,
    failOnCrit: false,
    globalInit: false,
    forceOverwrite: false,
    demoMode: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      args.help = true;
    } else if (token === "-v" || token === "--version") {
      args.version = true;
    } else if (token === "-c" || token === "--config") {
      args.configPath = argv[++i];
    } else if (token.startsWith("--config=")) {
      args.configPath = token.slice("--config=".length);
    } else if (token === "--json") {
      args.json = true;
    } else if (token === "--notify") {
      args.notify = true;
    } else if (token === "--force-notify") {
      args.notify = true;
      args.forceNotify = true;
    } else if (token === "--only-alerts") {
      args.onlyAlerts = true;
    } else if (token === "--fail-on-warn") {
      args.failOnWarn = true;
    } else if (token === "--fail-on-crit") {
      args.failOnCrit = true;
    } else if (token === "--global" || token === "-g") {
      args.globalInit = true;
    } else if (token === "--force" || token === "-f") {
      args.forceOverwrite = true;
    } else if (token === "--demo") {
      args.demoMode = true;
    } else if (!token.startsWith("-")) {
      if (!args.command) {
        args.command = token;
      } else {
        args.positionals.push(token);
      }
    }
  }

  return args;
}

function printHelp(): void {
  console.log(`
${ansi.bold(ansi.brightCyan("🏮 灯塔 Dengta"))} ${ansi.fgMuted(`v${VERSION}`)} — 桌面全局快捷键浮窗 & 终端余额到期雷达
任意 App 按自定义全局快捷键弹出 Spotlight 风格悬浮卡片，一眼查看 AI 余额 / SSL / 域名 / 探活

${ansi.bold("用法:")}
  dengta [命令] [选项]

${ansi.bold("命令:")}
  ${ansi.brightCyan("hud")}           启动 macOS 全局快捷键悬浮窗 & 菜单栏常驻 App（支持任意 App 秒呼出）
  ${ansi.brightCyan("hotkey [组合]")} 查看或修改全局快捷键（如 dengta hotkey "cmd+shift+d"）
  ${ansi.brightCyan("tui")}           启动交互式终端仪表盘（默认命令）
  ${ansi.brightCyan("check")}         执行一次巡检并输出报表（适合 Cron / GitHub Actions）
  ${ansi.brightCyan("demo")}          无需配置，直接启动内置演示数据体验看板
  ${ansi.brightCyan("init")}          生成开箱即用的 dengta.yaml 配置文件
  ${ansi.brightCyan("notify-test")}   向所有已配置渠道发送一条测试告警消息
  ${ansi.brightCyan("doctor")}        校验配置文件、环境变量与监控项数量

${ansi.bold("选项:")}
  -c, --config <path>   指定配置文件路径（默认查找 ./dengta.yaml 或 ~/.config/dengta/config.yaml）
  --demo                配合 hud 使用，启动后默认展示演示数据
  --json                以 JSON 格式输出（适用于 check / demo）
  --only-alerts         仅展示预警、告急和异常项目
  --notify              巡检完成后触发告警推送（默认仅存在告警时推送）
  --force-notify        无论是否告警都强制推送完整巡检摘要
  --fail-on-crit        存在告急/异常项时返回非零退出码（用于 CI 拦截）
  --fail-on-warn        存在预警/告急/异常项时返回非零退出码
  -g, --global          配合 init 使用，将配置生成到 ~/.config/dengta/config.yaml
  -f, --force           配合 init 使用，覆盖已有配置文件
  -v, --version         显示版本号
  -h, --help            显示帮助信息

${ansi.bold("快速体验:")}
  dengta hud                            # 启动 Spotlight 风格桌面浮窗（默认按 ⌥ D 随时呼出）
  dengta hotkey "cmd+shift+d"           # 修改全局快捷键并立即生效
  dengta demo                           # 3 秒体验终端交互式演示看板
  dengta init && dengta check           # 生成配置并跑一次真实 SSL/域名/HTTP 巡检
`);
}

async function handleInit(args: ParsedArgs): Promise<void> {
  const targetPath = args.globalInit
    ? getUserConfigPath()
    : path.resolve(process.cwd(), args.configPath ?? "dengta.yaml");

  if (fs.existsSync(targetPath) && !args.forceOverwrite) {
    console.error(
      ansi.yellow(`配置文件已存在: ${targetPath}\n如需覆盖，请添加 --force 参数。`)
    );
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, STARTER_CONFIG_TEMPLATE, "utf8");
  console.log(ansi.brightGreen(`✓ 已生成配置文件: ${targetPath}`));
  console.log(
    ansi.fgMuted(
      `下一步:\n  1. 运行 "dengta check" 立即体验免密钥的 SSL / 域名 / HTTP 巡检\n  2. 打开配置文件按需取消 AI 余额与飞书/钉钉推送的注释`
    )
  );
}

async function handleDoctor(args: ParsedArgs): Promise<void> {
  const loaded = loadConfig(args.configPath);
  const c = loaded.config;
  console.log(`${ansi.brightCyan("🏮 灯塔配置体检")}`);
  console.log(`  配置文件: ${ansi.brightWhite(loaded.path)}`);
  console.log(`  AI 余额监控: ${c.ai?.length ?? 0} 项`);
  console.log(`  SSL 证书监控: ${c.ssl?.length ?? 0} 项`);
  console.log(`  域名到期监控: ${c.domains?.length ?? 0} 项`);
  console.log(`  HTTP 服务探活: ${c.http?.length ?? 0} 项`);
  console.log(`  手动续费倒计时: ${c.renewals?.length ?? 0} 项`);
  console.log(`  告警推送渠道: ${c.notifiers?.length ?? 0} 个`);

  if (loaded.missingEnvVars.length > 0) {
    console.log(
      ansi.brightYellow(
        `\n▲ 检测到未设置的环境变量: ${loaded.missingEnvVars.join(", ")}`
      )
    );
    console.log(ansi.fgMuted("  请在终端 export 或写入当前目录的 .env 文件中。"));
  } else {
    console.log(ansi.brightGreen("\n✓ 所有引用的环境变量均已就绪！"));
  }
}

async function handleNotifyTest(args: ParsedArgs): Promise<void> {
  const loaded = loadConfig(args.configPath);
  const notifiers = loaded.config.notifiers ?? [];
  if (notifiers.length === 0) {
    console.error(ansi.yellow("配置文件中未配置任何 notifiers 推送渠道。"));
    process.exitCode = 1;
    return;
  }

  console.log(ansi.fgMuted(`正在向 ${notifiers.length} 个渠道发送测试消息...`));
  const demo = buildDemoSummary();
  const outcomes = await dispatchNotifications(notifiers, demo, {
    onlyOnAlert: false,
    forceAllItems: false,
  });

  let hasFailure = false;
  for (const o of outcomes) {
    if (o.ok) {
      console.log(`  ${ansi.brightGreen("✓")} ${o.channel}: ${o.message}`);
    } else {
      hasFailure = true;
      console.log(`  ${ansi.brightRed("✖")} ${o.channel}: ${o.message}`);
    }
  }
  if (hasFailure) process.exitCode = 1;
}

async function handleCheck(args: ParsedArgs): Promise<void> {
  const loaded = loadConfig(args.configPath);
  const summary = await runAllChecks(loaded.config);

  if (args.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(
      renderStaticReport(summary, {
        onlyAlerts: args.onlyAlerts,
        isDemo: false,
        configPath: loaded.path,
      })
    );
    if (loaded.missingEnvVars.length > 0) {
      console.log(
        ansi.yellow(
          `提示：以下环境变量未设置，可能导致部分项检测失败 -> ${loaded.missingEnvVars.join(", ")}`
        )
      );
    }
  }

  if (args.notify) {
    const notifiers = loaded.config.notifiers ?? [];
    if (notifiers.length === 0) {
      if (!args.json) {
        console.log(ansi.fgMuted("未配置 notifiers，跳过推送。"));
      }
    } else {
      const onlyOnAlert = args.forceNotify
        ? false
        : loaded.config.settings?.notify_only_on_alert ?? true;
      const outcomes = await dispatchNotifications(notifiers, summary, {
        onlyOnAlert,
        forceAllItems: args.forceNotify,
      });
      if (!args.json && outcomes.length > 0) {
        console.log(ansi.bold("\n推送结果:"));
        for (const o of outcomes) {
          console.log(
            `  ${o.ok ? ansi.brightGreen("✓") : ansi.brightRed("✖")} ${o.channel}: ${o.message}`
          );
        }
      } else if (!args.json && outcomes.length === 0) {
        console.log(ansi.fgMuted("\n全部状态正常，按配置跳过告警推送（如需强制推送请加 --force-notify）。"));
      }
    }
  }

  if (args.failOnCrit && (summary.crit > 0 || summary.error > 0)) {
    process.exitCode = 2;
  } else if (
    args.failOnWarn &&
    (summary.warn > 0 || summary.crit > 0 || summary.error > 0)
  ) {
    process.exitCode = 1;
  }
}

async function handleDemo(args: ParsedArgs): Promise<void> {
  if (args.json) {
    console.log(JSON.stringify(buildDemoSummary(), null, 2));
    return;
  }
  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    console.log(
      renderStaticReport(buildDemoSummary(), {
        onlyAlerts: args.onlyAlerts,
        isDemo: true,
      })
    );
    return;
  }
  let loadedConfig;
  let loadedPath;
  try {
    const found = resolveConfigPath(args.configPath);
    if (found) {
      const loaded = loadConfig(found);
      loadedConfig = loaded.config;
      loadedPath = loaded.path;
    }
  } catch {
    // ignore
  }
  await startTUI({
    config: loadedConfig,
    configPath: loadedPath,
    initialDemo: true,
  });
}

async function handleDefaultTUI(args: ParsedArgs): Promise<void> {
  const found = resolveConfigPath(args.configPath);
  if (!found) {
    if (!process.stdout.isTTY || !process.stdin.isTTY) {
      console.log(
        renderStaticReport(buildDemoSummary(), {
          onlyAlerts: args.onlyAlerts,
          isDemo: true,
        })
      );
      return;
    }
    // Launch directly into Demo TUI if no config exists yet for zero-friction first run!
    await startTUI({ initialDemo: true });
    return;
  }

  const loaded = loadConfig(found);
  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    await handleCheck(args);
    return;
  }

  await startTUI({
    config: loaded.config,
    configPath: loaded.path,
    initialDemo: false,
  });
}

function getPackageRoot(): string {
  const __filename = fileURLToPath(import.meta.url);
  return path.resolve(path.dirname(__filename), "..");
}

function notifyRunningHudReload(): void {
  if (process.platform !== "darwin") return;
  spawnSync(
    "swift",
    [
      "-e",
      'import Foundation; DistributedNotificationCenter.default().postNotificationName(.init("com.dengta.hud.reloadHotkey"), object: nil, userInfo: nil, deliverImmediately: true)',
    ],
    { stdio: "ignore" }
  );
}

async function handleHotkey(args: ParsedArgs): Promise<void> {
  let configHotkey: string | undefined;
  try {
    const found = resolveConfigPath(args.configPath);
    if (found) {
      configHotkey = loadConfig(found).config.settings?.hotkey;
    }
  } catch {
    // ignore
  }

  const input = args.positionals.join("+").trim();
  if (!input) {
    const current = loadHotkeyPref(configHotkey);
    console.log(`${ansi.brightCyan("⌨️  当前全局浮窗快捷键:")} ${ansi.bold(formatHotkeySymbols(current))} ${ansi.fgMuted(`(${current})`)}`);
    console.log(
      ansi.fgMuted(
        `修改方式：\n  1. 命令行修改：dengta hotkey "cmd+shift+d"\n  2. 浮窗内改键：按当前快捷键弹出灯塔，点击右上角快捷键按钮直接录制新键位`
      )
    );
    return;
  }

  const saved = saveHotkeyPref(input);
  notifyRunningHudReload();
  console.log(
    ansi.brightGreen(
      `✓ 全局快捷键已更新为 ${ansi.bold(formatHotkeySymbols(saved.normalized))} (${saved.normalized})`
    )
  );
  console.log(ansi.fgMuted(`  已保存到 ${saved.path}（若浮窗正在运行，已自动热更新生效）`));
}

async function handleHud(args: ParsedArgs): Promise<void> {
  if (process.platform !== "darwin") {
    console.error(
      ansi.yellow("桌面原生全局快捷键浮窗目前仅支持 macOS；其他系统请使用 `dengta tui`。")
    );
    process.exitCode = 1;
    return;
  }

  const root = getPackageRoot();
  const appPath = path.join(root, "macos", "Dengta.app");
  const buildScript = path.join(root, "macos", "build.sh");

  if (!fs.existsSync(appPath)) {
    if (!fs.existsSync(buildScript)) {
      throw new Error(`未找到 macOS 浮窗构建脚本: ${buildScript}`);
    }
    console.log(ansi.brightCyan("🔨 首次启动，正在编译原生 macOS 浮窗应用 Dengta.app..."));
    const buildRes = spawnSync("bash", [buildScript], { stdio: "inherit", cwd: root });
    if (buildRes.status !== 0) {
      throw new Error("编译 Dengta.app 失败，请确认本机已安装 Xcode Command Line Tools (swiftc)。");
    }
  }

  const foundConfig = resolveConfigPath(args.configPath);
  const currentHotkey = loadHotkeyPref();
  const launchEnv: NodeJS.ProcessEnv = {
    ...process.env,
    DENGTA_CLI_PATH: path.join(root, "dist", "cli.js"),
    DENGTA_NODE_BIN: process.execPath,
    DENGTA_WORK_DIR: process.cwd(),
  };
  if (foundConfig) {
    launchEnv.DENGTA_CONFIG_PATH = foundConfig;
  }
  if (args.demoMode) {
    launchEnv.DENGTA_INITIAL_DEMO = "1";
  }

  // Launch the app binary detached so env vars pass through cleanly
  const appExec = path.join(appPath, "Contents", "MacOS", "DengtaHUD");
  const child = spawn(appExec, ["--show"], {
    env: launchEnv,
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  console.log(
    ansi.brightGreen(
      `🏮 灯塔桌面悬浮窗已启动！现在在任意软件按下 ${ansi.bold(formatHotkeySymbols(currentHotkey))} 即可秒弹查看（点击浮窗右上角快捷键可直接自定义改键）。`
    )
  );
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.version) {
    console.log(`dengta v${VERSION}`);
    return;
  }
  if (args.help) {
    printHelp();
    return;
  }

  try {
    switch (args.command) {
      case "":
      case "tui":
        await handleDefaultTUI(args);
        break;
      case "hud":
        await handleHud(args);
        break;
      case "hotkey":
        await handleHotkey(args);
        break;
      case "check":
        await handleCheck(args);
        break;
      case "demo":
        await handleDemo(args);
        break;
      case "init":
        await handleInit(args);
        break;
      case "doctor":
        await handleDoctor(args);
        break;
      case "notify-test":
        await handleNotifyTest(args);
        break;
      default:
        console.error(ansi.red(`未知命令: "${args.command}"\n`));
        printHelp();
        process.exitCode = 1;
    }
  } catch (err) {
    console.error(ansi.brightRed(`错误: ${err instanceof Error ? err.message : String(err)}`));
    process.exitCode = 1;
  }
}

void main();
