// 网页捕获：把 Craft Anything 的 capture.json 归一化，并生成中文设计简报。
// 这里全是纯函数，不碰网络、不碰文件，方便离线单测。
const NUM = (v, d = null) => (Number.isFinite(Number(v)) ? Number(v) : d);

const clean = (s, max = 90) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** 设计令牌数组 → 按出现次数降序的 {value,count} */
function tokens(list, max = 8) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const it of list) {
    const value = typeof it === "string" ? it : it?.value;
    if (typeof value !== "string" || !value) continue;
    out.push({ value, count: NUM(it?.count, 1) });
  }
  return out.sort((a, b) => b.count - a.count).slice(0, max);
}

/** 断点条目上游是 {count, px, query}，也兼容纯数字 —— 统一成 {px,count,query} */
export function normalizeBreakpoints(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const it of list) {
    const n = typeof it === "number" ? it : NUM(it?.px ?? it?.width ?? it?.value);
    if (n === null || n < 200 || n > 4000) continue;
    if (out.some((b) => b.px === n)) continue;
    out.push({ px: n, count: NUM(it?.count, 1), query: typeof it?.query === "string" ? it.query : null });
  }
  // 取「用得最多的 12 个」再按宽度排序；直接取最窄的 12 个会把 240px 这种噪声摆在最前面
  return out
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .sort((a, b) => a.px - b.px);
}

/**
 * 归一化 capture.json。
 * 未知字段一律忽略，缺失字段给安全默认值——上游改结构时这里只会少信息，不会抛错。
 */
export function parseCapture(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  const design = d.design && typeof d.design === "object" ? d.design : {};
  const assets = d.assets && typeof d.assets === "object" ? d.assets : {};
  const a11y = d.a11y && typeof d.a11y === "object" ? d.a11y : {};
  const health = d.health && typeof d.health === "object" ? d.health : {};
  const outline = Array.isArray(d.outline) ? d.outline : [];
  const layouts = Array.isArray(d.layouts) ? d.layouts : [];
  const requests = Array.isArray(assets.requests) ? assets.requests : [];
  const text = typeof d.text === "string" ? d.text : "";

  return {
    title: typeof d.title === "string" && d.title ? d.title : null,
    url: typeof d.url === "string" ? d.url : null,
    lang: d.lang || a11y.lang || null,
    page: { w: NUM(d.page?.w), h: NUM(d.page?.h) },
    viewport: { w: NUM(d.viewport?.w), h: NUM(d.viewport?.h) },
    design: {
      backgrounds: tokens(design.backgrounds),
      textColors: tokens(design.text_colors),
      fonts: tokens(design.fonts, 4),
      fontSizes: tokens(design.font_sizes),
      fontWeights: tokens(design.font_weights, 4),
      radii: tokens(design.radii, 5),
      shadows: tokens(design.shadows, 3),
      spacing: tokens(design.spacing, 6),
      maxWidths: tokens(design.max_widths, 3),
      cssVariables:
        design.css_variables && typeof design.css_variables === "object" && !Array.isArray(design.css_variables)
          ? design.css_variables
          : {},
    },
    breakpoints: normalizeBreakpoints(d.breakpoints),
    layouts: layouts
      .map((l) => ({ width: NUM(l?.width), pageH: NUM(l?.page_h), body: NUM(l?.type?.body) }))
      .filter((l) => l.width !== null),
    outline: outline
      .filter((o) => o && (o.text || o.tag))
      .slice(0, 14)
      .map((o) => ({
        tag: String(o.tag || ""),
        text: clean(o.text, 90),
        depth: NUM(o.depth, 1),
        font: o.font ? String(o.font) : null,
        color: o.color ? String(o.color) : null,
      })),
    outlineCount: outline.length,
    headings: Array.isArray(d.headings) ? d.headings.length : 0,
    links: Array.isArray(d.links) ? d.links.length : 0,
    forms: Array.isArray(d.forms) ? d.forms.length : 0,
    assets: {
      images: Array.isArray(assets.images) ? assets.images.length : 0,
      fonts: Array.isArray(assets.fonts) ? assets.fonts.length : 0,
      stylesheets: Array.isArray(assets.stylesheets) ? assets.stylesheets.length : 0,
      scripts: Array.isArray(assets.scripts) ? assets.scripts.length : 0,
      backgroundImages: Array.isArray(assets.background_images) ? assets.background_images.length : 0,
      requests: requests.length,
      requestBytes: requests.reduce((s, r) => s + (NUM(r?.bytes, 0) || 0), 0),
    },
    a11y: {
      imagesWithoutAlt: NUM(a11y.images_without_alt, 0),
      unnamedControls: NUM(a11y.unnamed_controls, 0),
      landmarks: Object.keys(a11y.landmarks || {}).length,
    },
    health: { errors: (health.errors || []).length, failedRequests: (health.failed_requests || []).length },
    unreadableStylesheets: NUM(d.unreadable_stylesheets, 0),
    meta: d.meta && typeof d.meta === "object" ? d.meta : {},
    textLength: text.length,
    textPreview: clean(text, 200),
  };
}

function rgbOf(value) {
  const v = String(value || "").trim().toLowerCase();
  const m = v.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(/[,/\s]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every((x) => Number.isFinite(x))) {
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
    }
    return null;
  }
  const hex = v.replace(/^#/, "");
  if (!/^[0-9a-f]+$/.test(hex) || ![3, 4, 6, 8].includes(hex.length)) return null;
  const full = hex.length <= 4 ? hex.split("").map((c) => c + c).join("") : hex;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const a = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
  return { r, g, b, a };
}

/** 相对亮度 0–1（sRGB 近似，够用来分深浅） */
export function luminance(value) {
  const c = rgbOf(value);
  if (!c) return null;
  const f = (x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/** 饱和度 0–1，用来把「灰蓝」和真强调色分开 */
export function saturation(value) {
  const c = rgbOf(value);
  if (!c) return 0;
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return 0;
  return (max - min) / (1 - Math.abs(2 * l - 1));
}

/** 灰阶（r=g=b）、透明与黑白一律不算强调色 */
export function isNeutralColor(value) {
  const c = rgbOf(value);
  if (!c) {
    const v = String(value || "").trim().toLowerCase();
    return !v || v === "transparent" || v === "currentcolor" || v === "inherit";
  }
  if (c.a < 0.35) return true;
  return c.r === c.g && c.g === c.b;
}

/** 半透明色多是叠层遮罩，不当主色 */
function opaque(value) {
  const c = rgbOf(value);
  return !c || c.a >= 0.9;
}

const pick = (list, test, fallbackIndex = 0) => {
  const hit = list.find((t) => test(t.value));
  return hit?.value ?? list[fallbackIndex]?.value ?? null;
};

/** 对比度（WCAG 相对亮度比），用来在多个文字色里挑真正的正文色 */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return 0;
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function pickByContrast(list, background) {
  if (!list.length) return null;
  if (!background) return list[0].value;
  const scored = list
    .map((t) => ({ value: t.value, count: t.count, cr: contrastRatio(t.value, background) }))
    .sort((a, b) => (b.cr === a.cr ? b.count - a.count : b.cr - a.cr));
  return scored[0].value;
}

/** 主色 / 字体的单句结论，报告和 CLI 都用它 */
export function captureTheme(cap) {
  if (!cap) return { background: null, text: null, accent: null, font: null, bodySize: null };
  // 半透明文字多是占位符/禁用态，不参与正文判定
  const tcs = cap.design.textColors.filter((t) => opaque(t.value));
  const textPool = tcs.length ? tcs : cap.design.textColors;
  const bgs = cap.design.backgrounds.filter((t) => opaque(t.value));

  // 背景取「出现最多的亮色（白底站）或深色（暗色站）」
  const background =
    pick(bgs, (v) => {
      const l = luminance(v);
      return l !== null && l >= 0.8;
    }) ??
    pick(bgs, (v) => {
      const l = luminance(v);
      return l !== null && l <= 0.12;
    });

  // 正文取「对背景对比度最高的那个」——只看出现次数会把大片浅灰当正文
  const text = pickByContrast(textPool, background);

  // 强调色：排除正文/背景、排除灰阶与半透明，再要求有点饱和度
  const candidates = [...tcs, ...bgs].filter(
    (t) => t.value !== text && t.value !== background && opaque(t.value) && !isNeutralColor(t.value),
  );
  // 强调色还得「看得见」：近黑近白都不算（近黑会因 HSL 算法呈现高饱和度）
  const visible = (v) => {
    const l = luminance(v);
    return l !== null && l > 0.06 && l < 0.95;
  };
  // 没有真正鲜艳的颜色就报空 —— 硬凑一个浅灰蓝当强调色是误导
  const accent = candidates.find((t) => visible(t.value) && saturation(t.value) >= 0.4)?.value ?? null;

  return {
    background,
    text,
    accent,
    font: cap.design.fonts[0]?.value ?? null,
    bodySize: cap.design.fontSizes[0]?.value ?? null,
  };
}

/**
 * 生成中文设计简报：只描述「观察到的样子」，不给实现建议里的品牌/文案。
 * @param {object} cap parseCapture 的结果
 * @param {{limitations?: string[]}} opts 捕获工具自己声明的限制
 */
export function designBrief(cap, { limitations = [] } = {}) {
  const lines = [];
  if (!cap) {
    return { lines: ["捕获数据为空，无法生成简报。"], theme: captureTheme(null) };
  }
  const th = captureTheme(cap);

  lines.push(`标题「${cap.title || "未取到"}」· 语言 ${cap.lang || "未标注"} · 页面 ${cap.page.w || "?"}×${cap.page.h || "?"} px`);

  const paints = [];
  if (th.background) paints.push(`背景 ${th.background}`);
  if (th.text) paints.push(`正文 ${th.text}`);
  if (th.accent) paints.push(`强调 ${th.accent}`);
  const allBg = cap.design.backgrounds.map((t) => `${t.value}×${t.count}`).join("、");
  lines.push(`配色：${paints.join("，") || "未读到"}${allBg ? `（出现最多：${allBg}）` : ""}`);

  const fontBits = [];
  if (cap.design.fonts.length) fontBits.push(cap.design.fonts.map((t) => t.value).join("、"));
  if (cap.design.fontSizes.length) fontBits.push(`字号 ${cap.design.fontSizes.map((t) => `${t.value}×${t.count}`).join("、")}`);
  if (cap.design.fontWeights.length) fontBits.push(`字重 ${cap.design.fontWeights.map((t) => t.value).join("/")}`);
  lines.push(`字体：${fontBits.join("；") || "未读到"}`);

  const boxBits = [];
  if (cap.design.maxWidths.length) boxBits.push(`内容宽 ${cap.design.maxWidths.map((t) => t.value).join("、")}`);
  const spacing = cap.design.spacing.filter((t) => !/^\s*-/.test(String(t.value)));
  if (spacing.length) boxBits.push(`间距 ${spacing.map((t) => t.value).join("、")}`);
  if (cap.design.radii.length) boxBits.push(`圆角 ${cap.design.radii.map((t) => t.value).join("、")}`);
  if (cap.design.shadows.length) boxBits.push(`阴影 ${cap.design.shadows.length} 种`);
  lines.push(`尺度：${boxBits.join("；") || "未读到"}`);

  lines.push(
    cap.breakpoints.length
      ? `断点：${cap.breakpoints.map((b) => b.px).join(" / ")} px（共 ${cap.breakpoints.length} 处媒体查询断点）`
      : `断点：未读到${cap.unreadableStylesheets ? `（${cap.unreadableStylesheets} 个样式表跨域，读不到内部变量）` : ""}`,
  );

  if (cap.layouts.length) {
    lines.push(`版式：${cap.layouts.map((l) => `${l.width}px 页高 ${l.pageH ?? "?"}px`).join("；")}`);
  }

  if (cap.outline.length) {
    lines.push(`结构大纲（前 ${cap.outline.length} 项，缩进代表层级）：`);
    for (const o of cap.outline) {
      const indent = "  ".repeat(Math.max(0, Math.min(o.depth - 1, 3)));
      const label = o.text ? `「${o.text}」` : "";
      lines.push(`${indent}- ${o.tag}${label}${o.font ? ` · ${o.font}` : ""}${o.color ? ` · ${o.color}` : ""}`);
    }
  }

  const a11y = [];
  if (cap.a11y.imagesWithoutAlt) a11y.push(`${cap.a11y.imagesWithoutAlt} 张图缺 alt`);
  if (cap.a11y.unnamedControls) a11y.push(`${cap.a11y.unnamedControls} 个控件无名称`);
  a11y.push(`${cap.a11y.landmarks} 个地标`);
  lines.push(`无障碍：${a11y.join("、")}`);

  const kb = Math.round((cap.assets.requestBytes || 0) / 1024);
  lines.push(
    `资源：${cap.assets.requests} 个请求 / ${kb} KB；脚本 ${cap.assets.scripts}、样式表 ${cap.assets.stylesheets}、图片 ${cap.assets.images}、字体 ${cap.assets.fonts}`,
  );
  if (cap.assets.scripts) {
    lines.push("注意：原站用了 JavaScript。重建时只学版式与信息层级，不要搬运它的脚本与资源。");
  }

  if (limitations.length) {
    lines.push(`捕获限制：${limitations.join("；")}`);
  }
  return { lines, theme: th };
}

/** 一句话进账本用的摘要 */
export function captureSummary(cap) {
  if (!cap) return "捕获结果为空";
  const th = captureTheme(cap);
  const bits = [cap.title || "未命名"];
  bits.push(`大纲 ${cap.outlineCount} 项`);
  if (th.font) bits.push(`字体 ${th.font.split(",")[0].trim()}`);
  if (th.background) bits.push(`背景 ${th.background}`);
  bits.push(
    cap.breakpoints.length
      ? `断点 ${cap.breakpoints.length} 个（${cap.breakpoints[0].px}–${cap.breakpoints[cap.breakpoints.length - 1].px} px）`
      : "断点未读到",
  );
  return bits.join(" · ");
}
