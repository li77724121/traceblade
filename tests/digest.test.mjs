import assert from "node:assert/strict";
import test from "node:test";
import { evidenceDigest } from "../src/mcp.mjs";

const reaPayload = {
  evidence_id: "ev_74d98926871d5438a1e358945c0e02b1",
  subject: { identity: { format: "mach-o", architecture: "x86_64" } },
  normalized_result: { segment_count: 17, procedure_count: 220, string_count: 306 },
};

test("能读到 REA 的 evidence_id", () => {
  assert.equal(evidenceDigest(reaPayload).id, "ev_74d98926871d5438a1e358945c0e02b1");
});

test("没有 summary 字段时用结构拼一句人话", () => {
  assert.equal(evidenceDigest(reaPayload).summary, "x86_64 · 17 段 · 220 个过程 · 306 条字符串");
});

test("空对象与 null 不崩", () => {
  assert.deepEqual(evidenceDigest(null), { id: null, summary: null });
  assert.deepEqual(evidenceDigest({}), { id: null, summary: null });
});

test("已有 summary 时优先用它", () => {
  assert.equal(evidenceDigest({ evidence_id: "ev_1", summary: "三档宽度都比对过" }).summary, "三档宽度都比对过");
});

test("结果只在 result 里带 architecture/kind 时也能出摘要", () => {
  const p = {
    result: {
      path: "/bin/ls",
      kind: "executable",
      format: "mach-o-universal",
      architecture: "arm64",
      sha256: "3be943172b502b245545fbfd57706c210fabb9ee058829c5bf00c3f67c8fb474",
    },
  };
  assert.equal(evidenceDigest(p).summary, "arm64 · executable");
});
