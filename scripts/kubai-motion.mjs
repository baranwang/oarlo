#!/usr/bin/env node
// Renders the hover motion of the Kubai icons the apps use as SVG frames, with the colors
// of the design's exports (docs/design/assets/kubai), light and dark.
//
// Kubai's motion is path morphing: each icon has a rest and a hover set of parameters and a
// `draw` that rewrites its paths from them; the runtime eases between the two over 460 ms
// with bezier(.22, 1, .36, 1). NSH has no DOM to run that in, so this draws FRAMES evenly
// spaced in time (eased in value) and the apps step through them on hover.
//
// Usage: node scripts/kubai-motion.mjs <dir with kubai-icons and linkedom installed> [out dir]
//   e.g. mkdir /tmp/k && cd /tmp/k && npm i kubai-icons@0.28 linkedom@0.18
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FRAMES = 16;
const DARK_PAPER = "#18181B"; // zinc-900, as docs/design/assets/build.py
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const deps = process.argv[2];
if (!deps) throw new Error("usage: kubai-motion.mjs <dir with kubai-icons and linkedom>");
const req = createRequire(join(deps, "package.json"));
const { parseHTML } = req("linkedom");
const pkg = join(dirname(req.resolve("kubai-icons/package.json")), "dist");
const imp = (f) => import(pathToFileURL(join(pkg, f)).href);
const { EASE, PHASE, interp } = await imp("motion.js");

const hex = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, p, b) => hex(rgb(a).map((v, i) => v * p + rgb(b)[i] * (1 - p)));

/** The icon's accent, from the design export's lid gradient and the package's mix for it. */
function accentOf(staticSvg, markup) {
  const exported = staticSvg.match(/id="loS-[^"]*"[^>]*>.*?<stop offset="1" stop-color="(#[0-9A-Fa-f]{6})"/);
  const recipe = markup.match(/id="loS-__K__".*?<stop offset="1" style="stop-color:color-mix\(in srgb,var\(--ki-c,currentColor\) ([\d.]+)%,#(fff|000)\)/);
  if (!exported || !recipe) return null;
  const p = +recipe[1] / 100;
  const other = recipe[2] === "fff" ? 255 : 0;
  return hex(rgb(exported[1]).map((v) => (v - other * (1 - p)) / p));
}

/** Resolves the CSS the package leaves in the markup (variables, color-mix, style=) into attributes. */
function resolve(svg, accent) {
  let s = svg
    .replaceAll("var(--ki-e,var(--ki-c,currentColor))", accent)
    .replaceAll("var(--ki-c,currentColor)", accent)
    .replaceAll("var(--ki-w,#fff)", "#FFFFFF")
    .replaceAll("currentColor", accent);
  // Any other variable takes its fallback (the package's defaults).
  for (let i = 0; i < 4; i++) s = s.replace(/var\(--[\w-]+,([^()]*?)\)/g, "$1");
  const full = (b) => (b.length === 4 ? "#" + [...b.slice(1)].map((c) => c + c).join("") : b);
  for (let i = 0; i < 4; i++)
    s = s
      .replace(/color-mix\(in srgb,\s*(#[0-9A-Fa-f]{6})\s+([\d.]+)%,\s*(#[0-9A-Fa-f]{3,6})\)/g, (_, a, p, b) => mix(a, +p / 100, full(b)))
      .replace(/color-mix\(in srgb,\s*(#[0-9A-Fa-f]{6}),\s*(#[0-9A-Fa-f]{3,6})\s+([\d.]+)%\)/g, (_, a, b, p) => mix(full(b), +p / 100, a));
  s = s.replace(/ style="([^"]*)"/g, (_, css) =>
    css
      .split(";")
      .filter(Boolean)
      .map((d) => {
        const [k, ...v] = d.split(":");
        return ` ${k.trim()}="${v.join(":").trim()}"`;
      })
      .join(""),
  );
  const left = s.match(/.{60}(var\(|color-mix).{80}/);
  if (left) throw new Error("unresolved CSS: " + left[0]);
  return s;
}

/** The frames of one icon's hover motion, as SVG strings. */
function frames(icon, accent, viewBox) {
  // Parsed as XML, so SVG keeps its case (linearGradient, stdDeviation) and its structure.
  const { DOMParser } = parseHTML("<!doctype html><html></html>");
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${icon.markup.replaceAll("__K__", "k")}</svg>`,
    "image/svg+xml",
  );
  const wrap = doc.documentElement;
  const nodes = {};
  for (const e of wrap.querySelectorAll("[data-n]")) nodes[e.getAttribute("data-n")] = e;
  const masks = [];
  for (const e of wrap.querySelectorAll("[mask]")) {
    const id = (e.getAttribute("mask").match(/url\(#([^)]+)\)/) || [])[1];
    const m = id && wrap.querySelector(`mask[id="${id}"] path`);
    if (m && m.getAttribute("d") === e.getAttribute("d")) masks.push([e, m]);
  }
  const pairs = [];
  for (const e of wrap.querySelectorAll("[data-under]")) {
    const o = wrap.querySelector(`[data-over="${e.getAttribute("data-under")}"]`);
    if (o) pairs.push([o, e]);
  }
  const from = icon.target(false, {});
  const to = icon.target(true, {});
  const out = [];
  for (let k = 0; k < FRAMES; k++) {
    const e = EASE(k / (FRAMES - 1));
    globalThis[PHASE] = { out: false, e };
    icon.draw(interp(from, to, e), nodes, {});
    globalThis[PHASE] = undefined;
    for (const [a, b] of masks) if (a.getAttribute("d")) b.setAttribute("d", a.getAttribute("d"));
    for (const [a, b] of pairs)
      for (const at of ["d", "transform"]) {
        const v = a.getAttribute(at);
        v === null ? b.removeAttribute(at) : b.setAttribute(at, v);
      }
    out.push(resolve(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="24" height="24" fill="none" overflow="visible">${wrap.innerHTML}</svg>`, accent));
  }
  return out;
}

const src = join(root, "docs/design/assets/kubai/light");
const names = readdirSync(src).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4));
const report = [];
// Frames go to <out>/light and <out>/dark (docs/design/assets/kubai-motion by default);
// scripts/icons.py copies them into the apps.
const outDir = process.argv[3] ?? join(root, "docs/design/assets/kubai-motion");
mkdirSync(join(outDir, "light"), { recursive: true });
mkdirSync(join(outDir, "dark"), { recursive: true });
for (const name of names) {
  const icon = (await imp(`icons/${name}.js`)).default;
  const staticSvg = readFileSync(join(src, `${name}.svg`), "utf8");
  const accent = accentOf(staticSvg, icon.markup);
  const viewBox = staticSvg.match(/viewBox="([^"]+)"/)[1];
  if (!accent || !icon.draw) {
    report.push(`${name}: still (${accent ? "no motion" : "no accent"})`);
    continue;
  }
  const light = frames(icon, accent, viewBox);
  const moved = light.some((f) => f !== light[0]);
  report.push(`${name}: ${accent}${moved ? "" : " (motion draws nothing)"}`);
  light.forEach((f, i) => {
    writeFileSync(join(outDir, "light", `${name}-${i}.svg`), f);
    writeFileSync(join(outDir, "dark", `${name}-${i}.svg`), f.replaceAll('fill="#fff"', `fill="${DARK_PAPER}"`).replaceAll('fill="#FFFFFF"', `fill="${DARK_PAPER}"`));
  });
}
console.log(report.join("\n"));
