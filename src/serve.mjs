// 本地面板：零依赖 HTTP 服务，浏览案件与报告
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { casesRoot, readJson } from "./util.mjs";
import { renderHtml } from "./report.mjs";

const MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 案件号必须是一个普通目录名：挡住 ../ 与隐藏目录的穿越读 */
const safeCaseId = (id) =>
  Boolean(id) &&
  id !== "." &&
  id !== ".." &&
  !id.startsWith(".") &&
  !/[/\\\u0000]/.test(id);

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
.row .id{flex:0 1 46%;min-width:0;text-align:right;align-self:center}
.row .id code{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11.5px}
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
          (m) => `<a class="row" href="/case/${encodeURIComponent(m.id)}/"><div>
      <div>${esc(m.label || m.target?.value || m.id)}</div>
      <div class="meta">${esc(m.target?.kind || "?")} · ${m.evidence.length} 条证据 · ${m.checks.length} 项检查 · ${esc(new Date(m.createdAt).toLocaleString("zh-CN"))}</div>
    </div><div class="meta id"><code>${esc(m.id)}</code></div></a>`,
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
      if (!safeCaseId(id)) return send(400, "application/json", '{"error":"bad case id"}');
      const m = readJson(path.join(casesRoot(), id, "case.json"));
      return m ? send(200, "application/json", JSON.stringify(m)) : send(404, "application/json", '{"error":"not found"}');
    }
    if (url.pathname.startsWith("/case/")) {
      const rest = url.pathname.slice("/case/".length);
      const slash = rest.indexOf("/");
      const id = decodeURIComponent(slash === -1 ? rest : rest.slice(0, slash));
      if (!safeCaseId(id)) return send(404, "text/plain", "案件不存在");
      const dir = path.join(casesRoot(), id);
      const m = readJson(path.join(dir, "case.json"));
      if (!m) return send(404, "text/plain", "案件不存在");

      // 没有尾斜杠时报告里的相对图片路径会算错，先重定向
      if (slash === -1 || rest === id) {
        res.writeHead(302, { location: `/case/${encodeURIComponent(id)}/` });
        return res.end();
      }

      // 案件目录里的静态件（截图、page.html、capture.json…）
      const rel = decodeURIComponent(rest.slice(id.length + 1));
      if (rel) {
        const file = path.resolve(dir, rel);
        if (!file.startsWith(path.resolve(dir) + path.sep)) return send(403, "text/plain", "越界了");
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, "text/plain", "文件不存在");
        return send(200, MIME[path.extname(file).toLowerCase()] || "application/octet-stream", fs.readFileSync(file));
      }

      return send(200, "text/html; charset=utf-8", renderHtml(m));
    }
    if (url.pathname === "/") return send(200, "text/html; charset=utf-8", INDEX(listAll()));
    send(404, "text/plain", "未找到");
  });

  server.listen(port, host, () => {
    if (!quiet) process.stdout.write(`\n  溯刃案件台：http://${host}:${port}\n  （Ctrl+C 停止）\n\n`);
  });
  return server;
}
