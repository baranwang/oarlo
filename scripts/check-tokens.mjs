#!/usr/bin/env node
// Every size in the apps' TSX is a token on the 4-point grid (docs/design/README.md, Tokens):
// Tailwind's spacing steps (1 step = 4: h-1 is 4, h-2 is 8), the type, radius and color tokens
// of nsh.json. This fails on what isn't: an arbitrary length (`p-[13px]`, `text-[11px]`), a
// half step (`gap-1.5` is 6), a fixed line height (`leading-[18px]`; the type tokens carry theirs).
//
// Usage: node scripts/check-tokens.mjs [dir …]   (default: desktop and app)
import fs from "node:fs";
import path from "node:path";

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ["desktop", "app"];
const LENGTH = "(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|h|w|size|min-h|min-w|max-h|max-w|top|left|right|bottom|inset|inset-x|inset-y|space-x|space-y|rounded(?:-[trbl]{1,2})?|border(?:-[trbl])?|text|leading|tracking|translate-x|translate-y)";
const RULES = [
  [new RegExp(`(?<![\\w-])-?(?:[a-z-]+:)*${LENGTH}-\\[[^\\]]*\\d[^\\]]*\\]`, "g"), "an arbitrary length: use a spacing step or a token"],
  [new RegExp(`(?<![\\w-])-?(?:[a-z-]+:)*${LENGTH}-\\d+\\.5(?![\\w.])`, "g"), "a half step (2, 6, 10, 14 …): use a whole step"],
  [/(?<![\w-])(?:[a-z-]+:)*leading-(?:\d+|\[[^\]]*\])(?![\w.])/g, "a fixed line height: the type tokens (text-body …) carry theirs"],
];
const files = dirs.flatMap((d) => {
  const out = [];
  const walk = (p) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "test") continue;
      const f = path.join(p, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.tsx?$/.test(e.name)) out.push(f);
    }
  };
  walk(path.join(root, d));
  return out;
});
let bad = 0;
for (const f of files) {
  fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    // Only class strings: quoted or template text, not code such as `xs[i]`.
    for (const [re, why] of RULES)
      for (const m of line.matchAll(re)) {
        const before = line.slice(0, m.index);
        if (!/["'`][^"'`]*$/.test(before)) continue;
        console.log(`${path.relative(root, f)}:${i + 1}: ${m[0]}: ${why}`);
        bad++;
      }
  });
}
if (bad) {
  console.log(`${bad} sizes off the token grid`);
  process.exit(1);
}
console.log(`${files.length} files: every size is a token`);
