// 通用 MCP stdio 客户端（无第三方依赖）
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";

const DEFAULT_TIMEOUT = 120_000;

export class McpClient {
  constructor({ name, command, args = [], env = {}, cwd, timeoutMs = DEFAULT_TIMEOUT }) {
    this.name = name;
    this.command = command;
    this.args = args;
    this.env = env;
    this.cwd = cwd;
    this.timeoutMs = timeoutMs;
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
    this.stderrTail = "";
    this.protocolVersion = null;
    this.serverInfo = null;
    this._tools = null;
    this.events = new EventEmitter();
    this.closed = false;
  }

  async start() {
    this.child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: { ...process.env, ...this.env },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let buf = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        this._dispatch(msg);
      }
    });

    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (d) => {
      this.stderrTail = (this.stderrTail + d).slice(-4000);
    });

    this.child.on("exit", (code) => {
      this.closed = true;
      for (const [, waiter] of this.pending) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error(`${this.name} 的 MCP 进程已退出（code ${code}）`));
      }
      this.pending.clear();
    });

    const init = await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "traceblade", version: "0.1.0" },
    });
    this.protocolVersion = init?.protocolVersion || null;
    this.serverInfo = init?.serverInfo || null;
    this.notify("notifications/initialized", {});
    return init;
  }

  _dispatch(msg) {
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const waiter = this.pending.get(msg.id);
      clearTimeout(waiter.timer);
      this.pending.delete(msg.id);
      if (msg.error) waiter.reject(Object.assign(new Error(msg.error.message || "MCP 错误"), { rpc: msg.error }));
      else waiter.resolve(msg.result);
      return;
    }
    if (msg.id !== undefined && msg.method) {
      // 服务器反向请求：一律拒绝，避免卡死
      this._write({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "unsupported" } });
      return;
    }
    if (msg.method) this.events.emit("notification", msg);
  }

  _write(obj) {
    if (!this.child || this.closed || !this.child.stdin.writable) return false;
    this.child.stdin.write(JSON.stringify(obj) + "\n");
    return true;
  }

  request(method, params = {}, timeoutMs = this.timeoutMs) {
    if (this.closed) return Promise.reject(new Error(`${this.name} 的 MCP 连接已关闭`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${this.name}: ${method} 超时（${timeoutMs} ms）`));
      }, timeoutMs);
      if (timer.unref) timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      if (!this._write({ jsonrpc: "2.0", id, method, params })) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(`${this.name}: 无法写入 MCP 连接`));
      }
    });
  }

  notify(method, params = {}) {
    this._write({ jsonrpc: "2.0", method, params });
  }

  async tools(refresh = false) {
    if (this._tools && !refresh) return this._tools;
    const res = await this.request("tools/list", {});
    this._tools = res?.tools || [];
    return this._tools;
  }

  async hasTool(name) {
    return (await this.tools()).some((t) => t.name === name);
  }

  async toolSchema(name) {
    const t = (await this.tools()).find((x) => x.name === name);
    return t ? t.inputSchema || null : null;
  }

  /** 调工具，返回 {ok, text, json, error, ms} */
  async call(name, args = {}, timeoutMs = this.timeoutMs) {
    const started = Date.now();
    try {
      const res = await this.request("tools/call", { name, arguments: args }, timeoutMs);
      const parts = res?.content || [];
      const text = parts
        .filter((p) => p.type === "text")
        .map((p) => p.text)
        .join("\n");
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      const isError = Boolean(res?.isError);
      return {
        ok: !isError,
        text,
        json,
        error: isError ? text.slice(0, 600) : null,
        ms: Date.now() - started,
      };
    } catch (e) {
      return { ok: false, text: "", json: null, error: e.message, ms: Date.now() - started };
    }
  }

  async enableToolset(id, timeoutMs = 60_000) {
    const res = await this.call("enable_toolset", { toolset: id }, timeoutMs);
    this._tools = null; // 工具表会变，必须重取
    return res;
  }

  async close() {
    if (this.child && !this.closed) {
      try {
        this.child.stdin.end();
      } catch {
        /* 忽略 */
      }
      const t = setTimeout(() => {
        try {
          this.child.kill("SIGKILL");
        } catch {
          /* 忽略 */
        }
      }, 2500);
      if (t.unref) t.unref();
    }
  }
}

/** 从证据对象里取出 id 与一句可读摘要（兼容 REA 的 evidence_id / normalized_result 结构） */
export function evidenceDigest(json) {
  if (!json || typeof json !== "object") return { id: null, summary: null };
  const id = json.id || json.evidence_id || json.evidenceId || null;
  const nr = json.normalized_result || json.result || {};
  let summary = json.summary || nr.summary || (typeof json.note === "string" ? json.note : null) || null;

  if (!summary) {
    const bits = [];
    const ident = json.subject?.identity || {};
    // nr 里也可能带 architecture/format/kind（open_binary 这类就只在 result 里）
    const arch = ident.architecture || ident.format || nr.architecture || nr.format;
    if (arch) bits.push(String(arch));
    if (nr.kind) bits.push(String(nr.kind));
    if (nr.segment_count != null) bits.push(`${nr.segment_count} 段`);
    if (nr.procedure_count != null) bits.push(`${nr.procedure_count} 个过程`);
    if (nr.string_count != null) bits.push(`${nr.string_count} 条字符串`);
    if (!bits.length && nr.document) bits.push(String(nr.document));
    if (!bits.length) {
      const keys = Object.keys(nr).slice(0, 4);
      if (keys.length) bits.push(keys.join("、"));
    }
    summary = bits.length ? bits.join(" · ") : null;
  }
  return { id, summary: summary ? String(summary).slice(0, 400) : null };
}
