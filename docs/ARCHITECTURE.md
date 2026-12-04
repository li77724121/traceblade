# 架构说明

## 一、为什么是「编排层」而不是新引擎

两个上游已经把两件很难的事做完了：

- **REA**：274 个工具，把 Ghidra/IDA 的深度能力、ObjC/Swift/Go 元数据、JS/Electron 静态应用图、APK/PE/WASM 解析，都封装成同一种形态——**每次调用返回一条带 `ev_…` 编号的证据**。
- **Craft Anything**：323 个工具分 17 个工具集（净室模式默认只开 `core` 的 37 个），独有能力是**净室重建 + 逐宽度逐像素相似度核对**，以及**自动安装分析引擎**（Ghidra/JDK/JADX/apktool/adb，带 SHA-256 校验）。

它们各自缺的那一半，正好是对方有的：

| 缺什么 | 谁缺 | TraceBlade 怎么补 |
|---|---|---|
| 重建与相似度核对 | REA | 调度 Craft 的 `rebuild`，解析逐宽度结果，套 `--min` 门槛 |
| 原生深度与证据 ID | Craft（净室模式只有 37 个工具） | 调度 REA，把 `ev_…` 原样记进账本 |
| 统一的、可对外引用的证据账本 | 两者都没有 | 自建 `~/.traceblade/cases/<id>/` |
| 中文单页报告 + 可浏览案件台 | REA 无、Craft 英文为主 | `report.mjs` / `serve.mjs` |
| 发布前合规守门 | 两者都没有 | `guard.mjs` |

**结论：重写引擎是负收益。真正的空白在「调度、取证、交付」这三段，所以本项目只做这三段。**

## 二、模块

| 文件 | 职责 | 关键约束 |
|---|---|---|
| `src/mcp.mjs` | 通用 MCP stdio 客户端（JSON-RPC、增量解析、超时、优雅关闭） | 无第三方依赖；服务器反向请求一律拒绝，避免挂死 |
| `src/engines.mjs` | 引擎探测（路径/版本/健康）、REA 的 `GHIDRA_INSTALL_DIR` 与 `JAVA_HOME` 推导 | 环境变量可覆盖；缺席就报缺席 |
| `src/route.mjs` | 目标分类与步骤计划 | **只凭文件头 + 目录结构**，不认识的类型直接 `unknown`，不猜 |
| `src/ledger.mjs` | 案件与证据账本 | 原始返回完整落盘；账本只存摘要 + SHA-256；失败必进 unknowns |
| `src/learn.mjs` | 按类型的 REA 链 + Craft 交叉复核 | 工具不存在时记限制，不静默跳过 |
| `src/rebuild.mjs` | Craft 重建调度与输出解析 | 解析失败返回空值，绝不编造百分比 |
| `src/capture.mjs` | 网页捕获结果归一化 + 设计简报（配色/字体/尺度/断点/版式/无障碍） | **纯函数**：上游字段改动时只丢信息、不抛错；颜色判定走 WCAG 亮度与对比度，不按出现次数 |
| `src/clone.mjs` | 一条链：捕获 → 简报 → 净室重建 → 逐宽度核对 | 结束必调 `web_site_close`；失败也要留证据，不留空壳 |
| `src/report.mjs` | Markdown / 自包含 HTML 报告 | HTML 全量转义；不内联脚本 |
| `src/serve.mjs` | 本地面板 `/`、`/api/cases`、`/case/<id>/`、案件内静态件 | 只监听 127.0.0.1；静态路径做 `path.resolve` 前缀校验防穿越 |
| `src/guard.mjs` | 密钥 / 个人信息 / 归属文件扫描 | 片段打码输出，不回显密钥 |
| `src/catalog.mjs` | 两个引擎工具清单合并成能力面：意图归类、风险标记、引用解析 | **纯函数**：不连网络不起进程，可离线单测；词根不认识的老实归「其它」 |
| `bin/traceblade.mjs` | CLI 与参数解析 | 统一 `--json` 便于接 CI |

## 三、一次 `learn` 的完整数据流

```
classify(target)
  └─ 类型 = native → 步骤 = [rea:open_binary, rea:binary_overview,
                              rea:inspect_binary_hardening, craft:native]
createCase()                       → ~/.traceblade/cases/<id>/case.json
openReaMcp()                       → 子进程 `rea mcp`（带 GHIDRA_INSTALL_DIR）
learnWithRea()
  for step of chain:
     hasTool(step) ? call(step) : 记限制
     addEvidence()                 → evidence/NN-rea-<tool>.json + sha256 + ev_id
openCraftMcp()                     → 子进程 `craft-anything-cli mcp`
learnWithCraft()
  enableToolset("native")          → 工具表从 37 涨到 92
  hasTool("binary_overview") ? call : 跳过（不猜工具名）
writeReports()                     → report.md / report.html
```

设计要点：

1. **工具表要重取**：`enable_toolset` 之后 Craft 的工具列表会变，`mcp.mjs` 里把缓存置空，否则后续 `hasTool` 全部误判。
2. **不猜工具名**：交叉复核只调一个「总览类」工具，名字先探测，不存在就退化为「只启用工具集、不做调用」，并在账本里写明。
3. **失败即证据**：任何引擎失败都写入 `unknowns`，报告里单列，便于复核者判断「是没能力还是没跑」。

## 三之二、一次 `clone` 的完整数据流

`learn` 走「只读分析」，`clone` 走「捕获 + 重建 + 核对」，两者共用同一本账。

```
validate(url)                     非 http(s) 直接退出 1，不建案件
normalizeWidths(--widths)         1–4 档、320–3840，非法在 createCase 之前拦掉
createCase()                      → ~/.traceblade/cases/<id>/case.json
detectEngines()                   → craft-anything-cli 路径/版本
openCraftMcp({ allowRun: true })  → 子进程 `craft-anything-cli mcp --allow-run`
  enableToolset("browser")        → 工具表 39 → 61（网页链路在 browser 集合里）
  web_site_open { url }           → 真实 Chrome 渲染，证据 ev_…
  web_site_capture {
     output_directory,            → 必须不存在，已存在就换 capture-<ts>
     widths, max_height: 20000    → 上游上限，默认 12000 会截断长落地页
  }                               → capture.json + page.html + 三张截图
  web_site_close                  → finally 里执行，否则每次泄漏一棵无头 Chrome 进程树
parseCapture()                    → 18 个顶层键归一化（未知忽略、缺失给默认）
designBrief()                     → 中文简报（背景/正文/强调色、字体、字号、断点、版式、无障碍、限制）
runRebuild()                      → Craft 净室重建 + rebuild_check 逐宽度相似度
writeReports()                    → report.md / report.html（内嵌三张截图）
```

设计要点：

1. **先捕获，后重建**：顺序反了 builders 只能「看着像」，拿不到真实断点与设计令牌。
2. **`--allow-run` 是显式开关**：Craft 把「跑代码 / 改设备」的工具交回客户端审批，不传就 `consent_required`。TraceBlade 默认传（`--no-allow-run` 关闭），范围只限这一个 MCP 子进程。
3. **简报是纯函数**：`capture.mjs` 不碰网络、不碰磁盘，可离线单测；上游 `capture.json` 加字段不影响，删字段也只是少一行。
4. **颜色不用「出现次数最多」**：浅灰辅助文字往往出现最多。正文取 WCAG 对比度最高的不透明色，强调色必须真彩色（饱和度 ≥ 0.4），拿不到就写 `-`，不硬凑。
5. **断点按使用频率取样**：上游 `breakpoints` 是 `{count, px, query}`，直接取最窄的几个会把 240 px 这类噪声排前面；先按 `count` 取前 12 再按 `px` 升序。
6. **失败留痕**：已有证据就照样出报告并标「失败记录已入账」，一条证据都没有才删目录。

## 三之三、`capabilities` 与 `call` 的数据流

```
traceblade capabilities
  ├─ openReaMcp()                 → tools/list → 274
  ├─ openCraftMcp(--all-tools)    → tools/list → 323（默认只露 core 的 39）
  └─ buildCatalog({rea, craft})
       ├─ classifyTool(name)      词根最长命中 → 15 组意图，未知归「其它」
       ├─ isRiskyTool(name)       run/exec/install/patch/… 前缀标记
       ├─ shared[]                两边同名的工具
       └─ intents[]               每组 REA/Craft 计数 + 已封装命令
```

```
traceblade call rea:<tool> [--args @f.json] [--record [id|last]]
  ├─ parseToolRef / parseToolArgs（纯函数，先校验再连引擎）
  ├─ openReaMcp / openCraftMcp(--all-tools, --allow-run?)
  ├─ tools/list 里查不到就报「相近的有 …」，不去盲调
  ├─ client.call(tool, args, timeout)
  └─ --record → createCase / loadCase → addEvidence
                  原始 JSON 落 evidence/NN-<engine>-<tool>.json
                  账本存 evidenceDigest() 摘要 + SHA-256
                  失败 → limitation 入 unknowns + 退出码 1
```

两条命令都不自己分析任何东西：`capabilities` 只是把两个引擎的真实能力面摊开，
`call` 只是把参数翻译过去并把结果按同一套账本规则落盘。这也是「融合」的边界——
溯刃不假装自己是第三个分析引擎。

## 四、账本格式（可复核性优先）

`case.json` 的每条证据：

```json
{
  "seq": 1,
  "engine": "rea",
  "tool": "open_binary",
  "at": "2026-12-03T07:40:30.000Z",
  "ms": 1830,
  "ok": true,
  "evidenceId": "ev_68e2f5…",
  "summary": "bound Mach-O arm64",
  "limitation": null,
  "file": "evidence/01-rea-open_binary.json",
  "sha256": "…"
}
```

- 原始返回（可能是几百 KB）留在 `evidence/` 里，账本只引用。
- `sha256` 让第三方可以确认「报告引用的这份原始证据没有被改过」。
- `evidenceId` 是引擎自己的编号，能回到引擎里查。

## 五、扩展点

- **新目标类型**：在 `route.mjs` 的 `byExt` / `MAGIC` / `stepsFor` 加一条，再到 `learn.mjs` 的 `REA_CHAINS` 加链路。
- **新引擎**：实现一个 `openXxxMcp()` + 一个 `learnWithXxx()`，账本不用改。
- **新报告格式**：`report.mjs` 里加一个 `renderXxx()`，`writeReports()` 决定写哪些。
- **新捕获维度**：`web_page_states_capture`（展开菜单/弹窗后的状态）、`web_pixels_compare`（自建逐像素比对）都在 Craft 的 browser 工具集里，理论上接进 `clone.mjs` 只是多调几次。
- **替身后端**：`web_standin_build`（`.har` → 可跑的静态后端）可为「需要登录/需要接口」的站点补一条离线复现路径。
- **CI 里当守门员**：`traceblade guard .` 返回非 0 表示发现问题，可直接卡住流水线。

## 六、为什么不上框架/依赖

- 目标是**十年后还能 `node bin/traceblade.mjs` 跑起来**：只用 `node:` 内置模块，零依赖，零构建步骤。
- 逆向工具本身已经很重；如果编排层再来一套 `node_modules`，出问题时就分不清是谁的锅。
- 测试全部离线（`node --test`），不依赖引擎、不依赖网络，CI 上 1 秒内跑完。
