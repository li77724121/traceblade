// 目标路由：判断目标是什么、交给谁、按什么顺序做
import fs from "node:fs";
import path from "node:path";

const FAT_MACHO = ["cafebabe", "cafebabf"];

const MAGIC = [
  { kind: "native", format: "Mach-O", hex: ["feedface", "feedfacf", "cefaedfe", "cffaedfe", "cafebabe"] },
  { kind: "native", format: "ELF", hex: ["7f454c46"] },
  { kind: "managed", format: "PE", hex: ["4d5a"] },
  { kind: "wasm", format: "WebAssembly", hex: ["0061736d"] },
  { kind: "archive", format: "ZIP 容器", hex: ["504b0304", "504b0506"] },
  { kind: "firmware", format: "固件容器", hex: ["27051956", "d00dfeed"] },
];

export function magicOf(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(8);
    const n = fs.readSync(fd, buf, 0, 8, 0);
    if (!n) return null;
    return buf.subarray(0, n).toString("hex").toLowerCase();
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

export function classifyMagic(hex) {
  if (!hex) return null;
  for (const m of MAGIC) {
    if (m.hex.some((h) => hex.startsWith(h))) return m;
  }
  return null;
}

/**
 * 把用户给的目标翻译成分析计划。
 * 返回 { kind, format, value, isUrl, exists, engines, steps[], note }
 */
export function classify(target, { cwd = process.cwd() } = {}) {
  const value = String(target || "").trim();
  if (!value) throw new Error("目标为空");

  if (/^https?:\/\//i.test(value)) {
    return {
      kind: "website",
      format: "网页",
      value,
      isUrl: true,
      exists: true,
      engines: ["craft", "rea"],
      steps: stepsFor("website"),
      note: "网页类目标的独有能力在 Craft Anything：净室重建 + 逐像素/逐宽度相似度核对；REA 用于读打包后的前端产物。",
    };
  }

  const abs = path.resolve(cwd, value);
  const exists = fs.existsSync(abs);

  if (exists && fs.statSync(abs).isDirectory()) {
    const pkg = path.join(abs, "package.json");
    let pkgJson = null;
    try {
      pkgJson = JSON.parse(fs.readFileSync(pkg, "utf8"));
    } catch {
      pkgJson = null;
    }
    const deps = Object.keys({ ...(pkgJson?.dependencies || {}), ...(pkgJson?.devDependencies || {}) });
    if (deps.some((d) => d === "electron" || d.startsWith("electron-"))) {
      return dirPlan("electron", "Electron 应用目录", abs);
    }
    if (fs.existsSync(path.join(abs, "resources", "app.asar")) || fs.existsSync(path.join(abs, "app.asar"))) {
      return dirPlan("javascript", "含 app.asar 的应用目录", abs);
    }
    return dirPlan("source-tree", "源码目录", abs);
  }

  const ext = path.extname(abs).toLowerCase();
  const hex = exists ? magicOf(abs) : null;
  const magic = hex ? classifyMagic(hex) : null;
  // 胖二进制（Universal Mach-O）需要先抽切片，Ghidra 不接受直接导入
  const fat = Boolean(hex && FAT_MACHO.some((h) => hex.startsWith(h)));

  const byExt = {
    ".apk": ["android", "Android 安装包（APK）"],
    ".aab": ["android", "Android App Bundle"],
    ".ipa": ["apple", "iOS 应用包（IPA）"],
    ".dmg": ["apple", "macOS 磁盘映像"],
    ".app": ["apple", "macOS 应用包"],
    ".jar": ["java", "Java 归档"],
    ".wasm": ["wasm", "WebAssembly 模块"],
    ".asar": ["javascript", "Electron app.asar"],
    ".user.js": ["javascript", "JavaScript 脚本"],
    ".exe": ["managed", "Windows 可执行文件"],
    ".dll": ["managed", "Windows 动态库"],
    ".bin": ["firmware", "固件映像"],
    ".img": ["firmware", "固件映像"],
    ".zip": ["archive", "压缩包"],
  };

  let kind = byExt[ext]?.[0] ?? null;
  let format = byExt[ext]?.[1] ?? null;

  // 魔术字节只在「扩展名没结论」或「明显矛盾」时改写结论
  if (magic) {
    const weak = !kind || kind === "archive" || (kind === "firmware" && magic.kind === "native");
    if (weak) {
      kind = magic.kind;
      format = magic.format;
    }
  }
  if (!kind) {
    kind = "unknown";
    format = "未识别";
  }

  return {
    kind,
    format,
    value: abs,
    isUrl: false,
    exists,
    fat,
    engines: kind === "unknown" ? [] : ["rea", "craft"],
    steps: stepsFor(kind),
    note: noteFor(kind),
  };
}

function dirPlan(kind, format, abs) {
  return {
    kind,
    format,
    value: abs,
    isUrl: false,
    exists: true,
    engines: kind === "source-tree" ? [] : ["rea"],
    steps: stepsFor(kind),
    note: noteFor(kind),
  };
}

function stepsFor(kind) {
  switch (kind) {
    case "website":
      return [
        { engine: "craft", tool: "browser", why: "在真浏览器里采集原站（截图 + DOM），作为比对基准" },
        { engine: "craft", tool: "rebuild", why: "净室重建：只看行为与像素，不搬运源码" },
        { engine: "craft", tool: "rebuild_check", why: "逐宽度像素相似度 + 声明核对" },
        { engine: "rea", tool: "analyze_web_bundle", why: "需要时读打包后的前端产物，回答「为什么这样渲染」" },
      ];
    case "native":
      return [
        { engine: "rea", tool: "open_binary", why: "绑定目标并选定分析后端（Ghidra/IDA）" },
        { engine: "rea", tool: "binary_overview", why: "段/节/函数/字符串总览，先看全貌" },
        { engine: "rea", tool: "inspect_binary_hardening", why: "签名、硬化、可执行栈等静态加固面" },
        { engine: "rea", tool: "batch_decompile", why: "按需批量反编译关键函数" },
        { engine: "craft", tool: "native", why: "用 Craft 的 native 工具集交叉复核（第二意见）" },
      ];
    case "android":
      return [
        { engine: "rea", tool: "inspect_android_package", why: "包名/SDK/权限/组件/类与资源计数（静态）" },
        { engine: "craft", tool: "android", why: "jadx 反编译 + apktool 解资源，两套结果互校" },
      ];
    case "apple":
      return [
        { engine: "rea", tool: "open_binary", why: "绑定产物（IPA/DMG/APP 内的可执行）" },
        { engine: "rea", tool: "inspect_macho", why: "切片/加载命令/构建信息/段权限" },
        { engine: "rea", tool: "inspect_plist", why: "Info.plist 与权限声明" },
        { engine: "craft", tool: "apple", why: "Craft 的 Apple 工具集交叉核对" },
      ];
    case "javascript":
    case "electron":
      return [
        { engine: "rea", tool: "analyze_javascript_application", why: "静态应用图：模块、调用、语义节点" },
        { engine: "rea", tool: "trace_feature", why: "把「某个行为」追到具体代码路径" },
        { engine: "craft", tool: "javascript", why: "Craft 的 JS/Electron 工具集交叉核对" },
      ];
    case "managed":
      return [
        { engine: "rea", tool: "inspect_managed_artifact", why: "PE/CLI 程序集元数据" },
        { engine: "rea", tool: "inspect_pe_resources", why: "资源树与图标引用" },
        { engine: "craft", tool: "managed", why: "Craft 的 .NET 工具集交叉核对" },
      ];
    case "wasm":
      return [
        { engine: "rea", tool: "inspect_wasm_artifact", why: "WAT 反汇编 + 段结构" },
        { engine: "craft", tool: "formats", why: "Craft 的格式工具集交叉核对" },
      ];
    case "firmware":
      return [
        { engine: "rea", tool: "inspect_firmware_regions", why: "区域识别与文件系统定位" },
        { engine: "craft", tool: "formats", why: "Craft 的格式工具集交叉核对" },
      ];
    case "archive":
      return [
        { engine: "rea", tool: "inspect_artifact", why: "成员清单与结构图" },
        { engine: "craft", tool: "formats", why: "Craft 的格式工具集交叉核对" },
      ];
    case "source-tree":
      return [
        { engine: "none", tool: "普通代码阅读", why: "有完整源码时不需要逆向工具，直接读代码更快更准" },
      ];
    default:
      return [{ engine: "none", tool: "先确认目标", why: "无法判断文件类型，需要先确定要分析什么" }];
  }
  return [];
}

function noteFor(kind) {
  const map = {
    native: "原生二进制的主战场是 REA（Ghidra/IDA 深度工具），Craft 只做交叉复核。",
    android: "APK 走 REA 的包结构分析 + Craft 的 jadx/apktool 反编译，两边结果可以互证。",
    apple: "Apple 产物先看 Mach-O 与 plist，再决定是否需要动态观察。",
    javascript: "Electron/JS 目标只做静态分析，不运行目标代码。",
    electron: "Electron 目录先定 app.asar，再决定是否拆包做静态应用图。",
    managed: ".NET 产物看程序集元数据与资源树。",
    wasm: "WASM 需要 WABT 环境；没配就是明确的限制，不假装能分析。",
    firmware: "固件分析在 Linux 上最稳，本机不满足条件时会直接说明。",
    archive: "先做成员清单，再针对里面的具体产物二次路由。",
    "source-tree": "这是源码目录，正常的代码阅读比逆向工具更合适。",
    unknown: "类型未识别，先不猜。",
  };
  return map[kind] || "";
}

export function formatPlan(plan) {
  const lines = [];
  lines.push(`目标：${plan.value}`);
  lines.push(`类型：${plan.kind}（${plan.format}）${plan.isUrl ? " · 网址" : plan.exists ? " · 文件存在" : " · 路径不存在"}`);
  lines.push(`引擎：${plan.engines.length ? plan.engines.join(" + ") : "不需要逆向引擎"}`);
  if (plan.note) lines.push(`说明：${plan.note}`);
  lines.push("步骤：");
  plan.steps.forEach((s, i) => {
    lines.push(`  ${i + 1}. [${s.engine}] ${s.tool} — ${s.why}`);
  });
  return lines.join("\n");
}
