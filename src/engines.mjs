// 引擎探测：Craft Anything 与 REA
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { McpClient } from "./mcp.mjs";
import { which, run, fileExists, dirExists } from "./util.mjs";

function realTarget(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

function isExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function nodeWrapped(p) {
  if (!p) return null;
  const real = realTarget(p);
  const needsNode = /\.(c|m)?js$/.test(real) || !isExecutable(p);
  return needsNode ? { command: process.execPath, prefix: [real] } : { command: p, prefix: [] };
}

export function findCraftCli() {
  const candidates = [
    process.env.TRACEBLADE_CRAFT_CLI,
    which("craft-anything-cli"),
    which("craft-anything"),
    path.join(os.homedir(), "tools", "craft-anything", "craft-anything-cli"),
  ].filter(Boolean);
  return candidates.find((p) => fileExists(p)) || null;
}

export function findReaCli() {
  const candidates = [
    process.env.TRACEBLADE_REA,
    which("rea"),
    which("rea-agents"),
    path.join(os.homedir(), ".npm-global", "bin", "rea"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

/** 找可用的 Ghidra 目录（REA 需要 GHIDRA_INSTALL_DIR，>=12.2） */
export function findGhidra() {
  const env = process.env.GHIDRA_INSTALL_DIR;
  if (env && dirExists(env)) return env;
  const roots = [
    path.join(os.homedir(), "tools"),
    path.join(os.homedir(), "Library", "Application Support", "craft-anything", "engines"),
  ];
  for (const root of roots) {
    let names = [];
    try {
      names = fs.readdirSync(root);
    } catch {
      continue;
    }
    const hits = names.filter((n) => n.startsWith("ghidra_")).sort().reverse();
    for (const n of hits) {
      const p = path.join(root, n);
      if (dirExists(path.join(p, "Ghidra")) || dirExists(path.join(p, "support"))) return p;
    }
  }
  return null;
}

function majorOf(name) {
  const m = String(name).match(/jdk-?(\d+)/i);
  return m ? Number(m[1]) : 0;
}

/**
 * 列出本机所有可用 Java Home。
 * macOS 的 JDK 包是 <dir>/Contents/Home，craft 自带的是 <dir>/Home。
 */
export function listJavaHomes() {
  const homes = [];
  const push = (dir) => {
    if (!dir) return;
    // 普通布局：<home>/bin/java；macOS 包布局：<dir>/Contents/Home/bin/java
    if (dirExists(path.join(dir, "bin"))) {
      homes.push({ home: dir, major: majorOf(path.basename(dir)) });
      return;
    }
    if (dirExists(path.join(dir, "Contents", "Home", "bin"))) {
      homes.push({ home: path.join(dir, "Contents", "Home"), major: majorOf(path.basename(dir)) });
    }
  };

  if (process.env.JAVA_HOME) push(process.env.JAVA_HOME);
  push(path.join(os.homedir(), "Library", "Application Support", "craft-anything", "engines", "jdk", "Home"));

  const toolsDir = path.join(os.homedir(), "tools");
  try {
    for (const n of fs.readdirSync(toolsDir)) {
      if (/^jdk/i.test(n)) push(path.join(toolsDir, n));
    }
  } catch {
    /* 没有 ~/tools 就算了 */
  }

  const uniq = new Map();
  for (const h of homes) if (!uniq.has(h.home)) uniq.set(h.home, h);
  return [...uniq.values()].sort((a, b) => b.major - a.major);
}

/**
 * REA 的 Ghidra 后端要 JDK 25+（Craft 自带的 21 会让 provider 变 unavailable），
 * 所以这里优先挑版本足够高的那个，而不是 PATH 上先出现的那个。
 */
export function findJavaHome({ minMajor = 0 } = {}) {
  const homes = listJavaHomes();
  const good = homes.find((h) => h.major >= minMajor) || homes[0];
  return good ? good.home : null;
}

export function reaEnv() {
  const env = {};
  const ghidra = findGhidra();
  if (ghidra) env.GHIDRA_INSTALL_DIR = ghidra;
  const java = findJavaHome({ minMajor: 25 });
  if (java) env.JAVA_HOME = java;
  return env;
}

/** 探测两个引擎的可执行性、版本与健康摘要 */
export async function detectEngines({ withDoctor = true } = {}) {
  const out = { craft: null, rea: null, env: reaEnv() };

  const craft = findCraftCli();
  if (craft) {
    const v = await run(craft, ["--version"], { timeoutMs: 30_000 });
    out.craft = {
      path: craft,
      version: (v.stdout || v.stderr || "").trim().split("\n").pop() || null,
      ok: v.code === 0,
    };
  }

  const rea = findReaCli();
  if (rea) {
    const wrapped = nodeWrapped(rea);
    const v = await run(wrapped.command, [...wrapped.prefix, "--version"], { timeoutMs: 60_000 });
    out.rea = {
      path: rea,
      real: realTarget(rea),
      command: wrapped.command,
      prefix: wrapped.prefix,
      version: (v.stdout || v.stderr || "").trim().split("\n").pop() || null,
      ok: v.code === 0,
    };
  }

  if (withDoctor) {
    if (out.craft) {
      const d = await run(out.craft.path, ["doctor"], { timeoutMs: 120_000 });
      let parsed = null;
      try {
        parsed = JSON.parse(d.stdout);
      } catch {
        parsed = null;
      }
      if (parsed) {
        const checks = parsed.checks || [];
        out.craft.healthy = Boolean(parsed.healthy);
        out.craft.okCount = checks.filter((c) => c.status === "ok").length;
        out.craft.warnCount = checks.filter((c) => c.status === "warn").length;
        out.craft.failCount = checks.filter((c) => c.status === "fail").length;
        out.craft.engines = checks
          .filter((c) => String(c.name).startsWith("engine:") && c.status === "ok")
          .map((c) => ({ id: String(c.name).slice(7), detail: c.message }));
      } else {
        out.craft.healthy = null;
        out.craft.doctorError = (d.stderr || d.stdout).slice(0, 300);
      }
    }
    if (out.rea) {
      const d = await run(out.rea.command, [...out.rea.prefix, "doctor"], {
        timeoutMs: 240_000,
        env: out.env,
      });
      const text = (d.stdout || "") + (d.stderr || "");
      const m = text.match(/healthy:\s*(true|false)/);
      out.rea.healthy = m ? m[1] === "true" : null;

      // 逐个 provider 解析 available
      out.rea.providers = [];
      for (const block of text.split(/\n\s*-\s*id:\s*/).slice(1)) {
        const id = block.split("\n")[0].trim();
        const available = /\bavailable:\s*true/.test(block);
        out.rea.providers.push({ id, available });
      }
      out.rea.availableProviders = out.rea.providers.filter((p) => p.available).map((p) => p.id);
      out.rea.ghidra = out.env.GHIDRA_INSTALL_DIR || null;
      out.rea.java = out.env.JAVA_HOME || null;
      out.rea.nativeReady = out.rea.availableProviders.length > 0;
    }
  }
  return out;
}

/** 打开 Craft Anything 的 MCP 连接（净室模式默认只开 core 工具集） */
export async function openCraftMcp(craftPath, { enableToolsets = [], allowRun = false, allTools = false } = {}) {
  // --all-tools 把 17 个工具集一次全开（323 个工具），默认只露 core 的 39 个。
  // 网页捕获这类会跑代码的工具，MCP 默认回 consent_required；
  // 由调用方显式决定是否 --allow-run，默认不放行。
  const args = ["mcp", ...(allTools ? ["--all-tools"] : []), ...(allowRun ? ["--allow-run"] : [])];
  const client = new McpClient({
    name: "craft-anything",
    command: craftPath,
    args,
    timeoutMs: 180_000,
  });
  await client.start();
  for (const ts of enableToolsets) {
    const r = await client.enableToolset(ts);
    if (!r.ok) throw new Error(`无法启用工具集 ${ts}: ${r.error}`);
  }
  return client;
}

/** 打开 REA 的 MCP 连接（274 个工具默认全开） */
export async function openReaMcp(reaInfo, { timeoutMs = 180_000 } = {}) {
  const client = new McpClient({
    name: "rea",
    command: reaInfo.command,
    args: [...reaInfo.prefix, "mcp"],
    env: reaEnv(),
    timeoutMs,
  });
  await client.start();
  return client;
}

/** 解析 craft 项目里的 craft.json，取检查结论 */
export function readCraftProject(projectDir) {
  const p = path.join(projectDir, "craft.json");
  if (!fileExists(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}
