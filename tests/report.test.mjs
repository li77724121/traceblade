import assert from "node:assert/strict";
import test from "node:test";
import { renderHtml, renderMarkdown } from "../src/report.mjs";

const meta = {
  schema: 1,
  id: "20260101-000000-示例",
  createdAt: "2026-01-01T00:00:00.000Z",
  label: "示例案件",
  target: { value: "https://example.org", kind: "website", format: "网页", isUrl: true, sha256: null },
  engines: { craft: { version: "0.6.1" }, rea: { version: "7.0.0" } },
  evidence: [
    { seq: 1, engine: "rea", tool: "analyze_web_bundle", ms: 120, ok: true, evidenceId: "ev_1", summary: "12 个模块", file: "evidence/01.json", sha256: "a".repeat(64) },
    { seq: 2, engine: "craft", tool: "rebuild", ms: 250000, ok: true, evidenceId: null, summary: "93% 相似", file: "evidence/02.json", sha256: "b".repeat(64) },
  ],
  checks: [{ kind: "web-visual", similarity: 93.2, passed: true, minSimilarity: 0.9, widths: [{ width: 390, alike: 0.88, layout: 0.99, detail: 0.76, heightOurs: 928, heightTheirs: 928 }], textAlike: 0.34, claims: "3 of 3 claims hold", note: "干净" }],
  findings: [{ confidence: "observed", statement: "三档宽度都比对过。" }],
  unknowns: [{ text: "没有原生反编译后端", from: "rea:batch_decompile" }],
  gate: { cleanRoom: true, costUsd: 0, publicRelease: false },
};

test("Markdown 报告含目标、证据表、合规声明", () => {
  const md = renderMarkdown(meta);
  assert.match(md, /# 逆向案件报告/);
  assert.match(md, /https:\/\/example\.org/);
  assert.match(md, /\| 1 \| rea \| `analyze_web_bundle`/);
  assert.match(md, /净室/);
  assert.match(md, /3 of 3 claims hold/);
});

test("HTML 报告是自包含页面，且带相似度条", () => {
  const html = renderHtml(meta);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /溯刃/);
  assert.match(html, /390px/);
  assert.match(html, /93\.20%/);
  assert.ok(!html.includes("<script"), "报告不应内联可执行脚本");
});

test("空证据也不崩", () => {
  const empty = { ...meta, evidence: [], checks: [], findings: [], unknowns: [] };
  assert.match(renderMarkdown(empty), /本案件还没有证据/);
  assert.match(renderHtml(empty), /本案件还没有证据/);
});

test("HTML 转义目标里的尖括号", () => {
  const evil = { ...meta, target: { ...meta.target, value: "<img src=x onerror=alert(1)>" } };
  const html = renderHtml(evil);
  assert.ok(html.includes("&lt;img"));
  assert.ok(!html.includes("<img src=x"));
});
