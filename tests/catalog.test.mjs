import test from "node:test";
import assert from "node:assert/strict";
import {
  INTENTS,
  buildCatalog,
  classifyTool,
  isRiskyTool,
  parseToolArgs,
  parseToolRef,
  renderCatalog,
  WRAPPED,
} from "../src/catalog.mjs";

const REA_SAMPLE = [
  { name: "open_binary", description: "Open a native binary, archive or package for analysis." },
  { name: "binary_overview", description: "Summarise a loaded binary." },
  { name: "binary_session", description: "Show the current analysis session." },
  { name: "inspect_binary_hardening", description: "Static hardening checks." },
  { name: "batch_decompile", description: "Decompile many functions." },
  { name: "get_call_graph", description: "Call graph." },
  { name: "inspect_macho", description: "Mach-O headers." },
  { name: "analyze_swift_types", description: "Swift type metadata." },
  { name: "inspect_android_package", description: "APK declarations." },
];

const CRAFT_SAMPLE = [
  { name: "core_target_open", description: "Open a target." },
  { name: "core_session_show", description: "Session state." },
  { name: "web_site_open", description: "Open a website in the browser." },
  { name: "web_site_capture", description: "Capture screenshots and design tokens." },
  { name: "web_standin_build", description: "Build a stand-in backend from a HAR." },
  { name: "native_function_pseudocode", description: "Clean-room pseudocode." },
  { name: "engines_install", description: "Download and install an engine." },
  { name: "run_shell", description: "Run a command." },
];

test("意图归类：网页工具进「网页与界面令牌」", () => {
  assert.equal(classifyTool("web_site_capture").id, "web");
  assert.equal(classifyTool("web_standin_build").id, "web");
});

test("意图归类：反编译类进「代码与反编译」", () => {
  assert.equal(classifyTool("native_function_pseudocode").id, "code");
  assert.equal(classifyTool("batch_decompile").id, "code");
  assert.equal(classifyTool("get_call_graph").id, "code");
});

test("意图归类：加固检查不会被「binary」抢走", () => {
  assert.equal(classifyTool("inspect_binary_hardening").id, "hardening");
});

test("意图归类：同名工具按命中词根长度分出主次", () => {
  // binary_overview：overview(8) 比 binary(6) 长 → 结构与清单
  assert.equal(classifyTool("binary_overview").id, "structure");
  // inspect_macho：macho(5) 命中结构
  assert.equal(classifyTool("inspect_macho").id, "structure");
});

test("意图归类：完全陌生就进「其它」，不硬塞", () => {
  const r = classifyTool("zzz_mystery_thing");
  assert.equal(r.id, "other");
  assert.equal(r.label, "其它");
});

test("风险识别：跑代码/装东西的工具被标出来", () => {
  assert.equal(isRiskyTool("run_shell"), true);
  assert.equal(isRiskyTool("engines_install"), true);
  assert.equal(isRiskyTool("core_target_open"), true);
  assert.equal(isRiskyTool("binary_overview"), false);
  assert.equal(isRiskyTool("batch_decompile"), false);
});

test("合并两份清单：数量、同名、双方都有货的意图", () => {
  const c = buildCatalog({ rea: REA_SAMPLE, craft: CRAFT_SAMPLE });
  assert.equal(c.engines.rea, 9);
  assert.equal(c.engines.craft, 8);
  assert.equal(c.total, 17);
  assert.deepEqual(c.shared, []);
  assert.ok(c.bothEngines.length > 0);
  // 每个工具都带意图标签，没有 undefined
  for (const t of c.tools) {
    assert.ok(t.intent && t.intentLabel, `${t.name} 缺意图`);
  }
});

test("合并两份清单：同名工具会进 shared", () => {
  const c = buildCatalog({
    rea: [{ name: "binary_overview" }],
    craft: [{ name: "binary_overview" }],
  });
  assert.deepEqual(c.shared, ["binary_overview"]);
  assert.equal(c.total, 2);
});

test("合并两份清单：空输入不炸", () => {
  const c = buildCatalog({});
  assert.equal(c.total, 0);
  assert.deepEqual(c.intents, []);
});

test("工具引用解析：正常、缺冒号、引擎写错、工具名空", () => {
  assert.deepEqual(parseToolRef("rea:binary_session"), { engine: "rea", tool: "binary_session" });
  assert.deepEqual(parseToolRef(" craft : web_site_open "), { engine: "craft", tool: "web_site_open" });
  assert.throws(() => parseToolRef("binary_session"), /引擎:工具名/);
  assert.throws(() => parseToolRef("ghidra:open_binary"), /只能是 rea 或 craft/);
  assert.throws(() => parseToolRef("rea:"), /后面要跟工具名/);
  assert.throws(() => parseToolRef(""), /用法/);
});

test("工具参数解析：默认空对象、内联 JSON、@文件、坏 JSON、非对象", () => {
  assert.deepEqual(parseToolArgs(undefined, () => ""), {});
  assert.deepEqual(parseToolArgs(true, () => ""), {});
  assert.deepEqual(parseToolArgs('{"file":"/bin/ls"}', () => ""), { file: "/bin/ls" });
  assert.deepEqual(parseToolArgs("@args.json", (p) => (p === "args.json" ? '{"a":1}' : "")), { a: 1 });
  assert.throws(() => parseToolArgs("@missing.json", () => {
    throw new Error("ENOENT");
  }), /读不到参数文件/);
  assert.throws(() => parseToolArgs("{oops}", () => ""), /不是合法 JSON/);
  assert.throws(() => parseToolArgs("[1,2]", () => ""), /必须是.*对象/);
});

test("渲染：概览带两边家底，逐意图给行", () => {
  const c = buildCatalog({ rea: REA_SAMPLE, craft: CRAFT_SAMPLE });
  const lines = renderCatalog(c).join("\n");
  assert.match(lines, /REA 9 个工具/);
  assert.match(lines, /Craft Anything 8 个工具/);
  assert.match(lines, /合计 17/);
  assert.match(lines, /网页与界面令牌/);
  assert.match(lines, /代码与反编译/);
});

test("渲染：--grep 会列工具名，且标出风险工具", () => {
  const c = buildCatalog({ rea: REA_SAMPLE, craft: CRAFT_SAMPLE });
  const lines = renderCatalog(c, { grep: "web_site", limit: 50 }).join("\n");
  assert.match(lines, /craft web_site_open/);
  assert.match(lines, /craft web_site_capture/);
  const risky = renderCatalog(c, { grep: "run_shell", limit: 50 }).join("\n");
  assert.match(risky, /会跑代码\/改设备/);
});

test("渲染：--intent 只留一组", () => {
  const c = buildCatalog({ rea: REA_SAMPLE, craft: CRAFT_SAMPLE });
  const lines = renderCatalog(c, { intent: "code" }).join("\n");
  assert.match(lines, /代码与反编译/);
  assert.doesNotMatch(lines, /网页与界面令牌/);
});

test("已封装映射只引用真实意图 id", () => {
  const ids = new Set(INTENTS.map((i) => i.id));
  for (const k of Object.keys(WRAPPED)) {
    assert.ok(ids.has(k), `WRAPPED 的 ${k} 不是真实意图`);
  }
});
