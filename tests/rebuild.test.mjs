import assert from "node:assert/strict";
import test from "node:test";
import { parseRebuildOutput } from "../src/rebuild.mjs";

const LOG = `
  · rebuild check
[Build] The builder checked its work: about 100% like the original, 3 of 3 claims hold.
Preview: http://127.0.0.1:56837/
[Check] Checking the build against the original…
[Check 1] 100% alike — 1440 px: 100% alike (layout 100%, detail 100%; page height 900 vs 900 px); 768 px: 100% alike (layout 100%, detail 100%; page height 900 vs 900 px); 390 px: 100% alike (layout 100%, detail 100%; page height 928 vs 928 px); text 100% alike
[Ready] Ready: about 100% like the original, 3 of 3 claims hold.
Done. Ready: about 100% like the original, 3 of 3 claims hold.
`;

test("能解析逐宽度相似度、文案相似与声明", () => {
  const r = parseRebuildOutput(LOG);
  assert.equal(r.checks.length, 3);
  assert.deepEqual(r.checks.map((c) => c.width), [1440, 768, 390]);
  assert.equal(r.checks[2].heightOurs, 928);
  assert.equal(r.checks[2].detail, 0.76 / 0.76);
  assert.equal(r.textAlike, 1);
  assert.equal(r.claims, "3 of 3 claims hold");
  assert.equal(r.preview, "http://127.0.0.1:56837/");
  assert.equal(r.done, true);
});

test("部分失败时也能读出宽度行", () => {
  const partial = "[Check 1] 88% alike — 390 px: 88% alike (layout 99%, detail 76%; page height 928 vs 928 px)";
  const r = parseRebuildOutput(partial);
  assert.equal(r.checks.length, 1);
  assert.equal(r.checks[0].alike, 0.88);
});

test("完全没比对输出时返回空而不是编数字", () => {
  const r = parseRebuildOutput("error: the following required arguments were not provided: <REQUEST>");
  assert.equal(r.checks.length, 0);
  assert.equal(r.percent, null);
  assert.equal(r.done, false);
});
