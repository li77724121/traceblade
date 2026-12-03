// 学习阶段：按目标类型跑真实引擎调用，把证据收进账本
import fs from "node:fs";
import path from "node:path";
import { addEvidence, addFinding, setEngines } from "./ledger.mjs";
import { evidenceDigest } from "./mcp.mjs";
import { ok, info, warn, run } from "./util.mjs";

const LONG = 900_000;

/**
 * REA 的深度链路（原生/Apple/Android/JS/PE/WASM/固件/归档）。
 * needsPath 只是「这个工具可能需要路径」，真正传什么由它自己声明的 schema 决定。
 */
const REA_CHAINS = {
  native: [
    { tool: "open_binary", needsPath: true, why: "绑定目标与后端" },
    { tool: "binary_overview", why: "总览：段、函数、字符串" },
    { tool: "inspect_binary_hardening", why: "静态加固面" },
  ],
  apple: [
    { tool: "open_binary", needsPath: true, why: "绑定产物" },
    { tool: "inspect_macho", why: "切片与加载命令" },
    { tool: "inspect_binary_hardening", why: "静态加固面" },
  ],
  android: [{ tool: "inspect_android_package", needsPath: true, why: "包结构静态分析" }],
  javascript: [{ tool: "analyze_javascript_application", needsPath: true, why: "静态应用图" }],
  electron: [{ tool: "analyze_javascript_application", needsPath: true, why: "静态应用图" }],
  managed: [{ tool: "inspect_managed_artifact", needsPath: true, why: "程序集元数据" }],
  wasm: [{ tool: "inspect_wasm_artifact", needsPath: true, why: "WAT 反汇编" }],
  firmware: [{ tool: "inspect_firmware_regions", needsPath: true, why: "区域识别" }],
  archive: [{ tool: "inspect_artifact", needsPath: true, why: "成员清单" }],
  website: [],
  "source-tree": [],
  unknown: [],
};


/**
 * 胖二进制预处理：Ghidra 不接受直接导入 Universal Mach-O，
 * 先用系统自带的 lipo 抽出一份单架构切片，再交给分析后端。
 */
export async function thinForAnalysis({ plan, dir, meta }) {
  if (!plan.fat || !plan.value || !fs.existsSync(plan.value)) return { path: plan.value, thinned: false };
  const outDir = path.join(dir, "artifacts");
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.basename(plan.value).replace(/[^A-Za-z0-9._-]+/g, "_");
  for (const arch of ["arm64", "x86_64"]) {
    const out = path.join(outDir, `${base}-thin-${arch}`);
    const r = await run("/usr/bin/lipo", ["-thin", arch, plan.value, "-output", out], { timeoutMs: 120_000 });
    if (r.code === 0 && fs.existsSync(out)) {
      addEvidence(dir, meta, {
        engine: "traceblade",
        tool: `lipo -thin ${arch}`,
        ms: r.ms,
        ok: true,
        summary: `胖二进制已抽出 ${arch} 切片，供分析后端使用`,
        raw: { arch, source: plan.value, output: out, stderr: r.stderr.slice(0, 500) },
      });
      info(`胖二进制：已抽出 ${arch} 切片`);
      return { path: out, thinned: true, arch };
    }
  }
  addEvidence(dir, meta, {
    engine: "traceblade",
    tool: "lipo -thin",
    ok: false,
    summary: "抽切片失败，将直接分析原文件（可能被后端拒绝）",
    raw: { source: plan.value },
    limitation: "无法把 Universal Mach-O 抽成单架构切片，原生后端可能拒绝该目标",
  });
  return { path: plan.value, thinned: false };
}

/**
 * 按工具自己声明的 inputSchema 组装入参：
 * 只传它认识的键，避免「参数不匹配」这类无意义失败。
 */
export async function argsFromSchema(client, tool, plan) {
  const schema = await client.toolSchema(tool);
  if (!schema) return {};
  const props = schema.properties || {};
  const args = {};
  if (props.path && plan.value) args.path = plan.value;
  if (props.input_path && plan.value) args.input_path = plan.value;
  if (props.detail) args.detail = "summary";
  return args;
}

/** 用 REA 的 MCP 跑一条链路 */
export async function learnWithRea({ reaClient, plan, dir, meta, log = info }) {
  const chain = REA_CHAINS[plan.kind] || [];
  if (!chain.length) {
    log(`目标类型 ${plan.kind} 没有 REA 深度链（该类型的能力在 Craft 侧）`);
    return { ran: 0, ok: 0 };
  }
  const target = await thinForAnalysis({ plan, dir, meta });
  const effectivePlan = target.thinned ? { ...plan, value: target.path, fat: false } : plan;

  let ran = 0;
  let passed = 0;
  for (const step of chain) {
    if (!(await reaClient.hasTool(step.tool))) {
      const limitation = `REA 没有暴露 ${step.tool}（本版本不支持该目标类型）`;
      addEvidence(dir, meta, {
        engine: "rea",
        tool: step.tool,
        ok: false,
        summary: "工具不可用",
        raw: { tool: step.tool, available: false },
        limitation,
      });
      warn(limitation);
      continue;
    }
    log(`REA → ${step.tool}（${step.why}）`);
    const args = await argsFromSchema(reaClient, step.tool, effectivePlan);
    const res = await reaClient.call(step.tool, args, LONG);
    ran += 1;
    if (res.ok) passed += 1;
    const digest = evidenceDigest(res.json);
    const errCode = res.json?.error?.code || null;
    const errMsg = res.json?.error?.message || res.error;
    addEvidence(dir, meta, {
      engine: "rea",
      tool: step.tool,
      ms: res.ms,
      ok: res.ok,
      evidenceId: digest.id,
      summary: digest.summary || (res.ok ? "已返回证据" : null),
      raw: res.json || { text: res.text.slice(0, 8000), error: res.error },
      limitation: res.ok ? null : `REA ${step.tool} 失败${errCode ? `（${errCode}）` : ""}：${String(errMsg).slice(0, 220)}`,
    });
    if (res.ok) {
      ok(`${step.tool} 完成（${res.ms} ms${digest.id ? ` · ${String(digest.id).slice(0, 18)}…` : ""}）`);
    } else {
      warn(`${step.tool} 失败${errCode ? `（${errCode}）` : ""}：${String(errMsg).slice(0, 150)}`);
    }
  }
  return { ran, ok: passed };
}

/** 各类型里 Craft 侧真正该用的工具集，以及一个总览类探针 */
const CRAFT_SIDE = {
  website: { toolset: "browser", probe: null },
  javascript: { toolset: "javascript", probe: null },
  electron: { toolset: "javascript", probe: null },
  android: { toolset: "android", probe: null },
  apple: { toolset: "apple", probe: null },
  native: { toolset: "native", probe: "native_function_pseudocode" },
  managed: { toolset: "managed", probe: null },
  wasm: { toolset: "formats", probe: null },
  firmware: { toolset: "formats", probe: null },
  archive: { toolset: "formats", probe: null },
};

/**
 * Craft 侧：净室模式是它的设计约束——它不会去看目标内部。
 * 所以这里如实记录两件事：工具集能否启用、以及（对原生目标）它是否按设计拒绝。
 */
export async function learnWithCraft({ craftClient, plan, dir, meta, log = info }) {
  const side = CRAFT_SIDE[plan.kind];
  if (!side) return { ran: 0, ok: 0 };

  const r = await craftClient.enableToolset(side.toolset);
  addEvidence(dir, meta, {
    engine: "craft",
    tool: `enable_toolset:${side.toolset}`,
    ms: r.ms,
    ok: r.ok,
    summary: r.ok ? `Craft 工具集 ${side.toolset} 已启用` : "启用失败",
    raw: r.json || { text: r.text },
    limitation: r.ok ? null : `Craft 工具集 ${side.toolset} 启用失败：${String(r.error).slice(0, 160)}`,
  });
  if (!r.ok) {
    warn(`无法启用 Craft 工具集 ${side.toolset}`);
    return { ran: 1, ok: 0 };
  }
  info(`已启用 Craft 工具集 ${side.toolset}`);

  if (!side.probe) {
    return { ran: 1, ok: 1 };
  }

  // 净室模式下这类工具可能不在 tools/list 里，但按名字试一次能拿到引擎自己的拒绝理由，
  // 这比「猜测它不支持」更有价值。
  const listed = await craftClient.hasTool(side.probe);
  log(`Craft → ${side.probe}（${listed ? "已列出" : "未列出，按名字试一次"}）`);
  const probeArgs = await argsFromSchema(craftClient, side.probe, plan);
  const res = await craftClient.call(side.probe, probeArgs, LONG);
  const cleanRoomBlocked = /clean_room/.test(res.text || "");
  const digest = evidenceDigest(res.json);

  addEvidence(dir, meta, {
    engine: "craft",
    tool: side.probe,
    ms: res.ms,
    ok: res.ok,
    evidenceId: digest.id,
    summary: cleanRoomBlocked ? "Craft 按净室设计拒绝查看目标内部" : digest.summary,
    raw: res.json || { text: res.text.slice(0, 6000), error: res.error },
    limitation: res.ok
      ? null
      : cleanRoomBlocked
        ? "Craft 处于净室模式，按设计不查看原目标内部；原生深度分析由 REA 承担（这不是故障）"
        : `Craft ${side.probe} 失败：${String(res.error).slice(0, 180)}`,
  });

  if (cleanRoomBlocked) {
    addFinding(dir, meta, {
      statement: "Craft Anything 运行在净室模式：它拒绝查看原目标内部，只做行为观察与重建比对；因此本案件的「看进去」部分全部由 REA 提供。",
      confidence: "observed",
      evidence: [`craft:${side.probe}`],
    });
    info("Craft 净室边界已确认（拒绝查看内部，属设计）");
  }
  return { ran: 2, ok: res.ok || cleanRoomBlocked ? 2 : 1 };
}

export function summarizeLearning(plan, result) {
  const lines = [];
  lines.push(`类型：${plan.kind}（${plan.format}）`);
  lines.push(`REA 调用：${result.rea?.ran ?? 0} 次，成功 ${result.rea?.ok ?? 0} 次`);
  lines.push(`Craft 调用：${result.craft?.ran ?? 0} 次，成功 ${result.craft?.ok ?? 0} 次`);
  return lines.join("\n");
}

export { setEngines };
