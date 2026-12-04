#!/usr/bin/env node
// 溯刃 TraceBlade — CLI 入口
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  APP,
  VERSION,
  bold,
  cyan,
  dim,
  green,
  info,
  ok,
  red,
  warn,
} from "../src/util.mjs";
import { classify, formatPlan } from "../src/route.mjs";
import {
  detectEngines,
  openCraftMcp,
  openReaMcp,
  readCraftProject,
} from "../src/engines.mjs";
import {
  createCase,
  listCases,
  loadCase,
  latestCase,
  addEvidence,
  saveCase,
  setEngines,
} from "../src/ledger.mjs";
import { learnWithCraft, learnWithRea, summarizeLearning } from "../src/learn.mjs";
import { printRebuildSummary, runRebuild } from "../src/rebuild.mjs";
import { DEFAULT_WIDTHS, normalizeWidths, printCloneSummary, runClone } from "../src/clone.mjs";
import { captureSummary, designBrief, parseCapture } from "../src/capture.mjs";
import { writeReports } from "../src/report.mjs";
import { startServer } from "../src/serve.mjs";
import { complianceCheck, scanDir } from "../src/guard.mjs";
import { buildCatalog, parseToolArgs, parseToolRef, renderCatalog } from "../src/catalog.mjs";
import { evidenceDigest } from "../src/mcp.mjs";

const HELP = `${bold("溯刃 TraceBlade")} ${dim(`v${VERSION}`)} — REA × Craft Anything 融合逆向工作台

用法：
  ${cyan("traceblade doctor")}                    体检：两个引擎、分析器、Java/Ghidra
  ${cyan("traceblade plan")} <目标>               只看路由：这是什么、交给谁、按什么顺序
  ${cyan("traceblade learn")} <目标>              跑真实分析，证据入账本 + 出报告
        --label 名称   案件别名        --no-craft  跳过 Craft 交叉复核
        --no-rea       跳过 REA       --json      只输出机器可读摘要
  ${cyan("traceblade rebuild")} <网址> <需求>     Craft 净室重建 + 逐宽度相似度核对
        --project 目录  --rounds N  --backend 名字  --min 90
  ${cyan("traceblade clone")} <网址> [需求]        捕获 → 设计简报 → 净室重建 → 逐宽度核对
        --widths 1440,768,390  --min 90  --rounds N  --capture-only  --noise
        --no-allow-run         不给浏览器工具放行（会因 consent_required 失败）
  ${cyan("traceblade report")} [案件号]           重新生成 report.md / report.html
  ${cyan("traceblade case list")}                 列出所有案件
  ${cyan("traceblade case rm <案件号> --yes")}      删掉一个案件目录（必须显式 --yes）
  ${cyan("traceblade serve")} [--port 7311]       本地面板（浏览器打开案件台）
  ${cyan("traceblade guard")} [目录]              发布前守门：密钥 / 个人信息 / 合规文件
  ${cyan("traceblade capabilities")}              两个引擎真实暴露的全部工具，按意图编成一张能力面
        --list          列出工具名      --intent 网页   只看某一组
        --grep 关键词    搜名字/说明     --engine rea|craft  --json
  ${cyan("traceblade call")} <rea|craft>:<工具>   直调任意一侧任意工具，可把结果落进账本
        --args '{"k":1}' 或 --args @文件.json   --timeout 毫秒
        --record          这次调用单开一个案件（默认）
        --record last     并入最新案件        --record <案件号>  并入指定案件
        --allow-run     给 Craft 放行（否则会跑代码的工具回 consent_required）
  ${cyan("traceblade version")} | ${cyan("help")}

环境变量：
  TRACEBLADE_HOME     案件数据目录（默认 ~/.traceblade）
  TRACEBLADE_CRAFT_CLI   craft-anything-cli 路径
  TRACEBLADE_REA         rea 入口路径
  GHIDRA_INSTALL_DIR     Ghidra 目录（REA 原生分析需要，>=12.2）
`;

function parseArgs(argv) {
  const args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      args._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) args.flags[key] = true;
      else {
        args.flags[key] = next;
        i++;
      }
    } else args._.push(a);
  }
  return args;
}

const asInt = (v, d) => {
  const n = Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? n : d;
};

/**
 * --json 默认要能被 jq / JSON.parse 直接吃。
 * 但命令内部会打进度和人话，所以先把 stdout 静音，写完 JSON 再恢复。
 */
function silenceStdout() {
  const orig = process.stdout.write.bind(process.stdout);
  process.stdout.write = () => true;
  return () => {
    process.stdout.write = orig;
  };
}

async function cmdDoctor(args) {
  const engines = await detectEngines({ withDoctor: true });
  if (args.flags.json) {
    process.stdout.write(JSON.stringify(engines, null, 2) + "\n");
    return engines.craft?.ok && engines.rea?.ok ? 0 : 1;
  }

  console.log(`\n${bold("溯刃 TraceBlade 体检")} ${dim(`v${VERSION}`)}\n`);

  const line = (label, value, good) => {
    const mark = good === true ? green("✓") : good === false ? red("✗") : dim("·");
    console.log(`  ${mark} ${label.padEnd(26)} ${value}`);
  };

  if (engines.craft) {
    line("Craft Anything CLI", engines.craft.version || "未知版本", engines.craft.ok);
    if (engines.craft.healthy !== null && engines.craft.healthy !== undefined) {
      line(
        "Craft 健康",
        `${engines.craft.healthy ? "healthy" : "有问题"} · ok ${engines.craft.okCount} / warn ${engines.craft.warnCount} / fail ${engines.craft.failCount}`,
        engines.craft.healthy,
      );
    }
    if (engines.craft.engines?.length) {
      line("Craft 引擎", engines.craft.engines.map((e) => e.id).join("、"), true);
    }
  } else {
    line("Craft Anything CLI", "未找到（装一个或设 TRACEBLADE_CRAFT_CLI）", false);
  }

  if (engines.rea) {
    line("REA", engines.rea.version || "未知版本", engines.rea.ok);
    const avail = engines.rea.availableProviders || [];
    line(
      "REA 分析后端",
      avail.length ? `${avail.join("、")} 可用` : "无可用后端（原生分析会记为限制）",
      avail.length > 0,
    );
    if (engines.rea.ghidra) line("Ghidra（REA 用）", engines.rea.ghidra, true);
    if (engines.rea.java) line("Java（REA 用）", engines.rea.java, true);
  } else {
    line("REA", "未找到（npm i -g rea-agents 或设 TRACEBLADE_REA）", false);
  }

  const both = Boolean(engines.craft?.ok && engines.rea?.ok);
  console.log(
    `\n  ${both ? green("两个引擎都在位，可以跑融合流程。") : warn("有引擎缺席：缺席的那一半能力会明确标为限制，不会假装做过。")}\n`,
  );
  return both ? 0 : 1;
}

async function cmdPlan(args) {
  const target = args._[0];
  if (!target) throw new Error("用法：traceblade plan <目标>");
  const plan = classify(target);
  if (args.flags.json) {
    process.stdout.write(JSON.stringify(plan, null, 2) + "\n");
    return 0;
  }
  console.log("\n" + formatPlan(plan) + "\n");
  return 0;
}

async function cmdLearn(args) {
  const target = args._[0];
  if (!target) throw new Error("用法：traceblade learn <目标> [--label 名称]");
  const unsilence = args.flags.json ? silenceStdout() : () => {};
  const plan = classify(target);
  const engines = await detectEngines({ withDoctor: false });

  if (plan.kind === "source-tree") {
    warn("这是源码目录：正常读代码就够了，不需要逆向。若仍要跑，请给具体的构建产物。");
  }
  if (!engines.rea && !engines.craft) throw new Error("两个引擎都没找到，先跑 traceblade doctor");

  const { id, dir, meta } = createCase({ target, plan, label: args.flags.label });
  setEngines(dir, meta, {
    craft: engines.craft ? { version: engines.craft.version, path: engines.craft.path } : null,
    rea: engines.rea ? { version: engines.rea.version, path: engines.rea.path } : null,
  });

  console.log(`\n${bold("案件")} ${cyan(id)}`);
  console.log(`${dim(dir)}\n`);
  console.log(`${dim("类型：")}${plan.kind}（${plan.format}）`);
  console.log(`${dim("步骤：")}${plan.steps.map((s) => `${s.engine}:${s.tool}`).join(" → ")}\n`);

  const result = {};
  let reaClient = null;
  let craftClient = null;

  try {
    if (engines.rea && !args.flags["no-rea"]) {
      info("连接 REA（274 个深度工具）…");
      reaClient = await openReaMcp(engines.rea);
      result.rea = await learnWithRea({ reaClient, plan, dir, meta });
    } else if (!engines.rea) {
      warn("REA 缺席，深度分析部分无法执行（记为限制）");
    }

    if (engines.craft && !args.flags["no-craft"]) {
      info("连接 Craft Anything（净室 + 工具集按需解锁）…");
      craftClient = await openCraftMcp(engines.craft.path);
      result.craft = await learnWithCraft({ craftClient, plan, dir, meta });
    } else if (!engines.craft) {
      warn("Craft Anything 缺席，交叉复核与重建无法执行（记为限制）");
    }
  } finally {
    if (reaClient) await reaClient.close();
    if (craftClient) await craftClient.close();
  }

  const { mdPath, htmlPath } = writeReports(dir, meta);
  if (args.flags.json) {
    unsilence();
    process.stdout.write(
      JSON.stringify({ case: id, dir, evidence: meta.evidence.length, checks: meta.checks.length, report: mdPath }, null, 2) + "\n",
    );
    return 0;
  }
  ok(summarizeLearning(plan, result));
  console.log(`\n${dim("报告：")}${mdPath}`);
  console.log(`${dim("网页：")}${htmlPath}`);
  console.log(`${dim("打开：")}traceblade serve 然后访问 http://127.0.0.1:7311/case/${encodeURIComponent(id)}\n`);
  return 0;
}

async function cmdRebuild(args) {
  const url = args._[0];
  const request = args._.slice(1).join(" ") || "按原站版式与文案结构重建为静态单页。";
  if (!url) throw new Error("用法：traceblade rebuild <网址> <需求…>");
  if (!/^https?:\/\//i.test(url)) throw new Error("rebuild 只接受 http(s) 网址");

  const engines = await detectEngines({ withDoctor: false });
  if (!engines.craft) throw new Error("没找到 craft-anything-cli，无法重建");

  const plan = classify(url);
  const { id, dir, meta } = createCase({ target: url, plan, label: args.flags.label });
  setEngines(dir, meta, {
    craft: { version: engines.craft.version, path: engines.craft.path },
    rea: engines.rea ? { version: engines.rea.version, path: engines.rea.path } : null,
  });

  const projectDir = args.flags.project
    ? path.resolve(String(args.flags.project))
    : path.join(process.cwd(), "builds", `${APP}-${Date.now()}`);

  console.log(`\n${bold("案件")} ${cyan(id)}\n${dim(projectDir)}\n`);

  const min = asInt(args.flags.min, 90) / 100;
  const result = await runRebuild({
    craftPath: engines.craft.path,
    url,
    request,
    projectDir,
    rounds: asInt(args.flags.rounds, 1),
    backend: args.flags.backend ? String(args.flags.backend) : null,
    minSimilarity: min,
    dir,
    meta,
  });

  writeReports(dir, meta);
  console.log("\n" + printRebuildSummary(result));
  const craft = readCraftProject(projectDir);
  if (craft?.usage) console.log(`${dim("花费：")}$${Number(craft.usage.cost_usd || 0).toFixed(2)}`);
  console.log(`\n${dim("报告：")}${path.join(dir, "report.md")}\n`);
  return result.passed ? 0 : 2;
}

const CLONE_HELP = `
用法：traceblade clone <网址> [需求…]

  一条命令走完：真实浏览器捕获 → 设计令牌与断点简报 → 净室重建 → 逐宽度核对 → 入账。

选项：
  --widths 1440,768,390   捕获与核对的宽度（1–4 档，320–3840，默认 1440/768/390）
  --rounds 1              重建轮数（默认 1；多轮更准但更慢）
  --min 90                判定通过的最低相似度百分比（默认 90）
  --backend Codex         指定重建用的 AI 后端
  --noise                 截图前跑一遍噪点处理（去广告位/懒加载残留）
  --capture-only          只捕获，不重建
  --no-allow-run          不传 Craft 的 --allow-run（会因 consent_required 失败）
  --label 名字            自定义案件标签

例：
  traceblade clone https://example.net
  traceblade clone https://example.net "按它的信息层级重建，文案自己写" --rounds 2
  traceblade clone https://example.net --capture-only --widths 1440,390

说明：捕获段需要 Craft Anything 的 --allow-run（会真跑浏览器）；
      不传就会返回 consent_required —— 这是 Craft 的审批机制，不是 bug。
`;

async function cmdClone(args) {
  if (args.flags.help || args.flags.h || args._[0] === "help" || args._[0] === "--help" || args._[0] === "-h") {
    console.log(CLONE_HELP);
    return 0;
  }
  const url = args._[0];
  if (!url) throw new Error("用法：traceblade clone <网址> [需求…]");
  if (!/^https?:\/\//i.test(url)) throw new Error("clone 只接受 http(s) 网址");

  // 参数校验必须在建案件之前：否则会被 --widths 100 这种行为留下空壳目录
  const widths = args.flags.widths ? normalizeWidths(args.flags.widths) : DEFAULT_WIDTHS;
  if (!widths.length) {
    throw new Error("--widths 无效：每档需在 320–3840 之间，最多 4 档（例如 --widths 1440,768,390）");
  }
  const request = args._.slice(1).join(" ") || undefined;

  const engines = await detectEngines({ withDoctor: false });
  if (!engines.craft) throw new Error("没找到 craft-anything-cli，clone 需要 Craft Anything");

  const plan = classify(url);
  const { id, dir, meta } = createCase({ target: url, plan, label: args.flags.label });
  setEngines(dir, meta, {
    craft: { version: engines.craft.version, path: engines.craft.path },
    rea: engines.rea ? { version: engines.rea.version, path: engines.rea.path } : null,
  });

  console.log(`\n${bold("案件")} ${cyan(id)}`);
  console.log(`${dim(dir)}`);
  console.log(`${dim("宽度：")}${widths.join(" / ")} px${args.flags["capture-only"] ? dim("（只捕获）") : ""}\n`);

  let result;
  try {
    result = await runClone({
      craftPath: engines.craft.path,
      url,
      request,
      widths,
      dir,
      meta,
      minSimilarity: asInt(args.flags.min, 90) / 100,
      rounds: asInt(args.flags.rounds, 1),
      backend: args.flags.backend ? String(args.flags.backend) : null,
      noisePass: Boolean(args.flags.noise),
      allowRun: !args.flags["no-allow-run"],
      doRebuild: !args.flags["capture-only"],
  });
  } catch (e) {
    // 一条证据都没留下的案件目录没有价值，别在账本里留空壳
    const kept = loadCase(id);
    if (!kept.meta.evidence.length) {
      fs.rmSync(dir, { recursive: true, force: true });
      warn(`已清理空案件目录（没有任何证据）：${id}`);
    } else {
      // 有证据就要出报告，哪怕这条链路是失败的
      try {
        writeReports(dir, kept.meta);
        warn(`失败记录已入账：${path.join(dir, "report.md")}`);
      } catch {
        /* 报告写不出来不掩盖原始错误 */
      }
    }
    throw e;
  }

  writeReports(dir, meta);
  console.log("\n" + printCloneSummary(result));
  if (result.rebuild) {
    console.log("\n" + printRebuildSummary(result.rebuild));
    const craft = readCraftProject(result.buildDir);
    if (craft?.usage) console.log(`${dim("花费：")}$${Number(craft.usage.cost_usd || 0).toFixed(2)}`);
  }
  console.log(`\n${dim("报告：")}${path.join(dir, "report.md")}\n`);
  return result.passed ? 0 : 2;
}

async function cmdReport(args) {
  const id = args._[0] || latestCase();
  if (!id) throw new Error("还没有任何案件");
  const { dir, meta } = loadCase(id);

  // capture.json 还在就用当前解析逻辑重算简报，避免老案件沿用当时的措辞/算法
  if (meta.brief?.captureDir) {
    const capJson = path.join(meta.brief.captureDir, "capture.json");
    if (fs.existsSync(capJson)) {
      try {
        const cap = parseCapture(JSON.parse(fs.readFileSync(capJson, "utf8")));
        const limits = Array.isArray(meta.brief.limitations) ? meta.brief.limitations : [];
        const fresh = designBrief(cap, { limitations: limits });
        meta.brief.lines = fresh.lines;
        meta.brief.theme = fresh.theme;
        meta.brief.title = cap.title;
        meta.brief.counts = {
          outline: cap.outlineCount,
          headings: cap.headings,
          links: cap.links,
          forms: cap.forms,
          requests: cap.assets.requests,
          scripts: cap.assets.scripts,
        };
        for (const ev of meta.evidence) {
          if (ev.tool === "web_site_capture") ev.summary = captureSummary(cap);
        }
        saveCase(dir, meta);
        info("已按当前解析逻辑重算设计简报");
      } catch (e) {
        warn(`重算简报失败，沿用存档内容：${String(e.message || e).slice(0, 160)}`);
      }
    }
  }

  const { mdPath, htmlPath, md } = writeReports(dir, meta);
  if (args.flags.print) console.log(md);
  else {
    ok(`已重新生成报告（${meta.evidence.length} 条证据）`);
    console.log(`${dim("markdown：")}${mdPath}`);
    console.log(`${dim("html：")}${htmlPath}`);
  }
  return 0;
}

async function cmdServe(args) {
  const port = asInt(args.flags.port, 7311);
  startServer({ port });
  await new Promise(() => {});
  return 0;
}

async function cmdGuard(args) {
  const root = path.resolve(String(args._[0] || process.cwd()));
  console.log(`\n${bold("发布前守门")} ${dim(root)}\n`);
  const problems = complianceCheck(root);
  const findings = scanDir(root);

  if (problems.length) {
    for (const p of problems) console.log(`  ${red("✗")} ${p}`);
  } else {
    console.log(`  ${green("✓")} 许可证 / NOTICE / README 齐全`);
  }

  if (!findings.length) {
    console.log(`  ${green("✓")} 没有发现密钥或个人信息`);
  } else {
    const byRule = new Map();
    for (const f of findings) byRule.set(f.rule, [...(byRule.get(f.rule) || []), f]);
    for (const [rule, list] of byRule) {
      console.log(`  ${red("✗")} ${rule}（${list[0].why}）× ${list.length}`);
      for (const f of list.slice(0, 5)) console.log(`      ${f.file}:${f.line}  ${f.snippet}`);
    }
  }
  console.log("");
  return problems.length || findings.length ? 1 : 0;
}

async function cmdCapabilities(args) {
  const unsilence = args.flags.json ? silenceStdout() : () => {};
  const engines = await detectEngines({ withDoctor: false });
  if (!engines.rea && !engines.craft) throw new Error("两个引擎都没找到，先跑 traceblade doctor");

  const only = args.flags.engine ? String(args.flags.engine).toLowerCase() : null;
  if (only && only !== "rea" && only !== "craft") throw new Error("--engine 只能是 rea 或 craft");

  const rea = [];
  const craft = [];
  let reaClient = null;
  let craftClient = null;
  try {
    if (engines.rea && only !== "craft") {
      info("连接 REA…");
      reaClient = await openReaMcp(engines.rea);
      rea.push(...(await reaClient.tools()));
    }
    if (engines.craft && only !== "rea") {
      info("连接 Craft Anything（--all-tools，17 个工具集全开）…");
      craftClient = await openCraftMcp(engines.craft.path, { allTools: true });
      craft.push(...(await craftClient.tools()));
    }
  } finally {
    if (reaClient) await reaClient.close();
    if (craftClient) await craftClient.close();
  }

  const catalog = buildCatalog({ rea, craft });
  const grep = typeof args.flags.grep === "string" ? args.flags.grep : null;
  const intent = typeof args.flags.intent === "string" ? args.flags.intent : null;

  if (args.flags.json) {
    unsilence();
    process.stdout.write(
      JSON.stringify(
        {
          versions: { rea: engines.rea?.version || null, craft: engines.craft?.version || null },
          ...catalog,
        },
        null,
        2,
      ) + "\n",
    );
    return 0;
  }

  const lines = renderCatalog(catalog, {
    grep,
    intent,
    engine: only,
    list: Boolean(args.flags.list) || Boolean(args.flags.grep),
    limit: asInt(args.flags.limit, 40),
  });
  console.log("");
  for (const l of lines) console.log(l);
  console.log("");
  return 0;
}

async function cmdCall(args) {
  const { engine, tool } = parseToolRef(args._[0]);
  const callArgs = parseToolArgs(args.flags.args, (p) => fs.readFileSync(p, "utf8"));
  const timeoutMs = asInt(args.flags.timeout, 300_000);
  const unsilence = args.flags.json ? silenceStdout() : () => {};
  const engines = await detectEngines({ withDoctor: false });

  let client = null;
  let res = null;
  try {
    if (engine === "rea") {
      if (!engines.rea) throw new Error("REA 不在位，先跑 traceblade doctor");
      client = await openReaMcp(engines.rea, { timeoutMs });
    } else {
      if (!engines.craft) throw new Error("Craft Anything 不在位，先跑 traceblade doctor");
      client = await openCraftMcp(engines.craft.path, {
        allTools: true,
        allowRun: Boolean(args.flags["allow-run"]),
      });
    }

    const names = (await client.tools()).map((t) => t.name);
    if (!names.includes(tool)) {
      const near = names.filter((n) => n.includes(tool) || tool.includes(n)).slice(0, 6);
      throw new Error(
        `${engine} 没有暴露工具「${tool}」${near.length ? `；相近的有：${near.join("、")}` : ""}（用 traceblade capabilities --grep 找）`,
      );
    }

    info(`调用 ${engine}:${tool}${Object.keys(callArgs).length ? ` ${JSON.stringify(callArgs).slice(0, 120)}` : ""} …`);
    res = await client.call(tool, callArgs, timeoutMs);
  } finally {
    if (client) await client.close();
  }

  if (!args.flags.json) {
    if (res.ok) {
      process.stdout.write((res.json !== null ? JSON.stringify(res.json, null, 2) : res.text || "(空结果)") + "\n");
      info(`${engine}:${tool} 用时 ${res.ms} ms`);
    } else {
      warn(`${engine}:${tool} 失败：${String(res.error || "").slice(0, 500)}`);
    }
  }

  const recorded = args.flags.record
    ? recordToolCall({
        engine,
        tool,
        res,
        engines,
        wanted: typeof args.flags.record === "string" ? args.flags.record : null,
      })
    : null;

  if (args.flags.json) {
    unsilence();
    process.stdout.write(
      JSON.stringify(
        {
          engine,
          tool,
          ok: res.ok,
          ms: res.ms,
          error: res.error,
          json: res.json,
          text: res.text.slice(0, 20_000),
          recorded,
        },
        null,
        2,
      ) + "\n",
    );
  } else if (recorded) {
    ok(`已入账 ${recorded.case}（第 ${recorded.seq} 条证据：${recorded.file}）`);
  }

  return res.ok ? 0 : 1;
}

/** 把一次工具调用落进账本。默认单开案件；last 并入最新案件；给案件号就并入它。 */
function recordToolCall({ engine, tool, res, engines, wanted }) {
  let dir;
  let meta;
  let id;
  if (wanted && wanted !== "last") {
    ({ dir, meta } = loadCase(wanted));
    id = wanted;
  } else {
    const last = wanted === "last" ? latestCase() : null;
    if (last) {
      ({ dir, meta } = loadCase(last));
      id = last;
    } else {
      const plan = {
        value: `${engine}:${tool}`,
        kind: "tool-call",
        format: "MCP 工具直调",
        isUrl: false,
        exists: false,
      };
      const made = createCase({ target: `${engine}:${tool}`, plan, label: `call-${tool}` });
      setEngines(made.dir, made.meta, {
        craft: engines.craft ? { version: engines.craft.version, path: engines.craft.path } : null,
        rea: engines.rea ? { version: engines.rea.version, path: engines.rea.path } : null,
      });
      dir = made.dir;
      meta = made.meta;
      id = made.id;
    }
  }

  const digest = evidenceDigest(res.json);
  const entry = addEvidence(dir, meta, {
    engine,
    tool,
    ms: res.ms,
    ok: res.ok,
    evidenceId: digest.id,
    summary: digest.summary || (res.ok ? "工具返回，无标准摘要" : String(res.error || "").slice(0, 200)),
    raw: res.json ?? { ok: res.ok, text: res.text.slice(0, 40_000) },
    limitation: res.ok ? null : String(res.error || "").slice(0, 300),
  });
  return { case: id, seq: entry.seq, file: entry.file };
}

async function cmdCase(args) {
  const sub = args._[0] || "list";
  if (sub === "list") {
    const all = listCases();
    if (!all.length) {
      console.log(dim("\n还没有案件。先跑 traceblade learn <目标>\n"));
      return 0;
    }
    console.log("");
    for (const c of all) {
      console.log(`  ${cyan(c.id)}  ${c.target?.kind || "?"} · ${c.evidence} 证据 · ${c.checks} 检查`);
    }
    console.log("");
    return 0;
  }
  if (sub === "rm") {
    const id = args._[1];
    if (!id) throw new Error("用法：traceblade case rm <案件号> --yes");
    const { dir } = loadCase(id);
    if (!args.flags.yes && !args.flags.force) {
      throw new Error(`删案件要显式确认：traceblade case rm ${id} --yes`);
    }
    fs.rmSync(dir, { recursive: true, force: true });
    ok(`已删除案件 ${id}`);
    return 0;
  }

  throw new Error(`未知子命令：case ${sub}`);
}

async function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const cmd = args._.shift() || "help";
  try {
    switch (cmd) {
      case "doctor":
        return await cmdDoctor(args);
      case "plan":
        return await cmdPlan(args);
      case "learn":
        return await cmdLearn(args);
      case "rebuild":
        return await cmdRebuild(args);
      case "clone":
        return await cmdClone(args);
      case "report":
        return await cmdReport(args);
      case "serve":
        return await cmdServe(args);
      case "guard":
        return await cmdGuard(args);
      case "capabilities":
      case "cap":
        return await cmdCapabilities(args);
      case "call":
        return await cmdCall(args);
      case "case":
        return await cmdCase(args);
      case "version":
      case "-v":
      case "--version":
        console.log(`${APP} ${VERSION}`);
        return 0;
      case "help":
      case "-h":
      case "--help":
        console.log(HELP);
        return 0;
      default:
        console.log(HELP);
        return 1;
    }
  } catch (e) {
    process.stderr.write(`${red("✗")} ${e.message}\n`);
    if (process.env.TRACEBLADE_DEBUG) process.stderr.write(e.stack + "\n");
    return 1;
  }
}

main().then((code) => {
  if (process.env.TRACEBLADE_SERVE === undefined && code !== undefined) process.exitCode = code;
});
