import assert from "node:assert/strict";
import test from "node:test";
import { argsFromSchema } from "../src/learn.mjs";

const plan = { value: "/tmp/target.bin", kind: "native" };

const fake = (props) => ({ toolSchema: async () => ({ properties: props }) });

test("只传工具声明过的键（path）", async () => {
  const args = await argsFromSchema(fake({ path: {} }), "open_binary", plan);
  assert.deepEqual(args, { path: "/tmp/target.bin" });
});

test("input_path 形式的工具不会被塞 path", async () => {
  const args = await argsFromSchema(fake({ input_path: {} }), "analyze_javascript_application", plan);
  assert.deepEqual(args, { input_path: "/tmp/target.bin" });
  assert.equal("path" in args, false);
});

test("同时声明 detail 时默认要 summary，省 token", async () => {
  const args = await argsFromSchema(fake({ detail: {} }), "inspect_macho", plan);
  assert.deepEqual(args, { detail: "summary" });
});

test("不声明任何路径参数就传空对象，不硬塞", async () => {
  const args = await argsFromSchema(fake({}), "binary_overview", plan);
  assert.deepEqual(args, {});
});

test("拿不到 schema 时安全返回空", async () => {
  const args = await argsFromSchema({ toolSchema: async () => null }, "x", plan);
  assert.deepEqual(args, {});
});
