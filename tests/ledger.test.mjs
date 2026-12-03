import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "tb-ledger-"));
process.env.TRACEBLADE_HOME = home;

const { addEvidence, addCheck, createCase, latestCase, listCases, loadCase } = await import("../src/ledger.mjs");

const plan = { value: "/tmp/x.bin", kind: "native", format: "ELF", isUrl: false, exists: true };

test("建案件会在数据目录下生成 case.json 与证据目录", () => {
  const { id, dir, meta } = createCase({ target: "/tmp/x.bin", plan, label: "测试案件" });
  assert.ok(fs.existsSync(path.join(dir, "case.json")));
  assert.ok(fs.existsSync(path.join(dir, "evidence")));
  assert.equal(meta.target.kind, "native");
  assert.equal(meta.gate.costUsd, 0);
  const again = loadCase(id);
  assert.equal(again.meta.id, id);
});

test("证据落盘并进账本，带 sha256", () => {
  const { dir, meta } = createCase({ target: "/tmp/y.bin", plan, label: "证据案件" });
  const entry = addEvidence(dir, meta, {
    engine: "rea",
    tool: "binary_overview",
    ms: 12,
    ok: true,
    evidenceId: "ev_abc",
    summary: "3 segments",
    raw: { id: "ev_abc", summary: "3 segments" },
  });
  assert.equal(entry.seq, 1);
  assert.equal(entry.evidenceId, "ev_abc");
  assert.match(entry.sha256, /^[0-9a-f]{64}$/);
  const reloaded = loadCase(meta.id).meta;
  assert.equal(reloaded.evidence.length, 1);
  assert.equal(reloaded.evidence[0].file.startsWith("evidence/"), true);
});

test("失败证据会同时写进 unknowns", () => {
  const { dir, meta } = createCase({ target: "/tmp/z.bin", plan });
  addEvidence(dir, meta, {
    engine: "rea",
    tool: "batch_decompile",
    ok: false,
    summary: "失败",
    raw: { error: "no provider" },
    limitation: "没有原生反编译后端",
  });
  assert.equal(meta.unknowns.length, 1);
  assert.match(meta.unknowns[0].text, /原生反编译/);
});

test("检查结果与案件列表可用", () => {
  const { dir, meta } = createCase({ target: "https://example.org", plan: { ...plan, kind: "website", isUrl: true }, label: "站点" });
  addCheck(dir, meta, { kind: "web-visual", similarity: 93.2, passed: true });
  const all = listCases();
  assert.ok(all.length >= 3);
  assert.equal(typeof latestCase(), "string");
  const id = all.find((c) => c.target.kind === "website").id;
  assert.ok(fs.existsSync(path.join(home, "cases", id, "case.json")));
});

test("同一秒内多个中文标签不会互相覆盖", () => {
  const a = createCase({ target: "https://example.org", plan, label: "站点甲" });
  const b = createCase({ target: "https://example.org", plan, label: "站点乙" });
  assert.notEqual(a.id, b.id);
  assert.ok(fs.existsSync(path.join(a.dir, "case.json")));
  assert.ok(fs.existsSync(path.join(b.dir, "case.json")));
});
