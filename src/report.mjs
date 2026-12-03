// 报告渲染：中文 Markdown + 自包含 HTML
import fs from "node:fs";
import path from "node:path";

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const NUMERALS = ["一", "二", "三", "四", "五", "六", "七"];

/** 只给真正出现的章节编号，避免跳号 */
function sectionCounter() {
  let n = 0;
  return () => NUMERALS[n++] || String(n);
}

export function renderMarkdown(meta) {
  const cn = sectionCounter();
  const L = [];
  const t = meta.target || {};
  L.push(`# 逆向案件报告 · ${meta.label || t.value}`);
  L.push("");
  L.push(`- 案件编号：\`${meta.id}\``);
  L.push(`- 创建时间：${meta.createdAt}`);
  L.push(`- 目标：${t.value}`);
  L.push(`- 类型：${t.kind}（${t.format}）`);
  if (t.sha256) L.push(`- 目标 SHA-256：\`${t.sha256}\``);
  L.push(`- 引擎：${[meta.engines?.rea && "REA", meta.engines?.craft && "Craft Anything"].filter(Boolean).join(" + ") || "未连接"}`);
  L.push("");
  L.push(`## ${cn()}、证据链`);
  L.push("");
  if (!meta.evidence.length) {
    L.push("_本案件还没有证据。_");
  } else {
    L.push("| # | 引擎 | 工具 | 耗时 | 证据 ID | 结论摘要 |");
    L.push("|---|---|---|---|---|---|");
    for (const e of meta.evidence) {
      L.push(
        `| ${e.seq} | ${e.engine} | \`${e.tool}\` | ${e.ms ?? "-"} ms | ${e.evidenceId ? `\`${String(e.evidenceId).slice(0, 20)}…\`` : "-"} | ${(e.summary || "").replace(/\|/g, "\\|").slice(0, 160)} |`,
      );
    }
  }
  L.push("");

  if (meta.brief) {
    L.push(`## ${cn()}、设计简报（真实捕获）`);
    L.push("");
    L.push(`- 捕获地址：${meta.brief.url}`);
    if (meta.brief.htmlBytes) L.push(`- 渲染后 HTML：${meta.brief.htmlBytes} 字节`);
    if (meta.brief.screenshots?.length) {
      L.push(
        `- 截图：${meta.brief.screenshots
          .map((s) => `${s.cssWidth} px → \`${s.file}\`${s.cut ? "（超长被截断）" : ""}`)
          .join("；")}`,
      );
    }
    const rel = meta.brief.captureRel || "capture";
    const shotsWithFile = (meta.brief.screenshots || []).filter((x) => x.file);
    if (shotsWithFile.length) {
      L.push("");
      for (const s of shotsWithFile) {
        L.push(`![捕获截图 ${s.cssWidth} px](${rel}/${s.file})`);
      }
    }
    L.push("");
    for (const line of meta.brief.lines || []) {
      if (line.startsWith("- ") || line.startsWith(" ")) L.push(`  ${line}`);
      else L.push(`- ${line}`);
    }
    L.push("");
  }

  if (meta.checks.length) {
    const hasRebuild = meta.checks.some((c) => c.kind !== "capture");
    L.push(`## ${cn()}、${hasRebuild ? "重建核对" : "捕获核对"}`);
    L.push("");
    for (const c of meta.checks) {
      const head =
        c.similarity !== null && c.similarity !== undefined
          ? `相似度 ${Number(c.similarity).toFixed(2)}%`
          : c.kind === "capture"
            ? "按宽度截图核对"
            : "未计算";
      L.push(`**${c.kind}** · ${head} · ${c.passed ? "通过" : "未通过"}`);
      if (c.note) L.push(`> ${c.note}`);
      if (Array.isArray(c.widths) && c.widths.length) {
        L.push("");
        L.push("| 宽度 | 相似 | 版式 | 细节 | 页面高度（我方 vs 原站） |");
        L.push("|---|---|---|---|---|");
        for (const w of c.widths) {
          L.push(
            `| ${w.width} px | ${(w.alike * 100).toFixed(0)}% | ${(w.layout * 100).toFixed(0)}% | ${(w.detail * 100).toFixed(0)}% | ${w.heightOurs} vs ${w.heightTheirs} |`,
          );
        }
      }
      if (c.textAlike !== null && c.textAlike !== undefined) L.push(`\n文案相似：${(c.textAlike * 100).toFixed(0)}%`);
      if (c.claims) L.push(`\n声明核对：${c.claims}`);
      L.push("");
    }
  }

  if (meta.findings.length) {
    L.push(`## ${cn()}、已确立结论`);
    L.push("");
    for (const f of meta.findings) L.push(`- **${f.confidence}**：${f.statement}`);
    L.push("");
  }

  if (meta.unknowns.length) {
    L.push(`## ${cn()}、限制与未解`);
    L.push("");
    for (const u of meta.unknowns) L.push(`- ${u.text}${u.from ? `（来自 ${u.from}）` : ""}`);
    L.push("");
  }

  L.push(`## ${cn()}、合规声明`);
  L.push("");
  L.push(`- 分析方式：${meta.gate?.cleanRoom ? "净室（只观察行为与产物，不搬运专有代码/资源/品牌）" : "未声明"}`);
  L.push(`- 花费：$${Number(meta.gate?.costUsd || 0).toFixed(2)}（本地已登录 agent 与本地引擎，零计费）`);
  L.push("- 本文结论只基于本次实际调用返回的证据；未执行的部分会明确标为限制。");
  L.push("");
  return L.join("\n");
}

export function renderHtml(meta) {
  const t = meta.target || {};
  const rows = meta.evidence
    .map(
      (e) => `<tr>
      <td class="num">${e.seq}</td>
      <td><span class="tag ${e.engine}">${esc(e.engine)}</span></td>
      <td><code>${esc(e.tool)}</code></td>
      <td class="num">${e.ms ?? "-"}</td>
      <td>${e.evidenceId ? `<code class="ev">${esc(String(e.evidenceId).slice(0, 22))}…</code>` : "-"}</td>
      <td>${esc((e.summary || "").slice(0, 240))}</td>
    </tr>`,
    )
    .join("\n");

  const checks = meta.checks
    .map((c) => {
      const widths = (c.widths || [])
        .map(
          (w) =>
            `<div class="bar"><span>${w.width}px</span><div class="track"><i style="width:${Math.round(w.alike * 100)}%"></i></div><b>${(w.alike * 100).toFixed(0)}%</b></div>`,
        )
        .join("");
      return `<div class="check">
        <h4>${esc(c.kind)} · ${c.similarity !== null ? Number(c.similarity).toFixed(2) + "%" : c.kind === "capture" ? "按宽度截图核对" : "未计算"} <span class="${c.passed ? "pass" : "fail"}">${c.passed ? "通过" : "未通过"}</span></h4>
        ${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}
        ${widths}
      </div>`;
    })
    .join("\n");

  const briefBlock = meta.brief
    ? `<h2>设计简报（真实捕获）</h2>
<div class="check">
<p class="note">${esc(meta.brief.url)}${meta.brief.htmlBytes ? ` · 渲染后 HTML ${esc(meta.brief.htmlBytes)} 字节` : ""}</p>
${(() => {
  const rel = meta.brief.captureRel || "capture";
  const shots = (meta.brief.screenshots || []).filter((x) => x.file);
  if (!shots.length) return "";
  return `<div class="shots">${shots
    .map((s) => `<figure><a href="${esc(rel)}/${esc(s.file)}" target="_blank" rel="noreferrer"><img src="${esc(rel)}/${esc(s.file)}" alt="捕获截图 ${s.cssWidth} px"></a><figcaption>${s.cssWidth} px</figcaption></figure>`)
    .join("")}</div>`;
})()}
<div class="brief">${(meta.brief.lines || [])
        .map((l) => (l.startsWith("- ") || l.startsWith(" ") ? `<div class="ind">${esc(l.trim())}</div>` : `<div>${esc(l)}</div>`))
        .join("")}</div>
</div>`
    : "";

  const findings = meta.findings.map((f) => `<li><b>${esc(f.confidence)}</b> · ${esc(f.statement)}</li>`).join("");
  const unknowns = meta.unknowns.map((u) => `<li>${esc(u.text)}</li>`).join("");

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>溯刃 · ${esc(meta.label || t.value)}</title>
<style>
:root{--bg:#0b0e14;--panel:#121722;--line:#1e2635;--ink:#e6edf6;--dim:#8b9ab1;--acc:#4fd1c5;--warn:#f6ad55;--bad:#f56565}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,"SF Pro Text","PingFang SC",system-ui,sans-serif}
.wrap{max-width:1080px;margin:0 auto;padding:36px 22px 80px}
h1{font-size:24px;margin:0 0 6px}h1 span{color:var(--acc)}
h2{font-size:16px;margin:34px 0 12px;color:var(--dim);letter-spacing:.08em}
h4{margin:0 0 6px;font-size:14px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-top:18px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.card b{display:block;color:var(--dim);font-weight:500;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;margin-bottom:4px}
table{width:100%;border-collapse:collapse;background:var(--panel);border:1px solid var(--line);border-radius:10px;overflow:hidden}
th,td{padding:9px 11px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top;font-size:13px}
th{color:var(--dim);font-weight:500;font-size:11.5px;letter-spacing:.05em;text-transform:uppercase}
td.num{text-align:right;color:var(--dim);font-variant-numeric:tabular-nums}
tr:last-child td{border-bottom:none}
.tag{font-size:11px;padding:1px 7px;border-radius:99px;border:1px solid var(--line)}
.tag.rea{color:#9f7aea;border-color:#3b2d63}.tag.craft{color:#4fd1c5;border-color:#1f4d4a}
.ev{color:var(--acc)}
.check{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:10px}
.pass{color:var(--acc);font-size:12px}.fail{color:var(--bad);font-size:12px}
.note{color:var(--dim);margin:0 0 10px;font-size:13px}
.bar{display:grid;grid-template-columns:64px 1fr 52px;align-items:center;gap:10px;margin:5px 0;font-size:12.5px;color:var(--dim)}
.track{height:6px;background:#1a2130;border-radius:99px;overflow:hidden}
.track i{display:block;height:100%;background:linear-gradient(90deg,#4fd1c5,#63b3ed)}
.bar b{text-align:right;color:var(--ink);font-weight:600}
.brief{font-size:13px;line-height:1.75}
.shots{display:flex;gap:12px;flex-wrap:wrap;margin:12px 0}
.shots figure{margin:0;flex:1 1 220px;max-width:100%}
.shots img{width:100%;height:300px;object-fit:cover;object-position:top;border:1px solid var(--line,#e2e2e2);border-radius:6px;display:block;background:#fff}
.shots figcaption{font-size:12px;color:var(--dim,#888);margin-top:4px;text-align:center}
.brief .ind{color:var(--dim);padding-left:14px}
ul{padding-left:18px}li{margin:6px 0}
footer{margin-top:44px;color:var(--dim);font-size:12px;border-top:1px solid var(--line);padding-top:16px}
</style></head><body><div class="wrap">
<h1>溯刃 <span>TraceBlade</span> · 逆向案件报告</h1>
<p style="color:var(--dim);margin:0">REA 深度分析 × Craft Anything 净室重建，统一证据账本</p>
<div class="meta">
  <div class="card"><b>目标</b>${esc(t.value)}</div>
  <div class="card"><b>类型</b>${esc(t.kind)} · ${esc(t.format)}</div>
  <div class="card"><b>案件</b><code>${esc(meta.id)}</code></div>
  <div class="card"><b>证据条数</b>${meta.evidence.length}</div>
</div>
<h2>证据链</h2>
${
  meta.evidence.length
    ? `<table><thead><tr><th>#</th><th>引擎</th><th>工具</th><th>耗时 ms</th><th>证据 ID</th><th>结论摘要</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<p style="color:var(--dim)">本案件还没有证据。</p>`
}
${briefBlock}
${meta.checks.length ? `<h2>${meta.checks.some((c) => c.kind !== "capture") ? "重建核对" : "捕获核对"}</h2>${checks}` : ""}
${meta.findings.length ? `<h2>已确立结论</h2><ul>${findings}</ul>` : ""}
${meta.unknowns.length ? `<h2>限制与未解</h2><ul>${unknowns}</ul>` : ""}
<h2>合规声明</h2>
<ul><li>分析方式：${meta.gate?.cleanRoom ? "净室（只观察行为与产物，不搬运专有代码/资源/品牌）" : "未声明"}</li>
<li>花费：$${Number(meta.gate?.costUsd || 0).toFixed(2)}</li>
<li>结论只基于本次实际调用返回的证据。</li></ul>
<footer>溯刃 TraceBlade · 生成于 ${new Date().toISOString()} · 引擎：REA + Craft Anything（各自遵循其许可证）</footer>
</div></body></html>`;
}

export function writeReports(dir, meta) {
  const md = renderMarkdown(meta);
  const html = renderHtml(meta);
  fs.writeFileSync(path.join(dir, "report.md"), md, "utf8");
  fs.writeFileSync(path.join(dir, "report.html"), html, "utf8");
  return { mdPath: path.join(dir, "report.md"), htmlPath: path.join(dir, "report.html"), md, html };
}
