import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { classify, classifyMagic, magicOf } from "../src/route.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "tb-route-"));

function writeWithMagic(magicHex, ext = "") {
  const dir = tmp();
  const p = path.join(dir, `sample${ext}`);
  const buf = Buffer.concat([Buffer.from(magicHex, "hex"), Buffer.alloc(32, 1)]);
  fs.writeFileSync(p, buf);
  return p;
}

test("网址走网页链路，能力点落在 Craft 重建 + REA 打包产物分析", () => {
  const plan = classify("https://example.org/path?q=1");
  assert.equal(plan.kind, "website");
  assert.equal(plan.isUrl, true);
  assert.ok(plan.engines.includes("craft"));
  assert.ok(plan.steps.some((s) => s.tool === "rebuild"));
});

test("ELF 头被识别为原生二进制", () => {
  const p = writeWithMagic("7f454c46", ".bin");
  assert.equal(magicOf(p).startsWith("7f454c46"), true);
  const plan = classify(p);
  assert.equal(plan.kind, "native");
  assert.equal(plan.format, "ELF");
});

test("Mach-O 头被识别，且分析链从 open_binary 开始", () => {
  const p = writeWithMagic("cffaedfe", ".out");
  const plan = classify(p);
  assert.equal(plan.kind, "native");
  assert.equal(plan.steps[0].tool, "open_binary");
  assert.equal(plan.steps[0].engine, "rea");
});

test("APK 不被 ZIP 魔术字节带偏", () => {
  const p = writeWithMagic("504b0304", ".apk");
  const plan = classify(p);
  assert.equal(plan.kind, "android");
});

test("PE 头识别为 .NET/托管候选", () => {
  const p = writeWithMagic("4d5a", ".dll");
  assert.equal(classify(p).kind, "managed");
});

test("Electron 目录走 Electron 链路", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ dependencies: { electron: "30.0.0" } }));
  const plan = classify(dir);
  assert.equal(plan.kind, "electron");
  assert.ok(plan.steps.some((s) => s.tool === "analyze_javascript_application"));
});

test("源码目录不假装需要逆向", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ dependencies: { express: "4" } }));
  const plan = classify(dir);
  assert.equal(plan.kind, "source-tree");
  assert.deepEqual(plan.engines, []);
});

test("无法识别的文件不猜类型", () => {
  const p = writeWithMagic("00000000aabbccdd".slice(0, 8), ".dat");
  const plan = classify(p);
  assert.equal(plan.kind, "unknown");
  assert.deepEqual(plan.engines, []);
});

test("classifyMagic 对空输入安全", () => {
  assert.equal(classifyMagic(null), null);
  assert.equal(classifyMagic(""), null);
  assert.equal(classifyMagic("deadbeef"), null);
});
