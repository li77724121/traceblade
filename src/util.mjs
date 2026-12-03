// TraceBlade · 溯刃 — 小工具集
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const VERSION = "0.1.0";
export const APP = "traceblade";

export const color = (code) => (s) => (process.stdout.isTTY ? `\u001b[${code}m${s}\u001b[0m` : String(s));
export const bold = color("1");
export const dim = color("2");
export const red = color("31");
export const green = color("32");
export const yellow = color("33");
export const cyan = color("36");

export const nowIso = () => new Date().toISOString();

export function slugify(s, fallback = "case") {
  const base = String(s || "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || fallback;
}

export function mkdirp(p) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

export function writeJson(p, obj) {
  mkdirp(path.dirname(p));
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + "\n", "utf8");
  return p;
}

export function readJson(p, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}

export function sha256File(p) {
  try {
    return createHash("sha256").update(fs.readFileSync(p)).digest("hex");
  } catch {
    return null;
  }
}

/** 数据根目录：$TRACEBLADE_HOME 或 ~/.traceblade */
export function dataRoot() {
  return process.env.TRACEBLADE_HOME || path.join(os.homedir(), ".traceblade");
}

export function casesRoot() {
  return path.join(dataRoot(), "cases");
}

/** 跑一个外部命令，返回 {code, stdout, stderr, ms} */
export function run(cmd, args = [], opts = {}) {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...(opts.env || {}) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    let killed = false;
    const cap = opts.cap || 4 * 1024 * 1024;
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          killed = true;
          child.kill("SIGKILL");
        }, opts.timeoutMs)
      : null;
    child.stdout.on("data", (d) => {
      if (out.length < cap) out += d.toString();
    });
    child.stderr.on("data", (d) => {
      if (err.length < cap) err += d.toString();
    });
    child.on("error", (e) => {
      if (timer) clearTimeout(timer);
      resolve({ code: -1, stdout: out, stderr: err + "\n" + e.message, ms: Date.now() - started, killed });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? -1, stdout: out, stderr: err, ms: Date.now() - started, killed });
    });
  });
}

export function which(bin, extraDirs = []) {
  const dirs = [
    ...extraDirs,
    ...(process.env.PATH || "").split(path.delimiter).filter(Boolean),
    path.join(os.homedir(), ".npm-global", "bin"),
    path.join(os.homedir(), ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
  ];
  for (const d of dirs) {
    const p = path.join(d, bin);
    try {
      const st = fs.statSync(p);
      if (st.isFile() || st.isSymbolicLink()) return p;
    } catch {
      /* 继续找 */
    }
  }
  return null;
}

export function fileExists(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function dirExists(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function pct(a) {
  return `${(a * 100).toFixed(1)}%`;
}

export function die(msg, code = 1) {
  process.stderr.write(`${red("✗")} ${msg}\n`);
  process.exit(code);
}

export function ok(msg) {
  process.stdout.write(`${green("✓")} ${msg}\n`);
}

export function warn(msg) {
  process.stdout.write(`${yellow("!")} ${msg}\n`);
}

export function info(msg) {
  process.stdout.write(`${dim("·")} ${msg}\n`);
}
