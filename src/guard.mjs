// 发布前守门：查密钥、查个人信息、查许可证与合规文件
import fs from "node:fs";
import path from "node:path";

export const RULES = [
  { id: "aws-key", re: /\bAKIA[0-9A-Z]{16}\b/, why: "AWS 访问密钥" },
  { id: "openai-key", re: /\bsk-[A-Za-z0-9_-]{20,}\b/, why: "sk- 开头的 API key" },
  { id: "openrouter-key", re: /\bsk-or-v1-[A-Za-z0-9]{32,}\b/, why: "OpenRouter key" },
  { id: "github-pat", re: /\b(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/, why: "GitHub 令牌" },
  { id: "slack", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, why: "Slack 令牌" },
  { id: "private-key", re: /-----BEGIN (RSA|OPENSSH|EC|DSA|PGP) PRIVATE KEY-----/, why: "私钥文件" },
  { id: "telegram-bot", re: /\b\d{8,10}:[A-Za-z0-9_-]{33,}\b/, why: "Telegram bot token" },
  { id: "bearer", re: /\bBearer\s+[A-Za-z0-9._-]{24,}/, why: "硬编码 Bearer 令牌" },
  { id: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/, why: "邮箱地址（可能泄露个人信息）" },
  { id: "home-path", re: /\/Users\/(?!<|you|your|me\b|shared\b)[A-Za-z0-9._-]+/, why: "含真实用户名的本机路径" },
];

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".traceblade"]);
const TEXT_EXT = new Set([
  ".md", ".txt", ".json", ".yml", ".yaml", ".toml", ".js", ".mjs", ".cjs", ".ts", ".tsx",
  ".sh", ".py", ".rs", ".html", ".css", ".env", ".cfg", ".ini", "",
]);
const ALLOW_EMAIL = new Set(["noreply@github.com", "users.noreply.github.com", "example.com", "example.org", "example.net"]);

/** 行内或上一行的 `traceblade:allow` 可豁免该行（可只豁免指定规则） */
function allowed(line, prev, ruleId) {
  for (const text of [line, prev]) {
    if (!text) continue;
    const m = text.match(/traceblade:allow([^\n]*)/);
    if (!m) continue;
    const named = m[1].split(/[\s,]+/).filter(Boolean);
    if (!named.length || named.includes(ruleId)) return true;
  }
  return false;
}

export function scanText(text, file = "<text>") {
  const findings = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      const m = line.match(rule.re);
      if (!m) continue;
      if (rule.id === "email" && [...ALLOW_EMAIL].some((a) => m[0].endsWith(a))) continue;
      if (rule.id === "home-path" && /\/(you|your|shared|me|example)\b/.test(m[0])) continue;
      if (allowed(line, lines[i - 1], rule.id)) continue;
      findings.push({
        file,
        line: i + 1,
        rule: rule.id,
        why: rule.why,
        snippet: mask(m[0]),
      });
    }
  });
  return findings;
}

function mask(s) {
  const str = String(s);
  if (str.length <= 10) return str.slice(0, 2) + "***";
  return str.slice(0, 6) + "…" + str.slice(-4);
}

export function scanDir(root) {
  const findings = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") && e.name !== ".github" && !e.name.startsWith(".env")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        walk(p);
        continue;
      }
      const ext = path.extname(e.name).toLowerCase();
      const isEnv = e.name.startsWith(".env");
      if (!TEXT_EXT.has(ext) && !isEnv) continue;
      let stat;
      try {
        stat = fs.statSync(p);
      } catch {
        continue;
      }
      if (stat.size > 512 * 1024) continue;
      let text = "";
      try {
        text = fs.readFileSync(p, "utf8");
      } catch {
        continue;
      }
      findings.push(...scanText(text, path.relative(root, p)));
    }
  };
  walk(root);
  return findings;
}

/** 合规文件检查：许可证、第三方归属、个人路径 */
export function complianceCheck(root) {
  const problems = [];
  const has = (f) => fs.existsSync(path.join(root, f));
  if (!has("LICENSE") && !has("LICENSE.md")) problems.push("缺少 LICENSE");
  if (!has("NOTICE") && !has("NOTICE.md")) problems.push("缺少 NOTICE（第三方归属）");
  if (!has("README.md")) problems.push("缺少 README.md");
  const notice = has("NOTICE") ? fs.readFileSync(path.join(root, "NOTICE"), "utf8") : "";
  for (const upstream of ["REA", "Craft Anything"]) {
    if (notice && !notice.includes(upstream)) problems.push(`NOTICE 未提到上游 ${upstream}`);
  }
  return problems;
}
