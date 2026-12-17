#!/usr/bin/env node
// Compiles the Kubai icons the desktop app uses into canvas drawings with animated tracks, so
// NSH plays their hover motion natively: desktop/src/kubai-motion.json, drawn by
// desktop/src/kubai-motion.tsx.
//
// Kubai draws an icon with JavaScript (each icon's draw() rewrites its paths between a rest and a
// hover pose). Kubai's own Go packages (packages/go in the Kubai repository, MIT, by houko) run
// that code at keyframes placed so straight interpolation stays within 0.04 units of it, turn
// masks into clip paths and the highlight into bands, and split the markup into layers at the
// parts that cast the drop shadow. This script reuses that, then turns each keyframe's markup into
// canvas commands (absolute lines and curves, arcs as four curves, transforms applied to the
// points) whose numbers are the same commands in every keyframe; the numbers that move become
// tracks over one value: 0 at rest, 1 hovered, 2 at rest again (the way out).
//
// Usage: node scripts/kubai-canvas.mjs <kubai-icons checkout at e44579b, its 0.28.0 release> [--compare] [icon …]
//   git clone https://github.com/kubai087/kubai-icons && git -C kubai-icons checkout e44579b
// --compare also writes Kubai's own render of each icon at rest, halfway in, hovered and halfway out
// (filters and all) and a test that shows each above the canvas drawing (not committed):
//   cd desktop && nsh test test/kubai-compare.test.tsx --target macos   → /tmp/kubai-compare.png
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const up = process.argv[2];
if (!up) throw new Error("usage: kubai-canvas.mjs <kubai-icons checkout> [icon …]");
const load = (rel) => import(pathToFileURL(path.join(up, rel)).href);
const { renderInner, parse, serialize } = await load("packages/core/src/render.js");
const { masksToClips } = await load("packages/go/masks.mjs");
const { highlightsToMasks } = await load("packages/go/highlight.mjs");
const { layerMarkup, PLAIN, SHADOW } = await load("packages/go/layers.mjs");

const TOL = 0.04, MIN_DEPTH = 2, MAX_DEPTH = 7;
const PHASE = Symbol.for("kubai-icons.phase");
const LIFT = 200; // units the shadow silhouette is drawn above the icon (kubai-motion.tsx)
const BOX = "-2.5 -5.5 36 36"; // the artboard of the design exports (kubai-motion.tsx)
const DARK_PAPER = "#18181B"; // the paper of the dark icons (docs/design/assets/build.py)
const f3 = (n) => +(+n).toFixed(3);

// ---------- One moment of the motion, as Kubai's Go packages draw it (generate.mjs frame()) ----------
const make = (tag, attrs, children) => {
  const el = parse(`<${tag}${Object.entries(attrs).map(([k, v]) => ` ${k}="${v}"`).join("")}/>`).children[0];
  el.children = children;
  return el;
};
const walk = (node, fn) => {
  for (const c of node.children) if (typeof c !== "string") { fn(c); walk(c, fn); }
};
// Text becomes glyph outlines from Kubai's glyph table, as its MyGo package draws it (generate.mjs textToPath).
const glyphs = JSON.parse(fs.readFileSync(path.join(up, "packages/go/glyphs.json"), "utf8"));
function textToPath(node) {
  node.children = node.children.map((el) => {
    if (typeof el === "string") return el;
    if (el.tag !== "text") { textToPath(el); return el; }
    const str = el.children.filter((c) => typeof c === "string").join("");
    const k = +(el.getAttribute("font-size") || 16) / 1000;
    const chars = [...str].map((ch) => { if (!glyphs[ch]) throw new Error(`no glyph for "${ch}"`); return glyphs[ch]; });
    const width = chars.reduce((w, g) => w + g.advance * k, 0);
    const anchor = el.getAttribute("text-anchor");
    let pen = +(el.getAttribute("x") || 0) - (anchor === "middle" ? width / 2 : anchor === "end" ? width : 0);
    const y = +(el.getAttribute("y") || 0);
    let d = "";
    for (const g of chars) {
      const x0 = pen;
      d += g.d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, gx, gy) => `${f3(x0 + gx * k)} ${f3(y + gy * k)}`);
      pen += g.advance * k;
    }
    el.tag = "path";
    el.children = [];
    for (const a of ["x", "y", "text-anchor", "font-size", "font-weight", "font-family"]) el.removeAttribute(a);
    el.attrs = new Map([["d", d], ...el.attrs]);
    return el;
  });
}
const unmasked = new Set();
function frame(def, v, out) {
  globalThis[PHASE] = out ? { out: true, e: 1 - v } : { out: false, e: v };
  try {
    const r = parse(renderInner(def, { k: "K", progress: v, state: {}, paint: "template", names: false }));
    highlightsToMasks(r, make, "K");
    textToPath(r);
    if (masksToClips(r, make).length) unmasked.add(def.name);
    walk(r, (el) => {
      if (/^url\(#sh-/.test(el.getAttribute("filter") || "")) el.setAttribute("data-shadow", "");
      el.removeAttribute("filter");
      if (el.tag === "defs") el.children = el.children.filter((d) => typeof d === "string" || d.tag !== "filter");
    });
    return layerMarkup(r, "data-shadow", serialize);
  } finally {
    globalThis[PHASE] = undefined;
  }
}

// ---------- Adaptive keyframes (generate.mjs track(), comparing every number of the markup) ----------
const NUMS = /-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g;
const tokens = (m) => ({ key: m.replace(NUMS, "#"), nums: (m.match(NUMS) || []).map(Number) });
function keyframes(def, out) {
  const cache = new Map();
  const at = (v) => {
    const k = +v.toFixed(6);
    if (!cache.has(k)) { const m = frame(def, k, out); cache.set(k, { m, ...tokens(m) }); }
    return cache.get(k);
  };
  const keys = new Set([0, 1]);
  const fits = (a, b) => {
    const A = at(a), B = at(b);
    if (A.key !== B.key) return false;
    for (const q of [0.25, 0.5, 0.75]) {
      const m = at(a + (b - a) * q);
      if (m.key !== A.key) return false;
      for (let i = 0; i < A.nums.length; i++) if (Math.abs(A.nums[i] + (B.nums[i] - A.nums[i]) * q - m.nums[i]) > TOL) return false;
    }
    return true;
  };
  const split = (a, b, d) => {
    if (d >= MAX_DEPTH || (d >= MIN_DEPTH && fits(a, b))) return;
    const m = +((a + b) / 2).toFixed(6);
    keys.add(m);
    split(a, m, d + 1);
    split(m, b, d + 1);
  };
  split(0, 1, 0);
  return [...keys].sort((x, y) => x - y).map((v) => ({ v, m: at(v).m }));
}

// ---------- Geometry ----------
const I = [1, 0, 0, 1, 0, 0];
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
function parseTransform(s) {
  let m = I;
  for (const [, fn, args] of (s || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number);
    let t;
    if (fn === "translate") t = [1, 0, 0, 1, a[0], a[1] ?? 0];
    else if (fn === "scale") t = [a[0], 0, 0, a[1] ?? a[0], 0, 0];
    else if (fn === "matrix") t = a;
    else if (fn === "rotate") {
      const r = (a[0] * Math.PI) / 180, c = Math.cos(r), s2 = Math.sin(r);
      t = [c, s2, -s2, c, 0, 0];
      if (a.length > 2) t = mul(mul([1, 0, 0, 1, a[1], a[2]], t), [1, 0, 0, 1, -a[1], -a[2]]);
    } else if (fn === "skewX") t = [1, 0, Math.tan((a[0] * Math.PI) / 180), 1, 0, 0];
    else if (fn === "skewY") t = [1, Math.tan((a[0] * Math.PI) / 180), 0, 1, 0, 0];
    else throw new Error(`transform ${fn}`);
    m = mul(m, t);
  }
  return m;
}

// Path data to absolute M/L/Q/C/Z segments; every arc becomes exactly four curves, so the
// commands stay the same however its angle moves.
function arcToCurves(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  const out = [];
  const line = () => { for (let i = 1; i <= 4; i++) { const t = i / 4, ax = x1 + (x2 - x1) * ((i - 1) / 4), ay = y1 + (y2 - y1) * ((i - 1) / 4), bx = x1 + (x2 - x1) * t, by = y1 + (y2 - y1) * t; out.push(["C", ax + (bx - ax) / 3, ay + (by - ay) / 3, ax + (2 * (bx - ax)) / 3, ay + (2 * (by - ay)) / 3, bx, by]); } return out; };
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return line();
  const p = (phi * Math.PI) / 180, cp = Math.cos(p), sp = Math.sin(p);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cp * dx + sp * dy, yp = -sp * dx + cp * dy;
  const l = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const co = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  if (fs && dt < 0) dt += 2 * Math.PI;
  const seg = dt / 4, k = (4 / 3) * Math.tan(seg / 4);
  const pt = (t) => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
  const dv = (t) => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
  for (let i = 0; i < 4; i++) {
    const a = t1 + seg * i, b = a + seg, [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = dv(a), [dbx, dby] = dv(b);
    out.push(["C", ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  return out;
}
function parsePath(d) {
  const segs = [];
  const tok = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || [];
  let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null;
  const n = () => +tok[i++];
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === "Z") { segs.push(["Z"]); x = sx; y = sy; lc = lq = null; continue; }
    if (C === "M") { x = ox + n(); y = oy + n(); sx = x; sy = y; segs.push(["M", x, y]); cmd = rel ? "l" : "L"; lc = lq = null; continue; }
    if (C === "L") { x = ox + n(); y = oy + n(); segs.push(["L", x, y]); lc = lq = null; continue; }
    if (C === "H") { x = ox + n(); segs.push(["L", x, y]); lc = lq = null; continue; }
    if (C === "V") { y = (rel ? y : 0) + n(); segs.push(["L", x, y]); lc = lq = null; continue; }
    if (C === "C") { const a = [ox + n(), oy + n(), ox + n(), oy + n(), ox + n(), oy + n()]; segs.push(["C", ...a]); lc = [a[2], a[3]]; lq = null; x = a[4]; y = a[5]; continue; }
    if (C === "S") { const r = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y]; const a = [ox + n(), oy + n(), ox + n(), oy + n()]; segs.push(["C", ...r, ...a]); lc = [a[0], a[1]]; lq = null; x = a[2]; y = a[3]; continue; }
    if (C === "Q") { const a = [ox + n(), oy + n(), ox + n(), oy + n()]; segs.push(["Q", ...a]); lq = [a[0], a[1]]; lc = null; x = a[2]; y = a[3]; continue; }
    if (C === "T") { const r = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y]; const a = [ox + n(), oy + n()]; segs.push(["Q", ...r, ...a]); lq = r; lc = null; x = a[0]; y = a[1]; continue; }
    if (C === "A") { const [rx, ry, phi, fa, fs] = [n(), n(), n(), n(), n()]; const ex = ox + n(), ey = oy + n(); segs.push(...arcToCurves(x, y, rx, ry, phi, fa, fs, ex, ey)); x = ex; y = ey; lc = lq = null; continue; }
    throw new Error(`path command ${cmd} in ${d}`);
  }
  return segs;
}
const num = (el, a, dflt = 0) => (el.getAttribute(a) === null ? dflt : parseFloat(el.getAttribute(a)));
// Any shape as path segments, in its own user space.
function shapeSegs(el) {
  switch (el.tag) {
    case "path": return parsePath(el.getAttribute("d") || "");
    case "rect": {
      const x = num(el, "x"), y = num(el, "y"), w = num(el, "width"), h = num(el, "height");
      let rx = el.getAttribute("rx"), ry = el.getAttribute("ry");
      rx = Math.min(w / 2, +(rx ?? ry ?? 0)); ry = Math.min(h / 2, +(ry ?? rx ?? 0));
      if (!rx && !ry) return [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]];
      return parsePath(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`);
    }
    case "circle": case "ellipse": {
      const cx = num(el, "cx"), cy = num(el, "cy"), rx = el.tag === "circle" ? num(el, "r") : num(el, "rx"), ry = el.tag === "circle" ? rx : num(el, "ry");
      return parsePath(`M${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}Z`);
    }
    case "line": return [["M", num(el, "x1"), num(el, "y1")], ["L", num(el, "x2"), num(el, "y2")]];
    case "polyline": case "polygon": {
      const p = (el.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
      const s = [["M", p[0], p[1]]];
      for (let i = 2; i < p.length; i += 2) s.push(["L", p[i], p[i + 1]]);
      if (el.tag === "polygon") s.push(["Z"]);
      return s;
    }
  }
  throw new Error(`shape <${el.tag}>`);
}
// The box of the shape itself (no stroke), as SVG's objectBoundingBox takes it.
function bbox(segs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, px = 0, py = 0;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const [c, ...v] of segs) {
    if (c === "Z") continue;
    if (c === "M" || c === "L") { add(v[0], v[1]); px = v[0]; py = v[1]; continue; }
    for (let t = 0; t <= 1.0001; t += 1 / 32) {
      const u = 1 - t;
      if (c === "Q") add(u * u * px + 2 * u * t * v[0] + t * t * v[2], u * u * py + 2 * u * t * v[1] + t * t * v[3]);
      else add(u * u * u * px + 3 * u * u * t * v[0] + 3 * u * t * t * v[2] + t * t * t * v[4], u * u * u * py + 3 * u * u * t * v[1] + 3 * u * t * t * v[3] + t * t * t * v[5]);
    }
    px = v[v.length - 2]; py = v[v.length - 1];
  }
  return [x0, y0, Math.max(x1 - x0, 1e-3), Math.max(y1 - y0, 1e-3)];
}

// ---------- One keyframe's markup as canvas commands ----------
// Commands: ["S"]/["R"] save and restore; ["tr", x, y], ["ro", degrees], ["sc", x, y], ["mx", …6]
// transform; ["P", …segs] a new path, ["B"] an empty one, ["p", …segs] added to it; ["K", rule]
// clip to it; ["F", paint, rule, alpha, …box] fill it; ["T", paint, width, cap, join, alpha, dash,
// dashOffset] stroke it; ["H", colour] fill it for its shadow alone, offset back by LIFT. A paint is a colour token, or a
// gradient ["lin"|"rad", units, coords, stops]; box is the shape's box for objectBoundingBox paints.
const INHERIT = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-rule", "clip-rule", "fill-opacity", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset"];
function compile(markup) {
  const parts = markup.split(/([\u001e\u001f])/);
  const defs = new Map();
  const collect = (node) => walk(node, (el) => { const id = el.getAttribute("id"); if (id) defs.set(id, el); });
  collect(parse(parts[0]));
  const cmds = [];
  const ref = (v) => (v || "").match(/^url\(#([^)]+)\)$/)?.[1];
  const paint = (v, op) => {
    const g = ref(v);
    if (!g) return v;
    const el = defs.get(g);
    if (!el) throw new Error(`no paint ${g}`);
    const stops = el.children.filter((c) => typeof c !== "string" && c.tag === "stop").map((s) => [num(s, "offset"), s.getAttribute("stop-color"), num(s, "stop-opacity", 1) * op]);
    const units = el.getAttribute("gradientUnits") === "userSpaceOnUse" ? "user" : "box";
    if (el.getAttribute("gradientTransform")) throw new Error(`gradientTransform on ${g}`);
    const coords = el.tag === "linearGradient"
      ? ["x1", "y1", "x2", "y2"].map((a, i) => num(el, a, units === "box" ? [0, 0, 1, 0][i] : 0))
      : ["cx", "cy", "r"].map((a) => num(el, a, units === "box" ? 0.5 : 0)).concat([num(el, "fx", num(el, "cx", 0.5)), num(el, "fy", num(el, "cy", 0.5))]);
    return [el.tag === "linearGradient" ? "lin" : "rad", units, coords, stops];
  };
  // A transform as canvas operations, so a turning part turns (its angle is the number that moves).
  const ops = (t) => {
    const out = [];
    for (const [, fn, args] of (t || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
      const v = args.split(/[\s,]+/).filter(Boolean).map(Number);
      if (fn === "translate") out.push(["tr", v[0], v[1] ?? 0]);
      else if (fn === "scale") out.push(["sc", v[0], v[1] ?? v[0]]);
      else if (fn === "rotate") out.push(...(v.length > 2 ? [["tr", v[1], v[2]], ["ro", v[0]], ["tr", -v[1], -v[2]]] : [["ro", v[0]]]));
      else out.push(["mx", ...parseTransform(`${fn}(${args})`)]);
    }
    return out;
  };
  const clipOf = (el) => {
    const id = ref(el.getAttribute("clip-path"));
    if (!id) return false;
    const cp = defs.get(id);
    if (!cp) throw new Error(`no clip ${id}`);
    let rule = "nonzero";
    cmds.push(["S"], ["B"]);
    walk(cp, (c) => {
      if (c.tag === "g") return;
      const t = ops(c.getAttribute("transform"));
      cmds.push(...(t.length ? [["S"], ...t, ["p", ...shapeSegs(c).flat()], ["R"]] : [["p", ...shapeSegs(c).flat()]]));
      rule = c.getAttribute("clip-rule") || cp.getAttribute("clip-rule") || rule;
    });
    cmds.push(["K", rule]);
    return true;
  };
  // sil collects a shadowed layer's opaque fills, each with the transforms it is drawn under.
  const draw = (el, st, alpha, sil, chain) => {
    if (typeof el === "string" || ["defs", "clipPath", "mask", "linearGradient", "radialGradient", "title", "desc"].includes(el.tag)) return;
    if (el.getAttribute("mask")) throw new Error("a mask is left");
    const s = { ...st };
    for (const a of INHERIT) if (el.getAttribute(a) !== null) s[a] = el.getAttribute(a);
    const t = ops(el.getAttribute("transform"));
    if (t.length) cmds.push(["S"], ...t);
    const here = [...chain, ...t];
    const a = alpha * num(el, "opacity", 1);
    const clipped = clipOf(el);
    if (el.tag === "g") for (const c of el.children) draw(c, s, a, sil, here);
    else if (el.tag === "text") throw new Error("text in an icon");
    else {
      const segs = shapeSegs(el);
      const fill = s.fill ?? "none", stroke = s.stroke ?? "none";
      const fa = a * +(s["fill-opacity"] ?? 1), sa = a * +(s["stroke-opacity"] ?? 1);
      if (fill !== "none") {
        // The opaque white inside an icon is its paper, dark in dark mode; the highlight's white stays.
        const p = /^#fff(fff)?$/i.test(fill) && fa >= 0.999 ? "{paper}" : paint(fill, 1);
        cmds.push(["P", ...segs.flat()], ["F", p, s["fill-rule"] || "nonzero", f3(fa), ...(Array.isArray(p) && p[1] === "box" ? bbox(segs) : [])]);
        if (sil && fa >= 0.999 && !clipped) sil.push([here, segs]);
      }
      if (stroke !== "none") {
        const p = paint(stroke, 1);
        // A stroke's gradient keeps its box still: the canvas cannot move a gradient and keep the line's width.
        const box = Array.isArray(p) && p[1] === "box" ? bbox(segs) : null;
        const dash = s["stroke-dasharray"] && s["stroke-dasharray"] !== "none" ? s["stroke-dasharray"].split(/[\s,]+/).map(Number) : [];
        cmds.push(["P", ...segs.flat()], ["T", box ? ["boxed", p, box.map(f3)] : p, +(s["stroke-width"] ?? 1), s["stroke-linecap"] || "butt", s["stroke-linejoin"] || "miter", f3(sa), dash, +(s["stroke-dashoffset"] ?? 0)]);
      }
    }
    if (clipped) cmds.push(["R"]);
    if (t.length) cmds.push(["R"]);
  };
  for (let i = 1; i < parts.length; i += 2) {
    const layer = parse(`<g>${parts[i + 1]}</g>`).children[0];
    collect(layer);
    const start = cmds.length;
    const sil = parts[i] === SHADOW ? [] : null;
    for (const c of layer.children) draw(c, {}, 1, sil, []);
    // The shadow: the layer's silhouette built far above the icon, filled so only its shadow lands
    // (the canvas transforms a path's points as they are added, so the lift stays with them).
    if (sil?.length) {
      const pre = [["S"], ["tr", 0, -LIFT], ["B"]];
      for (const [chain, segs] of sil) pre.push(...(chain.length ? [["S"], ...chain, ["p", ...segs.flat()], ["R"]] : [["p", ...segs.flat()]]));
      pre.push(["R"], ["H", "{S}"]);
      cmds.splice(start, 0, ...pre);
    }
  }
  // Numbers out, so keyframes with the same commands share them.
  const nums = [];
  const shape = JSON.stringify(cmds, (k, v) => (typeof v === "number" ? (nums.push(v), "#") : v));
  return { key: shape, cmds, nums };
}

// ---------- Colours: Kubai's template tokens (packages/go/shared/color.go), with the design's accent ----------
const REF = [83, 147, 255];
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hexOf = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const amount = (s, i) => (i === 2 ? (s[0] - REF[0]) / (255 - REF[0]) : (s[i] - REF[i]) / (255 - REF[i]));
const tint = (src, sel) => { const s = rgbOf(src); return hexOf([0, 1, 2].map((i) => { const a = amount(s, i); return a >= 0 ? sel[i] + (255 - sel[i]) * a : sel[i] * (1 + a); })); };
// The accent tint() was given, from a template colour and what the design's export holds for it.
const untint = (src, out) => { const s = rgbOf(src), o = rgbOf(out); return [0, 1, 2].map((i) => { const a = amount(s, i); return a >= 0 ? (a >= 0.999 ? NaN : (o[i] - 255 * a) / (1 - a)) : o[i] / (1 + a); }); };
function accentOf(name, staticSvg) {
  const tpl = renderInner(KUBAI[name], { k: "K", progress: 0, state: {}, paint: "template", names: false });
  const ours = [...tpl.matchAll(/id="(\w+)-K"[^>]*>((?:<stop[^>]*>)+)/g)];
  const samples = [];
  for (const [, id, stops] of ours) {
    const theirs = staticSvg.match(new RegExp(`id="${id}-[^"]*"[^>]*>((?:<stop[^>]*>)+)`));
    if (!theirs) continue;
    const a = [...stops.matchAll(/stop-color="\{t(#[0-9A-Fa-f]{6})c\}"/g)].map((m) => m[1]);
    const b = [...theirs[1].matchAll(/stop-color="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]);
    a.forEach((src, i) => b[i] && samples.push(untint(src, b[i])));
  }
  if (!samples.length) throw new Error(`${name}: no accent in its export`);
  return hexOf([0, 1, 2].map((i) => { const v = samples.map((s) => s[i]).filter((x) => Number.isFinite(x)); return v.reduce((p, q) => p + q, 0) / v.length; }));
}
function resolveColor(tok, accent, dark) {
  if (tok === "{paper}") return dark ? DARK_PAPER : "#FFFFFF";
  const sel = rgbOf(accent);
  let c = tok
    .replace(/\{t(#[0-9A-Fa-f]{6})(?:b(#[0-9A-Fa-f]{6})|([ce]))\}/g, (_, src, ink) => tint(src, ink ? rgbOf(ink) : sel))
    .replace(/\{p(#[0-9A-Fa-f]{6})\}/g, "$1")
    .replace("{w}", "#FFFFFF")
    .replace("{S}", tint("#8AB6FF", sel));
  if (/^#[0-9a-f]{3}$/i.test(c)) c = "#" + [...c.slice(1)].map((x) => x + x).join("");
  if (!/^#[0-9A-Fa-f]{6}$/.test(c)) throw new Error(`colour ${tok}`);
  return c.toUpperCase();
}

// ---------- One icon: keyframes, shared commands, tracks ----------
function build(name, accent) {
  const def = KUBAI[name];
  const ins = keyframes(def, false).map((k) => ({ u: k.v, ...compile(k.m) }));
  const outs = keyframes(def, true).filter((k) => k.v < 1).map((k) => ({ u: 2 - k.v, ...compile(k.m) })).reverse();
  const all = [...ins, ...outs];
  const groups = new Map();
  for (const k of all) {
    if (!groups.has(k.key)) groups.set(k.key, { cmds: k.cmds, keys: [] });
    groups.get(k.key).keys.push(k);
  }
  const palette = [];
  const color = (tok) => {
    const pair = [resolveColor(tok, accent, false), resolveColor(tok, accent, true)];
    let i = palette.findIndex((p) => p[0] === pair[0] && p[1] === pair[1]);
    if (i < 0) { i = palette.length; palette.push(pair); }
    return i;
  };
  const templates = [];
  for (const g of groups.values()) {
    const U = g.keys.map((k) => f3(k.u));
    const tracks = [], byKey = new Map();
    let n = 0;
    // Numbers become constants or track references [i]; colours palette indices.
    const fix = (v, ctx) => {
      if (typeof v === "number") {
        const series = g.keys.map((k) => f3(k.nums[n]));
        n++;
        if (series.every((x) => x === series[0])) return series[0];
        const key = series.join(",");
        if (!byKey.has(key)) { byKey.set(key, tracks.length); tracks.push(series); }
        return [byKey.get(key)];
      }
      if (typeof v === "string" && (v.startsWith("{") || v.startsWith("#"))) return { c: color(v) };
      if (Array.isArray(v)) return v.map(fix);
      return v;
    };
    const cmds = g.cmds.map((c) => [c[0], ...c.slice(1).map(fix)]);
    templates.push({ U, tracks, cmds, keysAt: g.keys.map((k) => all.indexOf(k)) });
  }
  // Visibility of each set of commands, when there is more than one: on at its keyframes, switching just before the next.
  if (templates.length > 1) {
    const U = all.map((k) => f3(k.u));
    for (const t of templates) {
      const on = all.map((_, i) => (t.keysAt.includes(i) ? 1 : 0));
      const iu = [], ov = [];
      on.forEach((v, i) => { iu.push(U[i]); ov.push(v); if (i + 1 < on.length && on[i + 1] !== v) { iu.push(f3(U[i + 1] - 0.0005)); ov.push(v); } });
      t.vis = [iu, ov];
    }
  }
  for (const t of templates) { t.rest = t.keysAt.includes(0); delete t.keysAt; }
  return { palette, templates, keyframes: all.length };
}

// ---------- The icons the apps use ----------
const kubaiDir = path.join(root, "docs/design/assets/kubai/light");
const compare = process.argv.includes("--compare");
const only = process.argv.slice(3).filter((a) => a !== "--compare");
const names = fs.readdirSync(kubaiDir).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)).filter((n) => !only.length || only.includes(n));
// A base icon, or a composite: a base with a corner badge ("shield-alert") or slashed ("wifi-off").
const { withBadge, withSlash } = await load("packages/core/src/compose.js");
const KUBAI = {};
for (const n of names) {
  if (fs.existsSync(path.join(up, `icons/${n}.js`))) { KUBAI[n] = (await load(`icons/${n}.js`)).default; continue; }
  const [, base, mark] = n.match(/^(.*)-([^-]+)$/) || [];
  if (!base || !fs.existsSync(path.join(up, `icons/${base}.js`))) throw new Error(`no icon ${n}`);
  const def = (await load(`icons/${base}.js`)).default;
  KUBAI[n] = mark === "off" && def.off ? withSlash(def, (await load("badges/_slash.js")).default) : withBadge(def, (await load(`badges/${mark}.js`)).default);
}
const out = {};
const accents = {};
const report = [];
for (const n of names) {
  const def = KUBAI[n];
  if (!def.draw) { report.push(`${n}: still`); continue; }
  const accent = accentOf(n, fs.readFileSync(path.join(kubaiDir, `${n}.svg`), "utf8"));
  const icon = build(n, accent);
  out[n] = { palette: icon.palette, templates: icon.templates };
  accents[n] = accent;
  report.push(`${n}: ${accent}, ${icon.keyframes} keyframes, ${icon.templates.length} command set${icon.templates.length > 1 ? "s" : ""}, ${icon.templates.reduce((s, t) => s + t.tracks.length, 0)} tracks`);
}
if (compare) writeComparison(out);
const file = path.join(root, "desktop/src/kubai-motion.json");
fs.writeFileSync(file, JSON.stringify(out) + "\n");
console.log(report.join("\n"));
if (unmasked.size) console.log(`drawn without their masks: ${[...unmasked].join(", ")}`);
console.log(`${path.relative(root, file)}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);

// ---------- --compare: Kubai's own render beside the canvas ----------
function writeComparison(icons) {
  const dir = path.join(root, "desktop/test/kubai-ref");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const POSES = [[0, 0, false], [0.5, 0.5, false], [1, 1, false], [1.5, 0.5, true]];
  let imports = "", rows = "";
  for (const name of Object.keys(icons)) {
    const sel = rgbOf(accents[name]);
    const shadow = fs.readFileSync(path.join(kubaiDir, `${name}.svg`), "utf8").match(/<filter id="sh-[^"]*"[^>]*>(.*?)<\/filter>/)[1];
    const cells = POSES.map(([u, v, back], i) => {
      globalThis[PHASE] = back ? { out: true, e: 1 - v } : { out: false, e: v };
      const m = renderInner(KUBAI[name], { k: "K", progress: v, state: {}, paint: "template", names: false });
      globalThis[PHASE] = undefined;
      const svg = m.replace("{s}", shadow)
        .replace(/\{t(#[0-9A-Fa-f]{6})(?:b(#[0-9A-Fa-f]{6})|([ce]))\}/g, (_, src, ink) => tint(src, ink ? rgbOf(ink) : sel))
        .replace(/\{p(#[0-9A-Fa-f]{6})\}/g, "$1").replaceAll("{w}", "#FFFFFF").replaceAll("{S}", tint("#8AB6FF", sel));
      fs.writeFileSync(path.join(dir, `${name}-${i}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BOX}" width="36" height="36" fill="none">${svg}</svg>`);
      const id = `r_${name.replace(/-/g, "_")}_${i}`;
      imports += `import ${id} from "./kubai-ref/${name}-${i}.svg";\n`;
      return `[${u}, ${id}]`;
    });
    rows += `  ["${name}", [${cells.join(", ")}]],\n`;
  }
  fs.writeFileSync(path.join(root, "desktop/test/kubai-compare.tsx"), `// Written by scripts/kubai-canvas.mjs --compare: Kubai's render (above) and the canvas (below), at rest, halfway in, hovered, halfway out.
import { Image, mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { KubaiMotion } from "../src/kubai-motion";
${imports}
const ROWS: [string, [number, any][]][] = [
${rows}];
mount(() => (
  <Window id="main">
    {() => (
      <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", backgroundColor: "#ffffff" }}>
        <Each of={ROWS}>
          {(r) => (
            <View style={{ flexDirection: "row", width: 288 }}>
              <Each of={r()[1]}>
                {(c) => (
                  <View>
                    <Image src={c()[1]} style={{ width: 72, height: 72 }} />
                    <KubaiMotion name={r()[0]} size={72} at={c()[0]} />
                  </View>
                )}
              </Each>
            </View>
          )}
        </Each>
      </View>
    )}
  </Window>
));
`);
  fs.writeFileSync(path.join(root, "desktop/test/kubai-compare.test.tsx"), `// Written by scripts/kubai-canvas.mjs --compare (macOS only; headless draws nothing).
import { open, test } from "nsh/test";

test("kubai canvas against Kubai's render", async () => {
  const app = await open("./kubai-compare.tsx", { width: 864, height: ${Math.ceil(Object.keys(icons).length / 3) * 144} });
  await app.wait(1500);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  await app.screenshot("/tmp/kubai-compare.png");
});
`);
}
