// 一条命令把「捕获 → 简报 → 净室重建 → 逐宽度核对」串起来。
// 捕获段用 Craft Anything 的 browser 工具集；重建段复用 rebuild.mjs。
import fs from "node:fs";
import path from "node:path";
import { openCraftMcp } from "./engines.mjs";
import { addCheck, addEvidence, addFinding, saveCase } from "./ledger.mjs";
import { captureSummary, designBrief, parseCapture } from "./capture.mjs";
import { runRebuild } from "./rebuild.mjs";
import { info, ok, warn } from "./util.mjs";

export const DEFAULT_REQUEST =
  "按原站的信息架构、版式节奏与视觉层级重建为静态单页；文案用你自己的表述，不要照搬原文，也不要引用原站的图片、字体或脚本资源。";

export const DEFAULT_WIDTHS = [1440, 768, 390];

/** 宽度参数归一化：合法、去重、从宽到窄 */
export function normalizeWidths(input) {
  const arr = Array.isArray(input) ? input : String(input ?? "").split(/[,\s]+/);
  const out = [];
  for (const x of arr) {
    const n = Number(x);
    if (!Number.isFinite(n)) continue;
    if (n < 320 || n > 3840) continue;
    if (!out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => b - a).slice(0, 4);
}

/** Craft 的错误常是 JSON 串，抽成人能读的一行 */
export function toolError(err) {
  const raw = typeof err === "string" ? err : JSON.stringify(err);
  try {
    const j = JSON.parse(raw);
    const e = j.error || j;
    if (e && (e.message || e.code)) {
      return [e.message || e.code, e.remediation].filter(Boolean).join("；建议：");
    }
  } catch {
    /* 不是 JSON 就原样返回 */
  }
  return raw.slice(0, 400);
}

/** 上游限制句多以英文句点结尾，拼进中文句子前先去重标点 */
function tidySentence(s) {
  return String(s || "")
    .trim()
    .replace(/[；;，,。.\s]+$/u, "");
}

function shotsOf(toolJson) {
  const list = toolJson?.result?.screenshots;
  if (!Array.isArray(list)) return [];
  return list.map((s) => ({
    cssWidth: s.css_width ?? null,
    file: s.file ?? null,
    sha256: s.sha256 ?? null,
    width: s.width ?? null,
    height: s.height ?? null,
    cut: Boolean(s.cut),
  }));
}

/**
 * 完整链路。任一段失败都会把失败原因写成证据与限制，然后抛出带原因的错。
 * @returns {{capture: object|null, brief: object|null, rebuild: object|null, passed: boolean, captureDir: string, buildDir: string}}
 */
export async function runClone({
  craftPath,
  url,
  request = DEFAULT_REQUEST,
  widths = DEFAULT_WIDTHS,
  dir,
  meta,
  captureDir,
  buildDir,
  minSimilarity = 0.9,
  rounds = 1,
  backend = null,
  noisePass = false,
  allowRun = true,
  doRebuild = true,
  openTimeoutMs = 240_000,
  captureTimeoutMs = 900_000,
}) {
  const w = normalizeWidths(widths);
  if (!w.length) throw new Error("宽度列表无效（每档需在 320–3840 之间）");

  let capDir = captureDir ? path.resolve(captureDir) : path.join(dir, "capture");
  if (fs.existsSync(capDir)) capDir = path.join(dir, `capture-${Date.now()}`);
  const projectDir = buildDir ? path.resolve(buildDir) : path.join(dir, "build");

  const client = await openCraftMcp(craftPath, { enableToolsets: ["browser"], allowRun });
  let cap = null;
  let brief = null;
  let opened = null;
  let captureTool = null;
  let captureOk = false;
  let shotsOut = [];

  try {
    info(`Craft → web_site_open ${url}（${w[0]} px 窗口）`);
    opened = await client.call(
      "web_site_open",
      { url, width: w[0], height: 900, settle_ms: 2000 },
      openTimeoutMs,
    );
    const facts = opened.json?.result?.facts || {};
    addEvidence(dir, meta, {
      engine: "craft",
      tool: "web_site_open",
      ms: opened.ms,
      ok: opened.ok,
      evidenceId: opened.json?.id || null,
      summary: opened.ok
        ? `${facts.title ? `「${facts.title}」` : ""}${facts.ready ? ` 加载 ${facts.ready}` : ""} · ${facts.elements ?? "?"} 个元素 · ${facts.links ?? 0} 链接`
        : `打开失败：${toolError(opened.error)}`,
      raw: opened.json || { error: opened.error },
      limitation: opened.ok ? null : `web_site_open 失败：${toolError(opened.error).slice(0, 300)}`,
    });
    if (!opened.ok) throw new Error(`打开网页失败：${toolError(opened.error)}`);

    info(`Craft → web_site_capture（${w.join(" / ")} px）`);
    const captured = await client.call(
      "web_site_capture",
      {
        output_directory: capDir,
        widths: w,
        include_html: true,
        noise_pass: noisePass,
        max_height: 20000, // 默认 12000 会把长落地页截断；20000 是上游允许的上限
      },
      captureTimeoutMs,
    );
    captureTool = captured.json;

    const shots = shotsOf(captured.json);
    shotsOut = shots;
    const limitations = (captured.json?.limitations || [])
      .map((l) => tidySentence(l.message))
      .filter(Boolean);
    const cutWidths = shots.filter((x) => x.cut).map((x) => x.cssWidth);
    if (cutWidths.length) limitations.push(`${cutWidths.join(" / ")} px 截图因页面过长仍有截断`);
    const capJsonPath = path.join(capDir, "capture.json");
    if (fs.existsSync(capJsonPath)) {
      try {
        cap = parseCapture(JSON.parse(fs.readFileSync(capJsonPath, "utf8")));
      } catch (e) {
        cap = null;
        limitations.push(`capture.json 解析失败：${e.message}`);
      }
    } else {
      limitations.push("没有生成 capture.json，设计令牌缺失");
    }

    addEvidence(dir, meta, {
      engine: "craft",
      tool: "web_site_capture",
      ms: captured.ms,
      ok: captured.ok && Boolean(cap),
      evidenceId: captured.json?.id || null,
      summary: cap ? captureSummary(cap) : `捕获失败：${toolError(captured.error)}`,
      raw: {
        tool: captured.json,
        outputDirectory: capDir,
        htmlBytes: captured.json?.result?.html_bytes ?? null,
        screenshots: shots,
        files: captured.json?.result?.files || [],
      },
      limitation: captured.ok ? null : `web_site_capture 失败：${toolError(captured.error).slice(0, 300)}`,
    });

    if (!captured.ok) {
      warn("捕获没有成功，后面的重建会缺少设计依据");
    }

    if (cap) {
      brief = designBrief(cap, { limitations });
      try {
        fs.writeFileSync(
          path.join(capDir, "brief.md"),
          ["# 设计简报（溯刃生成）", "", `目标：${url}`, "", ...brief.lines.map((l) => (l.startsWith("  ") ? l : `- ${l}`)), ""].join("\n"),
          "utf8",
        );
      } catch {
        /* 简报写不进磁盘不影响主流程 */
      }

      meta.brief = {
        url,
        title: cap.title,
        at: new Date().toISOString(),
        captureDir: capDir,
        captureRel: path.relative(dir, capDir) || ".",
        htmlBytes: captured.json?.result?.html_bytes ?? null,
        screenshots: shots,
        theme: brief.theme,
        lines: brief.lines,
        counts: {
          outline: cap.outlineCount,
          headings: cap.headings,
          links: cap.links,
          forms: cap.forms,
          requests: cap.assets.requests,
          scripts: cap.assets.scripts,
        },
        health: cap.health,
        limitations,
      };
      saveCase(dir, meta);

      captureOk = shots.length === w.length;
      addCheck(dir, meta, {
        kind: "capture",
        passed: captureOk,
        similarity: null,
        note:
          `按 ${w.join(" / ")} px 捕获，${shots.length}/${w.length} 张截图` +
          (shots.some((x) => x.cut) ? `（${shots.filter((x) => x.cut).length} 张超长截断）` : "") +
          (cap.unreadableStylesheets ? `；${cap.unreadableStylesheets} 个样式表跨域读不到` : ""),
        screenshots: shots,
        captureOnly: true,
      });

      const th = brief.theme;
      addFinding(dir, meta, {
        statement: `真实捕获确认视觉基调：${[th.background && `背景 ${th.background}`, th.text && `正文 ${th.text}`, th.accent && `强调 ${th.accent}`, th.font && `字体 ${th.font}`]
          .filter(Boolean)
          .join("、") || "未能读到设计令牌"}。`,
        confidence: "observed",
        evidence: ["craft:web_site_capture"],
      });
      if (limitations.length) {
        addFinding(dir, meta, {
          statement: `这次捕获的边界：${limitations.join("；")}。这些部分没有证据，不做推断。`,
          confidence: "observed",
          evidence: ["craft:web_site_capture"],
        });
      }
    }
  } finally {
    // 不关站点的话 Craft 起的无头 Chrome 会一直挂着（每次泄漏一个浏览器进程树）
    if (captureTool || opened) {
      try {
        await client.call("web_site_close", {}, 60_000);
      } catch (e) {
        warn(`关闭站点失败（不影响已落盘的证据）：${String(e.message || e).slice(0, 160)}`);
      }
    }
    await client.close();
  }

  let rebuild = null;
  if (doRebuild) {
    rebuild = await runRebuild({
      craftPath,
      url,
      request,
      projectDir,
      rounds,
      backend,
      minSimilarity,
      dir,
      meta,
    });
  }

  const passed = Boolean(cap) && captureOk && (doRebuild ? Boolean(rebuild?.passed) : true);
  if (passed) ok(doRebuild ? "捕获 + 重建 + 核对全部完成" : "捕获完成（未重建）");
  return {
    capture: cap,
    brief,
    rebuild,
    passed,
    captureDir: capDir,
    buildDir: projectDir,
    captureTool,
    screenshots: shotsOut,
  };
}

export function printCloneSummary(result) {
  const L = [];
  const cap = result.capture;
  if (cap) {
    L.push(`捕获目录：${result.captureDir}`);
    L.push(`标题：${cap.title || "未取到"} · ${cap.page.w}×${cap.page.h} px · 大纲 ${cap.outlineCount} 项`);
    const th = result.brief?.theme || {};
    L.push(`视觉基调：背景 ${th.background || "-"} · 正文 ${th.text || "-"} · 强调 ${th.accent || "-"}`);
    L.push(`字体：${th.font || "-"}（正文字号 ${th.bodySize || "-"}）`);
    L.push(`断点：${cap.breakpoints.length ? cap.breakpoints.map((b) => b.px).join(" / ") + " px" : "未读到"}`);
    const shots = result.screenshots || [];
    if (shots.length) {
      L.push(
        `截图：${shots
          .map((s) => `${s.cssWidth}px${s.cut ? "（顶部截断）" : ""}${s.width && s.height ? ` ${s.width}×${s.height}` : ""}`)
          .join(" / ")}`,
      );
    }
  } else {
    L.push("捕获：没有拿到设计数据");
  }
  if (result.rebuild) {
    L.push(`重建项目：${result.buildDir}`);
    if (result.rebuild.similarity !== null) L.push(`总相似度：${(result.rebuild.similarity * 100).toFixed(2)}%`);
  }
  return L.join("\n");
}
