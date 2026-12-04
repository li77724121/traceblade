// 全能力编目：把两个引擎真实暴露的工具整理成一张可查询、可核查的能力面。
// 全部是纯函数，不连网络、不起进程，方便离线单测。

/**
 * 意图分组。按「用户想干什么」分，不按引擎分。
 * hints 是这个意图下的工具名常见词根；匹配时取最长命中，长度相同按本表顺序。
 */
export const INTENTS = [
  {
    id: "evidence",
    label: "取证与账本",
    hints: ["evidence", "bookmark", "ledger", "provenance", "cross_reference", "session", "inbox"],
  },
  {
    id: "conclude",
    label: "结论与披露",
    hints: ["finding", "hypothesis", "conclusion", "exposure", "risk_", "report", "audit"],
  },
  {
    id: "hardening",
    label: "加固与签名",
    hints: ["hardening", "hardened", "signature", "codesign", "entitlement", "notariz", "mitigation", "yara", "sandbox", "integrity", "vulnerab", "sybil", "secret_scan"],
  },
  {
    id: "navigate",
    label: "定位与标注",
    hints: ["address", "procedure", "comment", "goto", "cursor", "inline", "label", "list_names", "demangle", "file_offset", "relocat", "search_bytes", "read_bytes", "listing", "rename", "bookmark_name"],
  },
  {
    id: "code",
    label: "代码与反编译",
    hints: ["decompile", "pseudocode", "pseudo_code", "call_graph", "callgraph", "callees", "callers", "disassem", "assembly", "function", "method", "symbol", "xref", "branch", "wasm", "javascript", "web_bundle", "bytecode", "class_dex", "native_", "source_", "js_source", "il2cpp"],
  },
  {
    id: "strings",
    label: "字符串与配置",
    hints: ["string", "plist", "manifest", "config", "preference", "localiz", "constant", "nvs"],
  },
  {
    id: "web",
    label: "网页与界面令牌",
    hints: ["web_", "site_", "browser", "page_", "pages_", "pixel", "dom", "css", "a11y", "stylesheet", "screenshot", "walkthrough", "standin", "snapshot", "capture", "network_capture", "har", "coverage"],
  },
  {
    id: "ui",
    label: "原生界面与观察",
    hints: ["native_ui", "observe_native_ui", "observe_native_calls", "accessibility", "ax_", "window_", "menubar", "tray", "interface_builder", "desktop_application"],
  },
  {
    id: "mobile",
    label: "移动端",
    hints: ["android", "apk", "jadx", "apktool", "adb_", "frida", "ios_", "ipa", "xcode", "objc", "swift", "java_class"],
  },
  {
    id: "platform",
    label: "平台与打包格式",
    hints: ["apple", "devicetree", "kernel", "uefi", "esp_", "deb_", "pyc", "shortcut", "msix", "appx", "electron", "asset_catalog", "gpu_code", "unity", "game_", "pak", "manag", "firmware", "embedded", "evm", "dwarf", "architectures", "objdump", "rizin", "cutter"],
  },
  {
    id: "runtime",
    label: "运行时与调试",
    hints: ["runtime", "lldb", "gdb", "attach", "process_", "debug", "trace_", "watch_", "listener", "crash", "execute_", "command"],
  },
  {
    id: "data",
    label: "数据与文档",
    hints: ["database", "sqlite", "document", "pdf", "office", "xlsx", "docx", "csv", "archive", "format_", "pkg_", "asset"],
  },
  {
    id: "rebuild",
    label: "重建与替代实现",
    hints: ["rebuild", "replicate", "reconstruct", "regenerat", "scaffold", "design_"],
  },
  {
    id: "project",
    label: "工程与装置",
    hints: ["project", "target", "toolset", "setup", "engine", "doctor", "install", "settings", "workspace", "build_file", "ai_model", "packed"],
  },
  {
    id: "structure",
    label: "结构与清单",
    hints: ["overview", "layout", "segment", "section", "header", "artifact", "binary", "macho", "mach_o", "elf", "pe_", "resource", "inspect_pe", "load_image", "data_type", "instruction", "entropy", "unknown", "bytes"],
  },
];

export const OTHER_INTENT = { id: "other", label: "其它" };

const RISKY = /(^|_)(run|exec|execute|spawn|kill|inject|install|uninstall|delete|remove|deploy|flash|format|patch|apply|attach|upload|submit|reset|clear|drop|write|put|post|send|create|update|set|enable|disable|start|stop|open|close)(_|$)/;

/** 会跑代码或改设备的工具（启发式；不是权威判定，两个引擎自己的审批才是） */
export function isRiskyTool(name) {
  return RISKY.test(String(name || "").toLowerCase());
}

/** 把一个工具名归到最贴合的意图（取最长命中词根；同长按 INTENTS 顺序） */
export function classifyTool(name) {
  const n = String(name || "").toLowerCase();
  let best = null;
  for (const intent of INTENTS) {
    for (const hint of intent.hints) {
      if (!n.includes(hint)) continue;
      if (!best || hint.length > best.len) best = { intent, len: hint.length, hint };
    }
  }
  return best ? { id: best.intent.id, label: best.intent.label, hint: best.hint } : { ...OTHER_INTENT, hint: null };
}

/** 溯刃自己已经封装成命令的能力（诚实标注：没封装的，就只能靠 call 直调） */
export const WRAPPED = {
  evidence: ["learn", "call --record"],
  structure: ["learn"],
  code: ["learn"],
  hardening: ["learn"],
  strings: ["learn"],
  web: ["clone --capture-only"],
  rebuild: ["rebuild", "clone"],
  project: ["doctor", "capabilities"],
  mobile: ["learn（走 REA 的 android 工具）"],
};

function normalizeTools(list, engine) {
  return (list || [])
    .filter((t) => t && t.name)
    .map((t) => {
      const c = classifyTool(t.name);
      return {
        engine,
        name: String(t.name),
        title: String(t.description || t.title || "").split("\n")[0].slice(0, 160),
        intent: c.id,
        intentLabel: c.label,
        risky: isRiskyTool(t.name),
      };
    });
}

/**
 * 合并两份工具清单。
 * @returns {{total:number, engines:{rea:number, craft:number}, tools:Array, intents:Array, shared:string[], bothEngines:string[]}}
 */
export function buildCatalog({ rea = [], craft = [] } = {}) {
  const tools = [...normalizeTools(rea, "rea"), ...normalizeTools(craft, "craft")];

  const seen = new Map();
  for (const t of tools) seen.set(t.name, [...(seen.get(t.name) || []), t.engine]);
  const shared = [...seen.entries()].filter(([, e]) => e.length > 1).map(([name]) => name).sort();

  const groups = new Map();
  for (const t of tools) {
    if (!groups.has(t.intent)) {
      groups.set(t.intent, { id: t.intent, label: t.intentLabel, rea: [], craft: [], risky: 0 });
    }
    const g = groups.get(t.intent);
    g[t.engine].push(t.name);
    if (t.risky) g.risky += 1;
  }

  const order = [...INTENTS.map((i) => i.id), OTHER_INTENT.id];
  const intents = [...groups.values()]
    .map((g) => ({
      ...g,
      total: g.rea.length + g.craft.length,
      wrapped: WRAPPED[g.id] || [],
      bothEngines: g.rea.length > 0 && g.craft.length > 0,
    }))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return {
    total: tools.length,
    engines: { rea: tools.filter((t) => t.engine === "rea").length, craft: tools.filter((t) => t.engine === "craft").length },
    tools: tools.sort((a, b) => (a.intent === b.intent ? a.name.localeCompare(b.name) : order.indexOf(a.intent) - order.indexOf(b.intent))),
    intents,
    shared,
    bothEngines: intents.filter((i) => i.bothEngines).map((i) => i.id),
  };
}

/** 解析 `rea:binary_session` 这类工具引用 */
export function parseToolRef(ref) {
  const s = String(ref || "").trim();
  if (!s) throw new Error("用法：traceblade call <rea|craft>:<工具名>");
  const idx = s.indexOf(":");
  if (idx < 0) throw new Error(`工具引用要写成 引擎:工具名，例如 rea:binary_session（收到「${s}」）`);
  const engine = s.slice(0, idx).trim().toLowerCase();
  const tool = s.slice(idx + 1).trim();
  if (engine !== "rea" && engine !== "craft") throw new Error(`引擎只能是 rea 或 craft（收到「${engine}」）`);
  if (!tool) throw new Error(`「${engine}:」后面要跟工具名`);
  return { engine, tool };
}

/** 把 --args 的值解析成对象（支持 @file） */
export function parseToolArgs(raw, readText) {
  if (raw === undefined || raw === null || raw === true) return {};
  if (raw === false) return {};
  let text = String(raw);
  if (text.startsWith("@")) {
    const p = text.slice(1);
    try {
      text = readText(p);
    } catch {
      throw new Error(`读不到参数文件：${p}`);
    }
  }
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new Error(`--args 不是合法 JSON：${String(e.message).slice(0, 120)}`);
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("--args 必须是一个 JSON 对象");
  return obj;
}

function pad(s, n) {
  const w = [...String(s)].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);
  return String(s) + " ".repeat(Math.max(0, n - w));
}

/** 渲染讲座式文本 */
export function renderCatalog(catalog, { grep, intent, engine, list = false, limit = 40 } = {}) {
  const lines = [];
  lines.push(`引擎：REA ${catalog.engines.rea} 个工具 · Craft Anything ${catalog.engines.craft} 个工具 · 合计 ${catalog.total}`);
  if (catalog.shared.length) lines.push(`同名工具（两边都有）：${catalog.shared.join("、")}`);
  lines.push("");

  const g = grep ? String(grep).toLowerCase() : null;
  const rows = catalog.intents.filter((r) => !intent || r.id === intent);
  const w1 = Math.max(...rows.map((r) => [...r.label].reduce((a, c) => a + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)), 10) + 2;

  lines.push(`${pad("意图", w1)}${pad("REA", 6)}${pad("Craft", 7)}溯刃已封装`);
  for (const r of rows) {
    lines.push(`${pad(r.label, w1)}${pad(String(r.rea.length), 6)}${pad(String(r.craft.length), 7)}${r.wrapped.length ? r.wrapped.join(" / ") : "— 只能 call 直调"}`);
  }

  if (list || g) {
    const picked = catalog.tools.filter((t) => (!intent || t.intent === intent) && (!engine || t.engine === engine) && (!g || t.name.toLowerCase().includes(g) || t.title.toLowerCase().includes(g)));
    lines.push("");
    lines.push(`工具清单（${picked.length} 个${picked.length > limit ? `，只显示前 ${limit} 个` : ""}）：`);
    for (const t of picked.slice(0, limit)) {
      const flag = t.risky ? " [会跑代码/改设备]" : "";
      lines.push(`  ${t.engine.padEnd(5)} ${t.name}${flag}`);
      if (t.title) lines.push(`        ${t.title}`);
    }
    if (picked.length > limit) lines.push(`  …还有 ${picked.length - limit} 个，用 --grep 缩小范围`);
  }
  return lines;
}
