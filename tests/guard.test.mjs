import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { complianceCheck, scanDir, scanText } from "../src/guard.mjs";

// 仓库里不出现真实形态的密钥串：样本在运行时拼出来。
// 这样既保留了真实的正则覆盖，也不会被自己的守门器或提交钩子误伤。
const FAKE_AWS = ["AKIA", "A".repeat(16)].join("");
const FAKE_PK = ["-----BEGIN ", "OPENSSH PRIVATE KEY-----"].join("");
const FAKE_MAIL = ["someone", "realmail.io"].join("@");

test("能抓到 AWS 密钥与私钥头", () => {
  const text = [`key = ${FAKE_AWS}`, FAKE_PK].join("\n");
  const rules = scanText(text).map((f) => f.rule);
  assert.ok(rules.includes("aws-key"));
  assert.ok(rules.includes("private-key"));
});

test("能抓到真实用户名的本机路径，但放过占位路径", () => {
  const real = "/Users/" + "alice" + "/project";
  const hits = scanText(`cd ${real}`).map((f) => f.rule);
  assert.ok(hits.includes("home-path"));
  const clean = scanText("cd ~/project 与 /Users/<you>/app").map((f) => f.rule);
  assert.ok(!clean.includes("home-path"));
});

test("邮箱规则放过 noreply 与示例域", () => {
  assert.equal(scanText("leo@users.noreply.github.com").length, 0);
  assert.equal(scanText("a@example.com").length, 0);
  assert.ok(scanText(FAKE_MAIL).some((f) => f.rule === "email"));
});

test("片段会被打码，不会把密钥原样打出来", () => {
  const f = scanText(`token=${FAKE_AWS}`)[0];
  assert.ok(f.snippet.includes("…"));
  assert.ok(!f.snippet.includes(FAKE_AWS.slice(6)));
});

test("扫目录会跳过 node_modules", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-guard-"));
  fs.mkdirSync(path.join(dir, "node_modules", "x"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules", "x", "a.js"), FAKE_AWS);
  fs.writeFileSync(path.join(dir, "ok.js"), "const a = 1;");
  assert.equal(scanDir(dir).length, 0);
});

test("合规检查要求 LICENSE / NOTICE / README 与上游归属", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-comp-"));
  let problems = complianceCheck(dir);
  assert.ok(problems.length >= 3);
  fs.writeFileSync(path.join(dir, "LICENSE"), "MIT");
  fs.writeFileSync(path.join(dir, "README.md"), "# x");
  fs.writeFileSync(path.join(dir, "NOTICE"), "uses REA and Craft Anything");
  problems = complianceCheck(dir);
  assert.deepEqual(problems, []);
});

test("豁免标记只放过指定规则，其它规则仍生效", () => {
  const text = `// traceblade:allow aws-key\nkey=${FAKE_AWS} mail=${FAKE_MAIL}`;
  const rules = scanText(text).map((f) => f.rule);
  assert.ok(!rules.includes("aws-key"));
  assert.ok(rules.includes("email"));
});

test("豁免标记写在上一行也生效", () => {
  const text = `/* traceblade:allow private-key */\n${FAKE_PK}`;
  assert.equal(scanText(text).length, 0);
});
