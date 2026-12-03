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
  setEngines,
} from "../src/ledger.mjs";
import { learnWithCraft, learnWithRea, summarizeLearning } from "../src/learn.mjs";
import { printRebuildSummary, runRebuild } from "../src/rebuild.mjs";
import { writeReports } from "../src/report.mjs";
import { startServer } from "../src/serve.mjs";
import { complianceCheck, scanDir } from "../src/guard.mjs";

const HELP = `${bold("溯刃 TraceBlade")} ${dim(`v${VERSION}`)} — REA × Craft Anything 融合逆向工作台

用法：
  ${cyan("traceblade doctor")}                    体检：两个引擎、分析器、Java/Ghidra
  ${cyan("traceblade plan")} <目标>               只看路由：这是什么、交给谁、按什么顺序
  ${cyan("traceblade learn")} <目标>              跑真实分析，证据入账本 + 出报告
        --label 名称   案件别名        --no-craft  跳过 Craft 交叉复核
        --no-rea       跳过 REA       --json      只输出机器可读摘要
  ${cyan("traceblade rebuild")} <网址> <需求>     Craft 净室重建 + 逐宽度相似度核对
        --project 目录  --rounds N  --backend 名字  --min 90
  ${cyan("traceblade report")} [案件号]           重新生成 report.md / report.html
  ${cyan("traceblade case list")}                 列出所有案件
  ${cyan("traceblade serve")} [--port 7311]       本地面板（浏览器打开案件台）
  ${cyan("traceblade guard")} [目录]              发布前守门：密钥 / 个人信息 / 合规文件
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

async function cmdReport(args) {
  const id = args._[0] || latestCase();
  if (!id) throw new Error("还没有任何案件");
  const { dir, meta } = loadCase(id);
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
      case "report":
        return await cmdReport(args);
      case "serve":
        return await cmdServe(args);
      case "guard":
        return await cmdGuard(args);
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
