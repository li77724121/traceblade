// 案件账本：统一记录两个引擎的证据、结论与检查结果
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  casesRoot,
  mkdirp,
  nowIso,
  readJson,
  sha256File,
  slugify,
  writeJson,
} from "./util.mjs";

const SCHEMA = 1;

export function newCaseId(target) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
  const raw = String(target ?? "case");
  // 纯中文/纯符号的标签会 slug 成空串，此时用内容哈希兜底，避免同一秒内互相覆盖
  let base = slugify(raw, "");
  if (!base) base = createHash("sha1").update(raw).digest("hex").slice(0, 6);
  return `${stamp}-${base}`;
}

export function createCase({ target, plan, label }) {
  const id = newCaseId(label || target);
  const dir = path.join(casesRoot(), id);
  mkdirp(dir);
  mkdirp(path.join(dir, "evidence"));
  mkdirp(path.join(dir, "artifacts"));
  const meta = {
    schema: SCHEMA,
    id,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    label: label || null,
    target: {
      value: plan?.value || target,
      kind: plan?.kind || "unknown",
      format: plan?.format || "未识别",
      isUrl: Boolean(plan?.isUrl),
      sha256: plan?.exists && !plan?.isUrl ? sha256File(plan.value) : null,
    },
    engines: { craft: null, rea: null },
    evidence: [],
    checks: [],
    findings: [],
    unknowns: [],
    gate: { cleanRoom: true, costUsd: 0, publicRelease: false },
  };
  writeJson(path.join(dir, "case.json"), meta);
  return { id, dir, meta };
}

export function caseDir(id) {
  const dir = path.join(casesRoot(), id);
  if (!fs.existsSync(dir)) throw new Error(`找不到案件：${id}`);
  return dir;
}

export function loadCase(id) {
  const dir = caseDir(id);
  const meta = readJson(path.join(dir, "case.json"));
  if (!meta) throw new Error(`案件 ${id} 的 case.json 读不出来`);
  return { dir, meta };
}

export function saveCase(dir, meta) {
  meta.updatedAt = nowIso();
  writeJson(path.join(dir, "case.json"), meta);
  return meta;
}

export function listCases() {
  const root = casesRoot();
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .filter((n) => !n.startsWith("."))
    .map((n) => {
      const meta = readJson(path.join(root, n, "case.json"));
      return meta ? { id: n, target: meta.target, evidence: meta.evidence.length, checks: meta.checks.length } : null;
    })
    .filter(Boolean)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

/**
 * 记一条证据：原始返回落盘，账本只存摘要与哈希。
 * @returns 账本条目
 */
export function addEvidence(dir, meta, { engine, tool, ms, ok, evidenceId, summary, raw, limitation }) {
  const seq = String(meta.evidence.length + 1).padStart(2, "0");
  const safeTool = slugify(String(tool).replace(/[^a-z0-9_]+/gi, "-"), "tool");
  const rel = path.join("evidence", `${seq}-${engine}-${safeTool}.json`);
  const abs = path.join(dir, rel);
  const body = raw === undefined ? { note: "no payload" } : raw;
  writeJson(abs, body);

  const entry = {
    seq: Number(seq),
    engine,
    tool,
    at: nowIso(),
    ms: typeof ms === "number" ? ms : null,
    ok: Boolean(ok),
    evidenceId: evidenceId || null,
    summary: summary || null,
    limitation: limitation || null,
    file: rel.replace(/\\/g, "/"),
    sha256: sha256File(abs),
  };
  meta.evidence.push(entry);
  if (limitation) meta.unknowns.push({ at: nowIso(), text: limitation, from: `${engine}:${tool}` });
  saveCase(dir, meta);
  return entry;
}

export function addCheck(dir, meta, check) {
  meta.checks.push({ at: nowIso(), ...check });
  saveCase(dir, meta);
  return check;
}

export function setEngines(dir, meta, engines) {
  meta.engines = { ...meta.engines, ...engines };
  saveCase(dir, meta);
  return meta;
}

export function addFinding(dir, meta, finding) {
  meta.findings.push({ at: nowIso(), ...finding });
  saveCase(dir, meta);
  return finding;
}

export function latestCase() {
  const all = listCases();
  return all.length ? all[0].id : null;
}
