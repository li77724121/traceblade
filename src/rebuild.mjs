// 重建阶段：调用 Craft Anything 的净室重建，并把相似度结论收进账本
import fs from "node:fs";
import path from "node:path";
import { addCheck, addEvidence, addFinding } from "./ledger.mjs";
import { run, dim, ok, warn, info } from "./util.mjs";

export function parseRebuildOutput(text) {
  const out = { checks: [], percent: null, claims: null, preview: null, done: false };
  const pct = text.match(/about (\d+)% like the original/g);
  if (pct) out.percent = Number(pct[pct.length - 1].replace(/\D+/g, ""));
  const claims = text.match(/(\d+) of (\d+) claims hold/g);
  if (claims) out.claims = claims[claims.length - 1];
  const preview = text.match(/Preview: (http:\/\/[^\s]+)/g);
  if (preview) out.preview = preview[preview.length - 1].replace("Preview: ", "");
  out.done = /\[Ready\]|Done\./.test(text);
  const widthRe = /(\d{3,4}) px: (\d+)% alike \(layout (\d+)%, detail (\d+)%; page height (\d+) vs (\d+) px\)/g;
  let m;
  while ((m = widthRe.exec(text))) {
    out.checks.push({
      width: Number(m[1]),
      alike: Number(m[2]) / 100,
      layout: Number(m[3]) / 100,
      detail: Number(m[4]) / 100,
      heightOurs: Number(m[5]),
      heightTheirs: Number(m[6]),
    });
  }
  const text3 = text.match(/text (\d+)% alike/);
  if (text3) out.textAlike = Number(text3[1]) / 100;
  return out;
}

/**
 * 跑一次真实重建并把结果写进账本。
 * @returns {{percent:number|null, similarity:number|null, passed:boolean, projectDir:string}}
 */
export async function runRebuild({ craftPath, url, request, projectDir, rounds = 1, backend = null, minSimilarity = 0.9, dir, meta, timeoutMs = 30 * 60 * 1000 }) {
  const args = ["rebuild", url, request, "--rounds", String(rounds), "--unattended", "--project-folder", projectDir];
  if (backend) args.splice(args.indexOf("--rounds"), 0, "--backend", backend);

  info(`Craft → rebuild ${url}（rounds ${rounds}${backend ? `，backend ${backend}` : ""}）`);
  const t0 = Date.now();
  const res = await run(craftPath, args, { timeoutMs, cap: 8 * 1024 * 1024 });
  const ms = Date.now() - t0;
  const text = (res.stdout || "") + (res.stderr || "");
  const parsed = parseRebuildOutput(text);

  const craftJson = fs.existsSync(path.join(projectDir, "craft.json"))
    ? JSON.parse(fs.readFileSync(path.join(projectDir, "craft.json"), "utf8"))
    : null;
  const check = craftJson?.checks?.[0] || null;
  const similarity = check?.similarity ? check.similarity / 100 : parsed.checks.length ? Math.max(...parsed.checks.map((c) => c.alike)) : null;
  const passed = Boolean(check?.passed ?? (similarity !== null && similarity >= minSimilarity));

  addEvidence(dir, meta, {
    engine: "craft",
    tool: "rebuild",
    ms,
    ok: res.code === 0,
    evidenceId: null,
    summary: craftJson?.note || `退出码 ${res.code}，输出 ${text.length} 字符`,
    raw: {
      exitCode: res.code,
      parsed,
      craft: craftJson
        ? {
            name: craftJson.name,
            status: craftJson.status,
            builder: craftJson.builder,
            note: craftJson.note,
            checks: craftJson.checks,
          }
        : null,
      tail: text.slice(-4000),
    },
    limitation: res.code === 0 ? null : `rebuild 退出码 ${res.code}`,
  });

  if (parsed.checks.length) {
    addCheck(dir, meta, {
      kind: "web-visual",
      similarity: check?.similarity ?? (similarity !== null ? similarity * 100 : null),
      passed,
      minSimilarity,
      widths: parsed.checks,
      textAlike: parsed.textAlike ?? null,
      claims: parsed.claims,
      note: craftJson?.note || null,
      preview: parsed.preview,
    });
  } else {
    addCheck(dir, meta, {
      kind: "rebuild",
      similarity: null,
      passed: false,
      note: "没有解析到逐宽度比对结果",
      exitCode: res.code,
    });
  }

  if (similarity !== null) {
    addFinding(dir, meta, {
      statement: `净室重建与原站在 ${parsed.checks.length || 1} 个宽度上的相似度为 ${(similarity * 100).toFixed(2)}%（门槛 ${(minSimilarity * 100).toFixed(0)}%）。`,
      confidence: "observed",
      evidence: ["craft:rebuild"],
    });
  }

  if (res.code === 0) ok(`重建完成：${(similarity !== null ? (similarity * 100).toFixed(2) + "%" : "未知")}（${Math.round(ms / 1000)} s）`);
  else warn(`重建未干净退出（code ${res.code}），详情见账本`);

  return { percent: parsed.percent, similarity, passed, projectDir, exitCode: res.code, parsed, craftJson, ms, log: text };
}

export function printRebuildSummary(result) {
  const lines = [];
  lines.push(`项目：${result.projectDir}`);
  lines.push(`退出码：${result.exitCode}`);
  if (result.similarity !== null) lines.push(`总相似度：${(result.similarity * 100).toFixed(2)}%`);
  for (const c of result.parsed.checks) {
    lines.push(
      `  ${c.width} px：${(c.alike * 100).toFixed(0)}%（layout ${(c.layout * 100).toFixed(0)}%，detail ${(c.detail * 100).toFixed(0)}%，高 ${c.heightOurs} vs ${c.heightTheirs}）`,
    );
  }
  if (result.parsed.textAlike !== undefined) lines.push(`  文案：${(result.parsed.textAlike * 100).toFixed(0)}%`);
  if (result.parsed.claims) lines.push(`声明：${result.parsed.claims}`);
  if (result.parsed.preview) lines.push(`预览：${result.parsed.preview}`);
  return lines.join("\n");
}

export { dim };
