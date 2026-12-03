import test from "node:test";
import assert from "node:assert/strict";

import {
  captureSummary,
  captureTheme,
  designBrief,
  isNeutralColor,
  luminance,
  normalizeBreakpoints,
  parseCapture,
  saturation,
} from "../src/capture.mjs";
import { DEFAULT_REQUEST, normalizeWidths } from "../src/clone.mjs";

// 与真实 capture.json 同构的最小样本（取 example.net 的实测形状）
const SAMPLE = {
  url: "https://example.net/",
  title: "Example Domain",
  lang: "en",
  page: { w: 1440, h: 900 },
  viewport: { w: 1440, h: 900 },
  design: {
    backgrounds: [{ value: "#eeeeee", count: 1 }],
    text_colors: [
      { value: "#000000", count: 6 },
      { value: "#0000ee", count: 1 },
    ],
    fonts: [{ value: "system-ui, sans-serif", count: 7 }],
    font_sizes: [
      { value: "14px", count: 5 },
      { value: "16px", count: 2 },
    ],
    font_weights: [{ value: "400", count: 7 }],
    radii: [],
    shadows: [],
    spacing: [
      { value: "14px", count: 10 },
      { value: "32px", count: 3 },
    ],
    max_widths: [{ value: "416px", count: 1 }],
    css_variables: {},
  },
  breakpoints: [],
  layouts: [
    { width: 1440, page_h: 900, type: { body: 16, h1: 0 } },
    { width: 390, page_h: 928, type: { body: 16, h1: 0 } },
  ],
  outline: [
    { tag: "svg", depth: 2, font: "16px 400", color: "#000000" },
    { tag: "p", text: "该域名仅用于文档示例，无需获得许可。", depth: 2, font: "16px 400", color: "#000000" },
  ],
  headings: [],
  links: [{ href: "https://iana.org" }],
  forms: [],
  assets: {
    images: [],
    fonts: [],
    stylesheets: [],
    scripts: ["https://example.net/s.js"],
    background_images: [],
    requests: [{ url: "https://example.net/s.js", bytes: 1679, type: "script" }],
  },
  a11y: { images_without_alt: 0, unnamed_controls: 0, landmarks: {}, lang: "en" },
  health: { errors: [], failed_requests: [] },
  unreadable_stylesheets: 0,
  meta: { description: "", icons: ["data:,"], og_image: "", og_title: "", theme_color: "" },
  text: "该域名仅用于文档示例。" + " x".repeat(400),
};

test("parseCapture 归一化真实结构", () => {
  const cap = parseCapture(SAMPLE);
  assert.equal(cap.title, "Example Domain");
  assert.equal(cap.lang, "en");
  assert.deepEqual(cap.page, { w: 1440, h: 900 });
  assert.equal(cap.design.backgrounds[0].value, "#eeeeee");
  assert.equal(cap.assets.requests, 1);
  assert.equal(cap.assets.requestBytes, 1679);
  assert.equal(cap.assets.scripts, 1);
  assert.equal(cap.outlineCount, 2);
  assert.equal(cap.layouts.length, 2);
  assert.equal(cap.links, 1);
  assert.ok(cap.textLength > 200);
  assert.ok(cap.textPreview.length <= 200);
});

test("parseCapture 对空输入和垃圾输入不抛错", () => {
  for (const bad of [null, undefined, 42, "x", {}, { design: null, assets: "no", outline: "no" }]) {
    const cap = parseCapture(bad);
    assert.equal(typeof cap.title === "string" || cap.title === null, true);
    assert.equal(Array.isArray(cap.outline), true);
    assert.equal(cap.assets.requestBytes, 0);
  }
});

test("设计令牌按出现次数降序，字号/间距不串位", () => {
  const cap = parseCapture(SAMPLE);
  assert.deepEqual(
    cap.design.textColors.map((t) => t.value),
    ["#000000", "#0000ee"],
  );
  assert.equal(cap.design.fontSizes[0].value, "14px");
  assert.equal(cap.design.spacing[0].count, 10);
  assert.equal(cap.design.maxWidths[0].value, "416px");
});

test("captureTheme 能挑出非中性强调色", () => {
  const th = captureTheme(parseCapture(SAMPLE));
  assert.equal(th.background, "#eeeeee");
  assert.equal(th.text, "#000000");
  assert.equal(th.accent, "#0000ee");
  assert.equal(th.font, "system-ui, sans-serif");
  assert.equal(th.bodySize, "14px");
});

test("全灰阶页面不硬凑强调色", () => {
  const cap = parseCapture({
    ...SAMPLE,
    design: { ...SAMPLE.design, text_colors: [{ value: "#000000", count: 6 }] },
  });
  assert.equal(captureTheme(cap).accent, null);
});

test("designBrief 出中文简报并带上捕获限制", () => {
  const cap = parseCapture(SAMPLE);
  const { lines } = designBrief(cap, {
    limitations: ["只拍了一个状态：菜单与弹窗没打开", "跨域样式表的变量读不到"],
  });
  const text = lines.join("\n");
  assert.match(text, /标题「Example Domain」/);
  assert.match(text, /配色：背景 #eeeeee，正文 #000000，强调 #0000ee/);
  assert.match(text, /字体：system-ui/);
  assert.match(text, /断点：未读到/);
  assert.match(text, /结构大纲/);
  assert.match(text, /无障碍/);
  assert.match(text, /资源：1 个请求/);
  assert.match(text, /原站用了 JavaScript/);
  assert.match(text, /捕获限制：只拍了一个状态/);
});

test("designBrief 对空捕获给出可读结论而不是崩", () => {
  const { lines } = designBrief(null);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /无法生成简报/);
});

test("captureSummary 一句话能进账本", () => {
  const s = captureSummary(parseCapture(SAMPLE));
  assert.match(s, /Example Domain/);
  assert.match(s, /大纲 2 项/);
  assert.match(s, /背景 #eeeeee/);
  assert.match(s, /断点未读到/);
});

test("normalizeWidths 去重、排序、夹紧到合法区间", () => {
  assert.deepEqual(normalizeWidths([390, 1440, 768]), [1440, 768, 390]);
  assert.deepEqual(normalizeWidths("1440,768,390,1440"), [1440, 768, 390]);
  assert.deepEqual(normalizeWidths([100, 5000, 1024]), [1024]);
  assert.deepEqual(normalizeWidths([]), []);
  assert.deepEqual(normalizeWidths(["abc", null]), []);
  assert.equal(normalizeWidths([1920, 1440, 1024, 768, 390]).length, 4);
});

test("默认需求文本要求原创文案、不搬资源", () => {
  assert.match(DEFAULT_REQUEST, /不要照搬原文/);
  assert.match(DEFAULT_REQUEST, /不要引用原站的图片、字体或脚本资源/);
});
test("断点兼容 {px,count,query} 与纯数字，去重并按窄到宽排序", () => {
  const bp = normalizeBreakpoints([
    { count: 2, px: 320, query: "min-width 320px" },
    { px: 768 },
    768,
    390,
    "bad",
    { px: 100 },
    { px: 9999 },
  ]);
  assert.deepEqual(bp.map((b) => b.px), [320, 390, 768]);
  assert.equal(bp[0].query, "min-width 320px");
  assert.equal(bp[1].count, 1);
  assert.deepEqual(normalizeBreakpoints(null), []);
});

test("亮度与饱和度能分开黑白、灰蓝和真强调色", () => {
  assert.equal(luminance("#ffffff"), 1);
  assert.equal(luminance("#000000"), 0);
  assert.ok(luminance("#030712") < 0.1);
  assert.ok(saturation("#90a1b9") < 0.35);
  assert.ok(saturation("#74d4ff") > 0.8);
  assert.equal(saturation("#808080"), 0);
  assert.equal(luminance("not-a-color"), null);
});

test("正文取深色而不是出现次数最多的浅灰", () => {
  const cap = parseCapture({
    ...SAMPLE,
    design: {
      ...SAMPLE.design,
      backgrounds: [{ value: "#ffffff", count: 26 }],
      text_colors: [
        { value: "#90a1b9", count: 108 },
        { value: "#030712", count: 103 },
        { value: "#74d4ff", count: 52 },
        { value: "#fb64b6", count: 42 },
      ],
    },
  });
  const th = captureTheme(cap);
  assert.equal(th.background, "#ffffff");
  assert.equal(th.text, "#030712");
  assert.equal(th.accent, "#74d4ff");
});

test("半透明叠层不当背景，也不当强调色", () => {
  const cap = parseCapture({
    ...SAMPLE,
    design: {
      ...SAMPLE.design,
      backgrounds: [
        { value: "#0000140d", count: 19 },
        { value: "#ffffff33", count: 15 },
        { value: "#ffffff", count: 26 },
      ],
      text_colors: [{ value: "#030712", count: 103 }],
      radii: [],
      shadows: [],
    },
  });
  assert.equal(captureTheme(cap).background, "#ffffff");
  assert.equal(isNeutralColor("#0000140d"), true);
  assert.equal(isNeutralColor("#74d4ff"), false);
});

test("有断点时简报写清范围，摘要带最窄到最宽", () => {
  const cap = parseCapture({
    ...SAMPLE,
    breakpoints: [
      { count: 1, px: 768, query: "min-width 768px" },
      { count: 2, px: 390, query: "min-width 390px" },
    ],
  });
  const { lines } = designBrief(cap);
  assert.match(lines.join("\n"), /断点：390 \/ 768 px（共 2 处媒体查询断点）/);
  assert.match(captureSummary(cap), /断点 2 个（390–768 px）/);
});
