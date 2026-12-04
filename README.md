# 溯刃 TraceBlade

**REA 的深度静态分析 × Craft Anything 的净室重建，拧成一条可交付的逆向流水线。**

一个目标进，证据链、相似度核对、中文报告、本地面板出。两个引擎各干自己最强的那一半，不做重复建设，也不假装任何一方干过它没干的事。

```
                         ┌──────────────────────────────┐
   目标（网址 / 二进制 /  │  路由：这东西是什么？          │
   APK / Mach-O / .NET /  │  route.mjs 只用文件头 + 目录结构│
   WASM / 固件 / 目录）   │  判断，不猜                     │
                         └───────────────┬──────────────┘
                                         │
              ┌──────────────────────────┴───────────────────────────┐
              │                                                      │
   ┌──────────▼───────────┐                              ┌───────────▼────────────┐
   │  REA（274 工具）      │                              │  Craft Anything（323） │
   │  · Ghidra/IDA 深度     │                              │  · 净室重建 + 逐宽度   │
   │  · ObjC/Swift/Go       │                              │    像素相似度核对      │
   │  · JS/Electron 应用图  │                              │  · 引擎安装（Ghidra/   │
   │  · APK / PE / WASM     │                              │    JADX/apktool/adb）  │
   │  · 每条结论带 ev_ 证据 │                              │  · 调查账本语义        │
   └──────────┬───────────┘                              └───────────┬────────────┘
              │        MCP over stdio（两边都原生支持）              │
              └──────────────────────────┬───────────────────────────┘
                                         ▼
                         ┌──────────────────────────────┐
                         │  统一证据账本 ~/.traceblade   │
                         │  证据原始件 + sha256 + 限制   │
                         └──────────────┬───────────────┘
                                        ▼
                    report.md / report.html / 本地面板 :7311
```

## 为什么不是「又一个逆向工具」

| 能力 | 只有 REA | 只有 Craft | TraceBlade |
|---|---|---|---|
| Ghidra/IDA 深度原生分析（274 个工具、证据 ID） | ✅ | 部分（55 个） | 调度 + 入账 |
| ObjC / Swift 类型与调用图 | ✅ | — | 调度 |
| JS/Electron 静态应用图、特性追踪 | ✅ | 部分 | 调度 |
| **净室重建 + 逐宽度像素相似度** | — | ✅ | 调度 + 门槛判定 |
| 引擎自动安装（Ghidra/JDK/JADX/apktool/adb） | — | ✅ | 调度 |
| **跨引擎统一证据账本（一条证据一个哈希）** | — | — | ✅ |
| **一份中文报告 + 可浏览案件台** | — | 英文为主 | ✅ |
| **发布前守门（密钥/个人信息/归属）** | — | — | ✅ |

说白了：**REA 回答「它是什么」，Craft 回答「我能不能做出一样的东西」，TraceBlade 回答「这两件事的证据在哪、能不能对外说」。**

## 安装

前置：Node.js ≥ 20.11。两个引擎至少要有一个；两个都有才是完整形态。

```bash
# 1) 引擎（任选其一或都装）
npm i -g rea-agents                    # REA，MIT
#   Craft Anything：官方 release 的 craft-anything-cli 放进 PATH
#   （见 github.com/storytold/craft-anything）

# 2) 本工具
git clone https://github.com/li77724121/traceblade.git
cd traceblade && npm link
traceblade doctor
```

`doctor` 会分别报告两个引擎、Craft 的健康检查项、以及 REA 用到的 Ghidra / Java：

```
  ✓ Craft Anything CLI        craft-anything-cli 0.6.1
  ✓ Craft 健康                healthy · ok 16 / warn 0 / fail 0
  ✓ Craft 引擎                ghidra、adb、jadx、apktool、chromium、lldb、java、objdump
  ✓ REA                       7.0.0
  ✓ Ghidra（REA 用）           ~/tools/ghidra_12.2_PUBLIC
  ✓ Java（REA 用）             ~/Library/Application Support/craft-anything/engines/jdk/Home
```

## 五分钟上手

```bash
# 一个网址进：真实捕获 → 设计简报 → 净室重建 → 逐宽度核对 → 入账
traceblade clone https://example.net

# 只想要网页的「长什么样」：捕获 + 设计令牌，不重建（20 秒级）
traceblade clone https://tailwindcss.com --capture-only

# 这东西是什么、该谁上
traceblade plan https://example.org
traceblade plan ./MyApp.app

# 真跑一次深度分析，证据入账本 + 出报告
traceblade learn ./targets/sample.apk --label 我的样本

# 净室重建 + 逐宽度核对（门槛 90%）
traceblade rebuild https://example.net "保持版式与文案结构，输出静态单页" --rounds 1 --min 90

# 看结果
traceblade serve          # http://127.0.0.1:7311
traceblade report         # 重新生成 report.md / report.html
```

## 命令

| 命令 | 作用 |
|---|---|
| `traceblade clone <网址>` | 一条链：拦截真实渲染 → 设计令牌/断点简报 → 净室重建 → 逐宽度核对 → 入账 |
| `traceblade doctor` | 体检：两个引擎、分析器、Java/Ghidra；缺席的会说缺席 |
| `traceblade plan <目标>` | 只路由不执行：类型、引擎、步骤、理由 |
| `traceblade learn <目标>` | 跑真实调用链，证据落 `~/.traceblade/cases/<id>/` |
| `traceblade rebuild <网址> <需求>` | Craft 净室重建；解析逐宽度相似度并按 `--min` 判定 |
| `traceblade report [案件号]` | 重新渲染 `report.md` / `report.html` |
| `traceblade serve [--port 7311]` | 本地面板：案件列表 + 单案件报告 |
| `traceblade guard [目录]` | 发布前守门：密钥、个人信息、许可证归属 |
| `traceblade case list` | 列出案件 |
| `traceblade case rm <案件号> --yes` | 删掉一个案件目录（需显式 `--yes`） |
| `traceblade capabilities` | 两个引擎真实暴露的 597 个工具，按「你想干什么」编成一张能力面 |
| `traceblade call <rea\|craft>:<工具>` | 直调任意一侧任意工具；`--record` 把结果入账 |

## 一条命令走完：clone

![溯刃 clone 报告页：证据链 + 设计简报（三档截图）+ 逐宽度核对](docs/assets/clone-report.png)

`learn` 解决「这东西是什么做的」，`rebuild` 解决「照着做一遍有多像」，
`clone` 把中间缺的那一段补上：**先真的拦住一次渲染**，再从这次渲染里抽设计令牌与断点，
最后才让 builder 重建。顺序反了就会「看着像、结构不对」。

```bash
traceblade clone https://example.net                       # 全套
traceblade clone https://example.net --rounds 2 --min 95   # 更严的门槛、多打磨一轮
traceblade clone https://example.net --widths 1440,390     # 只核对两档
traceblade clone https://example.net --capture-only        # 只要捕获与简报
```

链路里每一步都会入账，失败的那一步也会留下证据和限制说明：

| 段 | 工具 | 落盘 | 失败时 |
|---|---|---|---|
| 拦截渲染 | `web_site_open` | 证据 + `ev_…` | 报错并入账，出报告，退出码 1 |
| 分宽度捕获 | `web_site_capture` | `capture/`（`capture.json`、`page.html`、三张截图） | 缺什么就在简报里写明缺 |
| 设计简报 | 本地纯函数 | `capture/brief.md` + 报告第二章 | 缺令牌就写「未读到」，不猜 |
| 净室重建 | `rebuild` | `build/` | 退出码非 0 时判定不通过 |
| 逐宽度核对 | `rebuild_check` | 报告第三章 + 相似度条 | 低于 `--min` 记为不通过 |

两个前置条件（都是 Craft Anything 的设计，不是 bug）：

1. **网页工具在 `browser` 工具集里**，默认不露出；TraceBlade 会自动 `enable_toolset("browser")`。
2. **跑代码的工具要用户点头**。没传 `--allow-run` 时 Craft 会返回 `consent_required`；
   TraceBlade 默认替你传（`--no-allow-run` 可关掉），并且在结束时调 `web_site_close`，
   不留无头 Chrome 进程。

## 全能力面：597 个工具，一条命令可达

`learn` / `clone` 只用了两个引擎的九牛一毛。要真正「都学会」，得先知道自己手里有什么：

```bash
traceblade capabilities              # 两张清单合并成一张能力面
traceblade capabilities --grep pcap  # 名字或说明里带 pcap 的工具
traceblade capabilities --intent 网页 --list
```

实测输出（本机 REA 7.0.0 + Craft Anything 0.6.1）：

| 意图 | REA | Craft | 溯刃已封装 |
|---|---|---|---|
| 取证与账本 | 19 | 22 | `learn` / `call --record` |
| 结论与披露 | 2 | 7 | — 只能 `call` 直调 |
| 加固与签名 | 4 | 1 | `learn` |
| 定位与标注 | 27 | 9 | — 只能 `call` 直调 |
| 代码与反编译 | 32 | 65 | `learn` |
| 网页与界面令牌 | 14 | 32 | `clone --capture-only` |
| 移动端 | 36 | 38 | `learn`（走 REA 的 android 工具） |
| 平台与打包格式 | 25 | 28 | — 只能 `call` 直调 |
| 运行时与调试 | 15 | 7 | — 只能 `call` 直调 |
| 数据与文档 | 4 | 14 | — 只能 `call` 直调 |
| 重建与替代实现 | 4 | 11 | `rebuild` / `clone` |
| 工程与装置 | 8 | 50 | `doctor` / `capabilities` |
| 结构与清单 | 38 | 9 | `learn` |
| 其它 | 36 | 28 | — 只能 `call` 直调 |

![溯刃 call 直调案件报告：两行证据链，一条来自 open_binary，一条来自 hardening 检查](docs/assets/call-report.png)

合计 **REA 274 + Craft 323 = 597**。没被 `learn`/`clone` 封装的，`call` 一样能调，而且照样入账：

```bash
# 直接用一个具体工具，结果单开一个案件
traceblade call rea:open_binary --args '{"path":"/bin/ls"}' --record

# 需要 Craft 放行代码执行的工具，得显式加 --allow-run
traceblade call craft:web_site_open --args '{"url":"https://example.net"}' --allow-run

# 并进已有案件 / 最新案件
traceblade call rea:inspect_binary_hardening --args @args.json --record <案件号>
traceblade call rea:binary_session --record last
```

`--record` 生成的案件里，工具返回的原始 JSON 完整落盘，账本只存摘要与 SHA-256；
失败的调用也会入账，并把 `consent_required` 这类原因写进「限制与未解」，退出码 1。

**诚实的边界**：意图归类是**词根启发式**，不是语义理解——597 个工具里有 64 个
（10.7%）词根不认识，会被老实归到「其它」，而不是硬塞进某一组。`[会跑代码/改设备]`
的标记同样只是名字启发式，真正说了算的是两个引擎自己的审批机制（Craft 的
`--allow-run`、REA 的 provider 检查）。

## 证据模型

每个案件一个目录，任何人都能复核：

```
~/.traceblade/cases/20261203-074030-https-example-net/
├── case.json              # 目标、类型、引擎版本、证据索引、检查、结论、限制
├── evidence/
│   ├── 01-rea-open_binary.json        # 引擎原始返回（完整落盘）
│   └── 02-craft-rebuild.json
├── capture/              # clone 才有：capture.json、page.html、brief.md、三张截图
│   ├── capture.json
│   ├── brief.md
│   └── screenshot-1440.png / -768 / -390
├── build/                # clone 才有：净室重建出来的静态站
├── report.md
└── report.html
```

- 每条证据记：引擎、工具、耗时、成功与否、**引擎自己的证据 ID**（如 REA 的 `ev_…`）、SHA-256、以及失败时的明确限制说明。
- 失败不隐藏：调用失败会同时进 `unknowns`，报告里单列「限制与未解」。

## 已经真跑出来的数字

同一台机器（Apple Silicon / 8 GB）、零 API 费用：

| 目标 | 结果 |
|---|---|
| `example.net` 净室重建（两次独立运行） | 好的一次 **99.99%**（三档全 100%、文案 100%、4 分 17 秒）；差的一次 **92.69%**（1440/768/390 = 97%/93%/88%、文案 65%、5 分 49 秒）。两次都是 3/3 声明成立、**$0.00**。**builder 每轮输出不同，相似度会抖，所以门槛要卡**。 |
| `clone` 全链路（`example.net`，2026-12-03 四次独立运行） | **92.07% / 92.41% / 92.55% / 92.84%**；捕获段 8–13 秒（open 4.4–9.5 s + capture 3.6 s，三张截图、8 项大纲、11 类设计令牌），重建段 200–350 秒，每次都是 3/3 或 5/5 声明成立，**$0.00** |
| 同一目标只跑 Craft 自身 `rebuild`（不经过捕获段，对照组） | 一次 **99.99%**（三档全 100%、文案 100%、4m17s），证明捕获段之外的 builder 波动区间很大——所以门槛必须卡，不能拿最好的一次当宣传 |
| `clone --capture-only`（真实商业站） | `tailwindcss.com` **约 18.7 秒**（open 6.8 s + capture 11.9 s）：页高 10345 px、大纲 227 项、12 处断点（320–1536 px）、字体/字号/圆角/间距全部读到；`vercel.com` 约 13 秒（open 5.5 s + capture 7.5 s，页高 5930 px、194 项大纲） |
| 原生二进制（Mach-O/ELF） | REA `open_binary` → `binary_overview` → `inspect_binary_hardening` 链路跑通并逐条入账 |
| Craft 引擎 | ghidra / adb / jadx(1.5.6) / apktool(3.0.3) / chromium / lldb / objdump 全部识别 |

> 上面这些是这套代码在开发机上的实际输出，不是宣称值。你这边的数字取决于目标与引擎版本。

## 诚实的限制

- **不是重写引擎**：TraceBlade 是编排层 + 账本 + 报告。深度分析能力的上限由你装的引擎版本决定。
- **REA 原生分析要 Ghidra ≥ 12.2**：没配 `GHIDRA_INSTALL_DIR` 时，原生反编译那条链会直接标为限制，不会退化成假装分析过。
- **固件分析在 Linux 上更完整**：本机不满足时会说明，不硬跑。
- **动态观察（Frida 等）默认不用**：需要显式配置，且只对自有目标。
- **相似度不是「合法性证明」**：100% 相似只说明像素像；是否允许公开，仍取决于目标站点的授权与当地法律——净室流程只降低侵权风险，不构成法律意见。

## 合规与安全立场

- **净室优先**：默认只观察行为与产物，不搬运目标站的专有代码、资源、字体、品牌素材。
- **不伪造**：不生成虚假的相似度、Star、下载量、用户数。
- **不联网外传**：所有分析在本机执行；账本只写本地磁盘；`guard` 会在发布前扫密钥与个人信息。
- **零计费优先**：默认使用本机已登录的 agent CLI 与本地引擎，不为分析引入付费 API。

## 许可证

本项目 **MIT**。它不包含 REA 与 Craft Anything 的任何源代码，只通过各自的 CLI / MCP 接口调用它们：

| 上游 | 许可证 | 本项目如何使用 |
|---|---|---|
| [morluto/rea](https://github.com/morluto/rea) | MIT | 以 `rea mcp` 子进程方式调用其 274 个工具 |
| [storytold/craft-anything](https://github.com/storytold/craft-anything) | MIT OR Apache-2.0 | 以 `craft-anything-cli` 子进程方式调用 |

详见 [NOTICE](NOTICE)。

> 仅用于你有权分析的目标：自有软件、开源软件、明确授权的评测对象，以及法律允许的安全研究。
