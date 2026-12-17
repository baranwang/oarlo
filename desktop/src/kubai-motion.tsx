// Plays a Kubai icon's hover motion natively: its drawing (kubai-motion.json, from
// scripts/kubai-canvas.mjs) on a canvas whose moving numbers are tracks over one animated value,
// 0 at rest, 1 hovered, 2 at rest again. The platform moves the value on its frame clock; no
// JavaScript runs while an icon moves. Kubai's timing: 460 ms on bezier(.22, 1, .36, 1).
// The desktop plays it while the pointer is over the control; the phone once per tap (KubaiTaps).
// The phone app's copy is written by scripts/icons.py: edit desktop/src/kubai-motion.tsx.
import { AnimatedValue, Canvas, cleanup, colorScheme, context, effect, reduceMotion, signal, untracked } from "nsh";
import type { Accessor, AnimatedNode, CanvasGradient, CanvasNumber, CanvasRenderingContext2D } from "nsh";
import DATA from "./kubai-motion.json";

type Num = number | [number];
type Paint = { c: number } | ["lin" | "rad", "user" | "box", Num[], [Num, { c: number }, Num][]] | ["boxed", Paint, Num[]];
type Cmd = [string, ...any[]];
type Template = { U: number[]; tracks: number[][]; cmds: Cmd[]; rest: boolean; vis?: [number[], number[]] };
type Icon = { palette: [string, string][]; templates: Template[] };
const ICONS = DATA as unknown as Record<string, Icon>;

export const moves = (name: string) => name in ICONS;

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const DURATION = 460;
// The icons' artboard, as the design's exports frame them: viewBox -2.5 -5.5 36 36.
const BOX = { x: -2.5, y: -5.5, side: 36 };

const LIFT = 200; // scripts/kubai-canvas.mjs
const rgba = (hex: string, a: number) => (a >= 1 ? hex : `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`);

/**
 * A control's tap count, for the icons inside it: a phone control (a row, a card) provides it and
 * counts its taps, and each change plays the icons once, to the hover pose and back, as Kubai's
 * runtime plays them on touch screens.
 */
export const KubaiTaps = context<Accessor<number> | null>(null);

/** One Kubai icon, `size` square; `hover` plays the motion forward and back. `at` holds it at one point of the motion (tests). */
export function KubaiMotion(props: { name: string; size: number; hover?: boolean; at?: number }) {
  const icon = ICONS[props.name];
  // The animated value exists from the first hover on; until then the icon draws its rest pose.
  const live = signal(false);
  let p: AnimatedValue | undefined;
  let turn = 0;
  const start = () => {
    if (!p) {
      p = new AnimatedValue(0);
      live.set(true);
    }
  };
  // A tap: on to the hover pose (from where the motion is) and back to rest.
  const once = async () => {
    const me = ++turn;
    const v = p!;
    let u = (await v.stop()).value;
    if (me !== turn) return;
    if (u >= 2) u = 0;
    else if (u > 1) u = 2 - u;
    v.set(u);
    if (!(await v.timing(1, { duration: DURATION * (1 - u), easing: EASE })).finished || me !== turn) return;
    if ((await v.timing(2, { duration: DURATION, easing: EASE })).finished && me === turn) v.set(0);
  };
  const play = async (hover: boolean) => {
    const me = ++turn;
    const v = p!;
    let u = (await v.stop()).value;
    if (me !== turn) return;
    if (hover) {
      if (u >= 2) u = 0;
      else if (u > 1) u = 2 - u; // turning back on the way out: the same pose on the way in
      if (u >= 1) return;
      v.set(u);
      await v.timing(1, { duration: DURATION * (1 - u), easing: EASE });
    } else {
      if (u <= 0 || u >= 2) return;
      if (u < 1) u = 2 - u;
      v.set(u);
      const { finished } = await v.timing(2, { duration: DURATION * (2 - u), easing: EASE });
      if (finished && me === turn) v.set(0);
    }
  };
  effect(() => {
    if (props.at !== undefined) return;
    const hover = !!props.hover && !reduceMotion();
    if (hover) start();
    if (p) void play(hover);
  });
  const taps = KubaiTaps();
  if (taps) {
    const seen = untracked(taps);
    effect(() => {
      if (taps() === seen || props.at !== undefined || untracked(reduceMotion)) return;
      start();
      void once();
    });
  }
  cleanup(() => void p?.stop());

  const draw = (cx: CanvasRenderingContext2D) => {
    const dark = colorScheme() === "dark" ? 1 : 0;
    const animated = live() && p;
    const s = props.size / BOX.side;
    cx.scale(s, s);
    cx.translate(-BOX.x, -BOX.y);
    for (const t of icon.templates) {
      // A track's point at u, for a held pose and for numbers the canvas cannot animate (gradients).
      const at = (xs: number[], ys: number[], u: number) => {
        if (u <= xs[0]) return ys[0];
        for (let i = 1; i < xs.length; i++) if (u <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (u - xs[i - 1])) / (xs[i] - xs[i - 1] || 1);
        return ys[ys.length - 1];
      };
      const held = props.at ?? 0;
      const sample = (track: number[], u: number) => at(t.U, track, u);
      if (!animated && t.vis && at(t.vis[0], t.vis[1], held) < 0.5) continue;
      const nodes = new Map<number, AnimatedNode>();
      const n = (v: Num): CanvasNumber => {
        if (typeof v === "number") return v;
        if (!animated) return sample(t.tracks[v[0]], held);
        let node = nodes.get(v[0]);
        if (!node) nodes.set(v[0], (node = p!.interpolate({ inputRange: t.U, outputRange: t.tracks[v[0]] })));
        return node;
      };
      const still = (v: Num) => (typeof v === "number" ? v : sample(t.tracks[v[0]], held));
      const visible = animated && t.vis ? p!.interpolate({ inputRange: t.vis[0], outputRange: t.vis[1] }) : 1;
      const alpha = (a: Num): CanvasNumber => (visible === 1 ? n(a) : typeof a === "number" ? (visible as AnimatedNode).mul(a) : (visible as AnimatedNode).mul(n(a) as AnimatedNode));
      const color = (c: { c: number }) => icon.palette[c.c][dark];
      const gradient = (g: Paint, box?: number[]): string | CanvasGradient => {
        if ("c" in g) return color(g);
        if (g[0] === "boxed") return gradient(g[1], g[2].map(still));
        const [kind, units, coords, stops] = g as Exclude<Paint, { c: number } | ["boxed", Paint, Num[]]>;
        let k = coords.map(still);
        // A stroke's box gradient in user space (canvas gradients hold still numbers).
        if (units === "box" && box) k = kind === "lin" ? [box[0] + k[0] * box[2], box[1] + k[1] * box[3], box[0] + k[2] * box[2], box[1] + k[3] * box[3]] : [box[0] + k[0] * box[2], box[1] + k[1] * box[3], k[2] * Math.max(box[2], box[3]), box[0] + k[3] * box[2], box[1] + k[4] * box[3]];
        const gr = kind === "lin" ? cx.createLinearGradient(k[0], k[1], k[2], k[3]) : cx.createRadialGradient(k[3], k[4], 0, k[0], k[1], k[2]);
        for (const [o, c, a] of stops) gr.addColorStop(still(o), rgba(color(c), still(a)));
        return gr;
      };
      const rad = (v: Num): CanvasNumber => {
        const d = n(v);
        return typeof d === "number" ? (d * Math.PI) / 180 : d.mul(Math.PI / 180);
      };
      for (const c of t.cmds) {
        switch (c[0]) {
          case "S": cx.save(); break;
          case "R": cx.restore(); break;
          case "B": cx.beginPath(); break;
          case "tr": cx.translate(n(c[1]), n(c[2])); break;
          case "sc": cx.scale(n(c[1]), n(c[2])); break;
          case "ro": cx.rotate(rad(c[1])); break;
          case "mx": cx.transform(n(c[1]), n(c[2]), n(c[3]), n(c[4]), n(c[5]), n(c[6])); break;
          case "P":
          case "p": {
            if (c[0] === "P") cx.beginPath();
            for (let i = 1; i < c.length; ) {
              const op = c[i++];
              if (op === "M") cx.moveTo(n(c[i++]), n(c[i++]));
              else if (op === "L") cx.lineTo(n(c[i++]), n(c[i++]));
              else if (op === "Q") cx.quadraticCurveTo(n(c[i++]), n(c[i++]), n(c[i++]), n(c[i++]));
              else if (op === "C") cx.bezierCurveTo(n(c[i++]), n(c[i++]), n(c[i++]), n(c[i++]), n(c[i++]), n(c[i++]));
              else cx.closePath();
            }
            break;
          }
          case "K": cx.clip(c[1]); break;
          case "F": {
            const [, paint, rule, a, ...box] = c as [string, Paint, "nonzero" | "evenodd", Num, ...Num[]];
            cx.globalAlpha = alpha(a);
            if (box.length) {
              // objectBoundingBox: the gradient in the shape's box, which moves with it.
              cx.save();
              cx.transform(n(box[2]), 0, 0, n(box[3]), n(box[0]), n(box[1]));
              cx.fillStyle = gradient(paint);
              cx.fill(rule);
              cx.restore();
            } else {
              cx.fillStyle = gradient(paint);
              cx.fill(rule);
            }
            cx.globalAlpha = 1;
            break;
          }
          case "T": {
            const [, paint, w, cap, join, a, dash, off] = c as [string, Paint, Num, "butt" | "round" | "square", "miter" | "round" | "bevel", Num, Num[], Num];
            cx.globalAlpha = alpha(a);
            cx.strokeStyle = gradient(paint);
            cx.lineWidth = n(w);
            cx.lineCap = cap;
            cx.lineJoin = join;
            cx.setLineDash(dash.map(still));
            cx.lineDashOffset = n(off);
            cx.stroke();
            cx.setLineDash([]);
            cx.globalAlpha = 1;
            break;
          }
          case "H": {
            // Kubai's drop shadow (2 down, a Gaussian of deviation 2, 21%), cast by the layer's
            // silhouette, built LIFT units above the icon so only its shadow lands here.
            cx.shadowColor = rgba(color(c[1]), 0.21);
            cx.shadowBlur = 4 * s;
            cx.shadowOffsetY = (2 + LIFT) * s;
            cx.fillStyle = "#000";
            cx.globalAlpha = visible === 1 ? 1 : visible;
            cx.fill();
            cx.restore();
            break;
          }
        }
      }
    }
  };
  return <Canvas draw={draw} style={{ width: props.size, height: props.size }} />;
}
