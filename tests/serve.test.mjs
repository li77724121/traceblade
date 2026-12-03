import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tb-serve-"));
process.env.TRACEBLADE_HOME = tmp;

const ID = "20261203-999999-example.net";
const dir = path.join(tmp, "cases", ID);
fs.mkdirSync(path.join(dir, "capture"), { recursive: true });
fs.writeFileSync(
  path.join(dir, "case.json"),
  JSON.stringify({
    id: ID,
    label: null,
    createdAt: "2026-12-03T00:00:00.000Z",
    target: { value: "https://example.net", kind: "website", format: "网页", isUrl: true, sha256: null },
    engines: { craft: { version: "0.6.1" }, rea: null },
    evidence: [],
    checks: [],
    findings: [],
    unknowns: [],
    brief: {
      url: "https://example.net",
      title: "Example Domain",
      at: "2026-12-03T00:00:00.000Z",
      captureDir: path.join(dir, "capture"),
      captureRel: "capture",
      htmlBytes: 2358,
      screenshots: [{ cssWidth: 1440, file: "screenshot-1440.png", cut: false }],
      theme: { background: "#eeeeee", text: "#000000", accent: "#0000ee" },
      lines: ["配色：背景 #eeeeee，正文 #000000，强调 #0000ee"],
      counts: { outline: 8 },
      limitations: [],
    },
  }),
  "utf8",
);
// 1x1 PNG
const png = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001",
  "hex",
);
fs.writeFileSync(path.join(dir, "capture", "screenshot-1440.png"), png);

const { startServer } = await import("../src/serve.mjs");
const server = startServer({ port: 0, quiet: true });
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;

test.after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("/health 返回 ok", async () => {
  const r = await fetch(`${base}/health`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
});

test("案件台首页列出案件并带尾斜杠链接", async () => {
  const r = await fetch(`${base}/`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /案件台/);
  assert.ok(html.includes(`/case/${ID}/`));
});

test("/case/<id> 重定向到带斜杠的地址", async () => {
  const r = await fetch(`${base}/case/${ID}`, { redirect: "manual" });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), `/case/${ID}/`);
});

test("/case/<id>/ 返回报告 HTML", async () => {
  const r = await fetch(`${base}/case/${ID}/`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  const html = await r.text();
  assert.match(html, /溯刃/);
  assert.match(html, /capture\/screenshot-1440\.png/);
});

test("报告里的截图能从同一个前缀取到", async () => {
  const r = await fetch(`${base}/case/${ID}/capture/screenshot-1440.png`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.subarray(1, 4).toString(), "PNG");
});

test("不存在的案件和不存在的文件都 404", async () => {
  assert.equal((await fetch(`${base}/case/nope-nope/`)).status, 404);
  assert.equal((await fetch(`${base}/case/${ID}/capture/missing.png`)).status, 404);
});

test("越界路径被拒", async () => {
  const r = await fetch(`${base}/case/${ID}/capture/../../../../etc/hosts`);
  assert.ok([403, 404].includes(r.status), `实际 ${r.status}`);
});

test("案件号里的目录穿越被拒", async () => {
  const bad = encodeURIComponent("../../etc");
  const r1 = await fetch(`${base}/api/case/${bad}`);
  assert.ok([400, 404].includes(r1.status), `api 实际 ${r1.status}`);
  const r2 = await fetch(`${base}/case/${bad}/`);
  assert.ok([403, 404].includes(r2.status), `页面实际 ${r2.status}`);
});

test("首页对 label 与 target 做转义", async () => {
  const evil = "20261203-999998-evil";
  const d = path.join(tmp, "cases", evil);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(
    path.join(d, "case.json"),
    JSON.stringify({
      id: evil,
      label: '<img src=x onerror="alert(1)">',
      createdAt: "2026-12-03T00:00:00.000Z",
      target: { value: "https://a<b>.example", kind: "website", format: "网页" },
      engines: {},
      evidence: [],
      checks: [],
      findings: [],
      unknowns: [],
    }),
    "utf8",
  );
  const html = await (await fetch(`${base}/`)).text();
  assert.ok(!html.includes("<img src=x"), "label 漏出未转义标签");
  assert.ok(!html.includes("a<b>"), "target 漏出未转义标签");
  assert.ok(html.includes("&lt;img src=x"), "应转义成实体");
});
