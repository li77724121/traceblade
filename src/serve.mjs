// 本地面板：零依赖 HTTP 服务，浏览案件与报告
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { casesRoot, readJson } from "./util.mjs";
import { renderHtml } from "./report.mjs";

const listAll = () => {
  const root = casesRoot();
  const meta = [];
  try {
    const names = fs.readdirSync(root);
    for (const n of names) {
      if (n.startsWith(".")) continue;
      const m = readJson(path.join(root, n, "case.json"));
      if (m) meta.push(m);
    }
  } catch {
    return [];
  }
  return meta.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
};

const INDEX = (items) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>溯刃 · 案件台</title>
<style>
:root{--bg:#0b0e14;--panel:#121722;--line:#1e2635;--ink:#e6edf6;--dim:#8b9ab1;--acc:#4fd1c5}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,"PingFang SC",system-ui,sans-serif}
.wrap{max-width:980px;margin:0 auto;padding:40px 22px}
h1{font-size:23px;margin:0 0 4px}h1 span{color:var(--acc)}
p.sub{color:var(--dim);margin:0 0 26px;font-size:13.5px}
a{color:var(--acc);text-decoration:none}
.row{display:flex;justify-content:space-between;gap:14px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:13px 16px;margin-bottom:9px}
.row:hover{border-color:#2b3b52}
.meta{color:var(--dim);font-size:12.5px}
.empty{background:var(--panel);border:1px dashed var(--line);border-radius:10px;padding:26px;color:var(--dim);text-align:center}
code{font-family:ui-monospace,Menlo,monospace;font-size:12px;color:var(--dim)}
</style></head><body><div class="wrap">
<h1>溯刃 <span>TraceBlade</span> · 案件台</h1>
<p class="sub">REA 深度分析 × Craft Anything 净室重建 · 统一证据账本（共 ${items.length} 个案件）</p>
${
  items.length
    ? items
        .map(
          (m) => `<a class="row" href="/case/${encodeURIComponent(m.id)}"><div>
      <div>${m.label || m.target?.value || m.id}</div>
      <div class="meta">${m.target?.kind || "?"} · ${m.evidence.length} 条证据 · ${m.checks.length} 项检查 · ${new Date(m.createdAt).toLocaleString("zh-CN")}</div>
    </div><div class="meta"><code>${m.id}</code></div></a>`,
        )
        .join("")
    : `<div class="empty">还没有案件。先跑一次 <code>traceblade learn &lt;目标&gt;</code>。</div>`
}
</div></body></html>`;

export function startServer({ port = 7311, host = "127.0.0.1", quiet = false } = {}) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
    const send = (code, type, body) => {
      res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
      res.end(body);
    };

    if (url.pathname === "/health") return send(200, "application/json", JSON.stringify({ ok: true }));
    if (url.pathname === "/api/cases") {
      return send(
        200,
        "application/json",
        JSON.stringify(
          listAll().map((m) => ({
            id: m.id,
            label: m.label,
            target: m.target,
            evidence: m.evidence.length,
            checks: m.checks.length,
            createdAt: m.createdAt,
          })),
        ),
      );
    }
    if (url.pathname.startsWith("/api/case/")) {
      const id = decodeURIComponent(url.pathname.slice("/api/case/".length));
      const m = readJson(path.join(casesRoot(), id, "case.json"));
      return m ? send(200, "application/json", JSON.stringify(m)) : send(404, "application/json", '{"error":"not found"}');
    }
    if (url.pathname.startsWith("/case/")) {
      const id = decodeURIComponent(url.pathname.slice("/case/".length));
      const m = readJson(path.join(casesRoot(), id, "case.json"));
      return m ? send(200, "text/html; charset=utf-8", renderHtml(m)) : send(404, "text/plain", "案件不存在");
    }
    if (url.pathname === "/") return send(200, "text/html; charset=utf-8", INDEX(listAll()));
    send(404, "text/plain", "未找到");
  });

  server.listen(port, host, () => {
    if (!quiet) process.stdout.write(`\n  溯刃案件台：http://${host}:${port}\n  （Ctrl+C 停止）\n\n`);
  });
  return server;
}
