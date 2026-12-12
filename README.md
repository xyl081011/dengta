# 🏮 灯塔 Dengta

> **类似 Spotlight / Raycast 的开发者余额与到期全局快捷键浮窗 & 终端雷达**
> 在浏览器、VS Code、微信等**任意 App 里按下自定义全局快捷键（默认 `⌥ D`）**，半透明毛玻璃浮窗瞬间弹出，一眼看完 **AI API 余额、SSL 证书到期、域名到期、线上探活与服务器续费倒计时**；告急自动推送到 **飞书 / 钉钉 / 企业微信 / Bark / Server酱**。

[![GitHub Stars](https://img.shields.io/github/stars/xyl081011/dengta?style=social)](https://github.com/xyl081011/dengta)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![macOS HUD](https://img.shields.io/badge/macOS-Spotlight%20浮窗-blueviolet.svg)](#%EF%B8%8F-桌面全局快捷键浮窗推荐)

---

## ⌨️ 桌面全局快捷键浮窗（推荐）

不用切终端、不用敲命令，像 Raycast / Spotlight 一样随时按一下就看，按 `Esc` 秒收起：

```bash
git clone https://github.com/xyl081011/dengta.git
cd dengta
npm install && npm run build
node dist/cli.js hud --demo   # 首次自动编译 macOS 原生 Dengta.app 并弹出毛玻璃浮窗
```

* **任意 App 秒呼出**：基于 macOS 原生 Carbon 全局热键（**无需授权辅助功能权限**），默认按 `⌥ D` 随时弹出/隐藏；菜单栏常驻 `🏮` 图标与实时告急角标。
* **可视化一键自定义快捷键**：点击浮窗右上角 `[ ⌥ D ]` 快捷键徽章，直接按下你想绑定的新组合键（如 `⌘ ⇧ D`、`⌃ ⌥ K`、`⌥ Space`）即可实时生效并持久保存；也支持命令修改：
  ```bash
  dengta hotkey "cmd+shift+d"
  ```
* **开箱即用细节**：实时搜索过滤、分类胶囊、点击/上下键展开详情透视、一键切换 LIVE/DEMO、一键测试推送、支持开启开机自动启动。

---

## ✨ 为什么做「灯塔」？

做独立开发或日常维护项目时，你的资产往往散落在十几个后台里：
- **AI 余额分散**：DeepSeek、硅基流动、Kimi（Moonshot）、OpenRouter、自建 New-API 中转站……总要挨个登录扫码查余额，直到线上接口报 402 才发现欠费。
- **到期防不胜防**：SSL 证书 90 天一过期、`.cn` / `.com` 域名忘记续费、阿里云/腾讯云服务器到期没领券、Apple 开发者账号突然掉线。
- **海外工具水土不服**：现有监控大多偏重英文生态，既不支持国内大模型余额，也没内置飞书卡片、钉钉加签、企业微信、Server酱和 Bark 推送。

**灯塔 Dengta** 把这些全部收进一个**轻量、零数据库、单配置文件、纯本地运行**的终端 CLI + 交互式 TUI 仪表盘里。

---

## 🚀 核心特性

| 模块 | 支持内容 | 亮点 |
| :--- | :--- | :--- |
| **🤖 AI API 余额** | DeepSeek、硅基流动 (SiliconFlow)、月之暗面 (Kimi)、OpenRouter、New-API / One-API、任意自定义 JSON 接口 | 区分充值/赠金余额、低余额进度条预警、支持 `${ENV_VAR}` 绝不明文存密钥 |
| **🔒 SSL 证书** | 任意 HTTPS / TLS 域名与自定义端口 | 零 API Key，实时提取到期日、颁发机构、SAN 数量与 TLS 版本 |
| **🌐 域名到期** | `.com` / `.cn` / `.net` / `.org` / `.dev` / `.ai` / `.io` 等 | **RDAP + WHOIS 双引擎**自动回退，完美支持 CNNIC `.cn` 域名 |
| **⚡ 服务探活** | 任意 HTTP/HTTPS 接口与页面 | 状态码校验、响应关键字断言、慢响应耗时告警 |
| **📅 续费倒计时** | 阿里云/腾讯云 ECS、Apple 开发者账号、SaaS 订阅、备案等 | 周期成本标注 + 提前预警 |
| **📣 国内全渠道告警** | 飞书（彩色卡片 + 加签）、钉钉（Markdown + 加签）、企业微信、Bark、Server酱 (Turbo/SC3)、Telegram、自定义 Webhook | 默认“仅告警时推送”，不打扰日常；支持一键 `notify-test` 联调 |
| **🖥️ 双形态体验** | **交互式 TUI 看板** + **静态 CLI / JSON 输出** | CJK 中文等宽精确对齐，既能当日常终端看板，也能零改造跑进 GitHub Actions / Cron |

---

## ⚡ 3 秒上手体验

无需任何配置或 API Key，直接体验内置演示数据：

```bash
# 本地构建后运行
npm install && npm run build
node dist/cli.js demo

# （发布到 npm 后，全世界用户只需一行：）
npx dengta-cli demo
```

创建你自己的配置文件并立刻跑一次真实的 SSL / 域名 / HTTP 巡检：

```bash
dengta init
dengta check
```

---

## 🎮 交互式 TUI 快捷键

直接运行 `dengta`（或 `dengta tui`）进入交互仪表盘：

| 按键 | 功能 |
| :--- | :--- |
| `↑` / `↓` 或 `j` / `k` | 上下选择监控项，底部实时展开**详情透视面板** |
| `Tab` / `←` `→` 或 `1`～`6` | 按分类切换（全部 / AI余额 / SSL证书 / 域名 / 探活 / 续费） |
| `a` | 一键筛选**仅看告警项**（预警 / 告急 / 异常） |
| `r` | 并发重新刷新全部目标 |
| `n` | 手动推送当前报表到所有已配置渠道 |
| `d` | 在真实配置与 DEMO 演示数据间切换 |
| `q` 或 `Ctrl+C` | 退出看板 |

---

## 🛠️ 常用命令行用法

```bash
# 1. 在当前目录生成 dengta.yaml（加 -g 生成到 ~/.config/dengta/config.yaml）
dengta init

# 2. 检查配置与环境变量是否齐全
dengta doctor

# 3. 执行巡检并在终端打印彩色报表
dengta check

# 4. 只输出异常/预警项，或输出 JSON 供脚本二次处理
dengta check --only-alerts
dengta check --json

# 5. 巡检 + 触发飞书/钉钉/企微/Bark 告警推送（仅存在告警时推送）
dengta check --notify

# 6. 无论是否正常，强制发送巡检日报（适合每天早上 9 点定时汇总）
dengta check --force-notify

# 7. 测试所有通知渠道是否配置正确
dengta notify-test
```

---

## ⚙️ 配置说明（`dengta.yaml`）

支持在配置中使用 `${ENV_VAR}` 或 `${ENV_VAR:-默认值}`，程序会自动读取系统环境变量以及当前目录的 `.env` 文件，**方便直接把配置文件提交到私有仓库而不泄露密钥**。

完整示例见 [`dengta.example.yaml`](./dengta.example.yaml)。

### 支持的 AI 余额配置片段

```yaml
ai:
  - name: DeepSeek 官方
    provider: deepseek
    api_key: ${DEEPSEEK_API_KEY}
    warn_below: 20
    crit_below: 5

  - name: 硅基流动 SiliconFlow
    provider: siliconflow
    api_key: ${SILICONFLOW_API_KEY}
    warn_below: 15
    crit_below: 5

  - name: 月之暗面 Kimi
    provider: moonshot
    api_key: ${MOONSHOT_API_KEY}
    warn_below: 20
    crit_below: 5

  - name: OpenRouter
    provider: openrouter
    api_key: ${OPENROUTER_API_KEY}
    warn_below: 10
    crit_below: 2

  - name: 自建 New-API 中转站
    provider: newapi
    base_url: https://your-relay.example.com
    api_key: ${NEWAPI_ACCESS_TOKEN}
    user_id: 1
    quota_per_unit: 500000
    currency: USD
    warn_below: 5
    crit_below: 1

  # 万能自定义适配器：只要是返回 JSON 的余额接口都能接！
  - name: 自定义平台
    provider: custom
    url: https://api.example.com/v1/user/balance
    headers:
      Authorization: "Bearer ${CUSTOM_KEY}"
    balance_path: data.balance
    currency: CNY
    warn_below: 10
    crit_below: 3
```

---

## ⏰ 零成本定时巡检（GitHub Actions）

把 [`examples/github-actions-monitor.yml`](./examples/github-actions-monitor.yml) 复制到你自己的私有仓库 `.github/workflows/`，在仓库 **Settings -> Secrets** 里填好 API Key 和飞书/钉钉/Bark Webhook，每天早上 9 点自动巡检并把告警推送到手机。

---

## 🗺️ Roadmap

- [x] DeepSeek / 硅基流动 / Moonshot / OpenRouter / New-API / 自定义 JSON 余额查询
- [x] SSL 证书 + RDAP/WHOIS 域名到期 + HTTP 探活 + 手动续费倒计时
- [x] 飞书（彩色卡片+加签）/ 钉钉 / 企业微信 / Bark / Server酱 / Telegram 推送
- [x] 交互式全屏 TUI 仪表盘（CJK 精准排版）
- [ ] 阿里云 / 腾讯云官方账单余额与 ECS 到期自动拉取
- [ ] 历史余额消耗趋势图（本地 SQLite 记录每日快照）
- [ ] 导出月度/年度固定支出成本汇总

---

## 🤝 参与贡献

欢迎提 Issue 建议接入新的国内大模型/云平台余额接口，或提交 PR！如果这个小工具帮你在证书过期或 API 欠费前拉了你一把，欢迎点一颗 **Star ⭐** 支持一下。
