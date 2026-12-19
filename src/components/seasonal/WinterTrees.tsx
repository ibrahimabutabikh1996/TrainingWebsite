"use client";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { keyOf, useMatchingElements } from "./anchors";
import { seeded } from "./crystals";

/* Snow-laden firs for the "distant lights" effect: along the foot of the hero,
 * on top of the footer, and at the foot of the promotional window. Mounted by
 * DistantLights, never in the panels.
 *
 * Four trees are drawn once per visit and stamped many times: hazy rows behind,
 * a few placed by hand in front. Decoration only — it takes no clicks, and it
 * sways by CSS alone, so nothing is redrawn while the page is being used. */

export type Rgb = [number, number, number];

/* A colour of the effect, from the variables on `.dl-winter`. */
export const colorOf = (css: CSSStyleDeclaration, name: string) =>
  css.getPropertyValue(name).split(",").map(Number) as Rgb;
export const mix = (a: Rgb, b: Rgb, k: number) => a.map((v, i) => Math.round(v + (b[i] - v) * k)) as Rgb;
export const rgba = (c: Rgb, a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
export const clamp = (min: number, v: number, max: number) => Math.max(min, Math.min(max, v));

/* From the darkest needle (0) to the lightest (1). */
export function greens(css: CSSStyleDeclaration) {
  const dark = colorOf(css, "--dl-fir-dark-rgb");
  const mid = colorOf(css, "--dl-fir-rgb");
  const light = colorOf(css, "--dl-fir-light-rgb");
  return (v: number) => (v < 0.5 ? mix(dark, mid, v * 2) : mix(mid, light, (v - 0.5) * 2));
}

const TREE_W = 480;
const TREE_H = 720;

/* One fir, built the way one grows: whorls of drooping boughs all the way round
   the trunk, drawn back to front and from the foot up, lit from the upper left.
   Each bough carries its own needles and its own settled snow. */
function drawFir(seed: number, css: CSSStyleDeclaration) {
  const rnd = seeded(seed);
  const c = document.createElement("canvas");
  c.width = TREE_W;
  c.height = TREE_H;
  const g = c.getContext("2d");
  if (!g) return c;
  g.lineCap = "round";
  g.lineJoin = "round";

  const green = greens(css);
  const snowDeep = colorOf(css, "--dl-snow-deep-rgb");
  const snowShade = colorOf(css, "--dl-snow-shade-rgb");
  const snow = colorOf(css, "--dl-snow-rgb");
  const snowLit = colorOf(css, "--dl-snow-lit-rgb");
  const dusk = colorOf(css, "--dl-dusk-rgb");

  const cx = TREE_W / 2;
  const top = 26;
  const H = TREE_H - 70;
  const W = 176 * (0.92 + rnd() * 0.16);
  const lean = (rnd() - 0.5) * 10;

  // Trunk.
  const bark = g.createLinearGradient(cx - 9, 0, cx + 9, 0);
  bark.addColorStop(0, rgba(colorOf(css, "--dl-bark-light-rgb")));
  bark.addColorStop(1, rgba(colorOf(css, "--dl-bark-rgb")));
  g.fillStyle = bark;
  g.fillRect(cx - 8, top + H * 0.86, 16, H * 0.14 + 40);

  const tiers = 24;
  for (let i = tiers; i >= 1; i--) {
    const t = i / tiers;
    const ty = top + H * 0.9 * Math.pow(t, 1.04) + (rnd() - 0.5) * 5;
    const tx = cx + lean * (1 - t);
    const R = W * Math.pow(t, 0.82) * (0.8 + rnd() * 0.3);
    const count = Math.round(6 + t * 9);
    const turn = rnd() * Math.PI * 2;
    const boughs = Array.from({ length: count }, (_, j) => {
      const a = turn + ((j + (rnd() - 0.5) * 0.6) / count) * Math.PI * 2;
      return { x: Math.cos(a), z: Math.sin(a), L: R * (0.7 + rnd() * 0.45) };
    }).sort((p, q) => p.z - q.z);

    for (const { x, z, L } of boughs) {
      const front = (z + 1) / 2;
      const ex = tx + x * L;
      const ey = ty + L * 0.3 + z * L * 0.24;
      const mx = tx + x * L * 0.56;
      const my = ty + L * 0.07 + z * L * 0.12;
      const at = (u: number) => {
        const v = 1 - u;
        return [v * v * tx + 2 * u * v * mx + u * u * ex, v * v * ty + 2 * u * v * my + u * u * ey];
      };
      const lit = clamp(0, 0.2 + front * 0.34 - x * 0.2 + (rnd() - 0.5) * 0.16, 1);
      const span = Math.hypot(ex - tx, ey - ty);
      const steps = Math.max(5, Math.round(span / 2.6));
      const reach = 7 + t * 13;

      /* Needles: twigs swept forward and down off the stem, in two passes, the
         under side darker than the upper one. */
      for (const upper of [false, true]) {
        g.strokeStyle = rgba(green(Math.max(0, lit - (upper ? 0 : 0.22))));
        g.lineWidth = upper ? 1.25 : 1.9;
        g.beginPath();
        for (let s = 1; s <= steps; s++) {
          const u = s / steps;
          const [px, py] = at(u);
          const [qx, qy] = at(Math.min(1, u + 0.04));
          const dir = u > 0.96 ? Math.atan2(ey - my, ex - mx) : Math.atan2(qy - py, qx - px);
          const len = reach * (1 - u * 0.5) * (0.75 + rnd() * 0.5) * (upper ? 0.8 : 1);
          for (const side of [-1, 1]) {
            const a = dir + side * (0.75 + rnd() * 0.35);
            g.moveTo(px, py);
            g.quadraticCurveTo(
              px + Math.cos(a) * len * 0.6,
              py + Math.sin(a) * len * 0.5,
              px + Math.cos(a) * len,
              py + Math.sin(a) * len * 0.62 + len * (upper ? 0.2 : 0.42)
            );
          }
        }
        g.stroke();
      }

      /* Settled snow: a run of soft mounds along the top of the bough, in shade
         below and lit above, thin towards the trunk and gone at the tip. */
      if (rnd() < 0.24) continue;
      const from = 0.3 + rnd() * 0.3;
      const to = 0.8 + rnd() * 0.18;
      const dots = Math.max(4, Math.round((span * (to - from)) / 2));
      const thick = (1.7 + t * 3.1) * (0.6 + rnd() * 0.8);
      // A bough coming towards us shows its flat top: the snow spreads wide.
      const flat = 1.2 + Math.max(0, z) * (1 - Math.abs(x)) * 2.6;
      const mounds = Array.from({ length: dots + 1 }, (_, s) => {
        const k = s / dots;
        const [px, py] = at(from + (to - from) * k);
        const r = thick * Math.pow(Math.sin(Math.PI * (0.08 + k * 0.84)), 0.6) * (0.45 + rnd() * 0.85);
        return [px + (rnd() - 0.5) * thick * flat * 1.5, py + (rnd() - 0.5) * thick * 0.9, r];
      });
      const pile = (dx: number, dy: number, size: number, color: Rgb) => {
        g.fillStyle = rgba(color);
        g.beginPath();
        for (const [px, py, r] of mounds) {
          const rx = r * size * flat;
          g.moveTo(px + dx + rx, py + dy);
          g.ellipse(px + dx, py + dy, rx, r * size * 0.72, 0, 0, Math.PI * 2);
        }
        g.fill();
      };
      const bright = clamp(0, 0.3 + front * 0.5 - x * 0.22, 1);
      pile(0.6, 0.8, 1, mix(snowDeep, snowShade, bright));
      pile(-0.2, -thick * 0.28, 0.82, mix(snowShade, snow, bright));
      if (front > 0.3) pile(-0.8, -thick * 0.5, 0.46, mix(snow, snowLit, bright));

      // A few needles stand up through it.
      g.strokeStyle = rgba(green(lit));
      g.lineWidth = 1.1;
      g.beginPath();
      for (let s = 2; s <= steps; s += 2) {
        if (rnd() < 0.45) continue;
        const [px, py] = at(s / steps);
        for (const side of [-1, 1]) {
          const len = reach * (0.45 + rnd() * 0.4);
          g.moveTo(px, py);
          g.lineTo(px + (x * 0.6 + side * 0.7) * len, py + len * (0.3 + rnd() * 0.4));
        }
      }
      g.stroke();
    }
  }

  // The leader, with a cap of snow.
  for (const [color, width, below] of [[green(0.6), 2.4, 24], [snow, 2.2, 8]] as const) {
    g.strokeStyle = rgba(color);
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(cx + lean, top + below);
    g.lineTo(cx + lean, top - 3);
    g.stroke();
  }

  // The whole tree turning away from the light, and darker at its foot.
  g.globalCompositeOperation = "source-atop";
  const side = g.createLinearGradient(cx - W, 0, cx + W, 0);
  side.addColorStop(0, rgba(snowShade, 0.06));
  side.addColorStop(0.45, rgba(dusk, 0.05));
  side.addColorStop(1, rgba(dusk, 0.5));
  g.fillStyle = side;
  g.fillRect(0, 0, TREE_W, TREE_H);
  const foot = g.createLinearGradient(0, top + H * 0.55, 0, TREE_H);
  foot.addColorStop(0, rgba(dusk, 0));
  foot.addColorStop(1, rgba(dusk, 0.6));
  g.fillStyle = foot;
  g.fillRect(0, 0, TREE_W, TREE_H);
  return c;
}

/* The same tree through cold air: smaller on the page, so kept smaller here
   too, and washed towards the page's own blue. */
function misted(tree: HTMLCanvasElement, haze: string) {
  const c = document.createElement("canvas");
  c.width = tree.width / 2;
  c.height = tree.height / 2;
  const g = c.getContext("2d");
  if (!g) return c;
  g.imageSmoothingQuality = "high";
  g.drawImage(tree, 0, 0, c.width, c.height);
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = haze;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

type Trees = { near: HTMLCanvasElement[]; mid: HTMLCanvasElement[]; far: HTMLCanvasElement[] };

/* Drawn one at a time with a pause between, so the page never waits for all
   four, and kept for the whole visit. */
let trees: Promise<Trees> | null = null;
async function growTrees(css: CSSStyleDeclaration): Promise<Trees> {
  const near: HTMLCanvasElement[] = [];
  for (const seed of [101, 222, 343, 464]) {
    await new Promise((resolve) => setTimeout(resolve));
    near.push(drawFir(seed, css));
  }
  const haze = colorOf(css, "--dl-haze-rgb");
  return {
    near,
    mid: near.map((t) => misted(t, rgba(haze, 0.46))),
    far: near.map((t) => misted(t, rgba(haze, 0.76))),
  };
}

type Place = "hero" | "footer" | "promo";
type Stand = {
  seed: number;
  /* The tallest tree, for a given width of the place. */
  height: (w: number) => number;
  /* How near the middle the hazy rows reach: 0 is all the way across. */
  farFrom: number;
  midFrom: number;
  /* Against 1 on the left. In the hero the words are on the right. */
  rightSide: number;
  /* Where the feet start to dissolve, where they are gone, and how far. */
  fade: [number, number, number];
  /* The near trees, placed by hand: distance in from the side, then height,
     both as a share of the tallest. */
  left: [number, number][];
  right: [number, number][];
};

const STANDS: Record<Place, Stand> = {
  hero: {
    seed: 19,
    height: (w) => clamp(165, w * 0.27, 370),
    farFrom: 0,
    midFrom: 0.22,
    rightSide: 0.8,
    fade: [0.62, 0.97, 1],
    left: [[0.56, 0.5], [0.3, 0.74], [0.02, 1]],
    right: [[0.5, 0.4], [0.27, 0.56], [0, 0.76]],
  },
  footer: {
    seed: 77,
    height: (w) => clamp(96, w * 0.14, 180),
    farFrom: 0.14,
    midFrom: 0.34,
    rightSide: 1,
    fade: [0.8, 1, 0.35],
    left: [[0.98, 0.52], [0.6, 0.74], [0.16, 1]],
    right: [[0.9, 0.5], [0.52, 0.7], [0.12, 0.9]],
  },
  promo: {
    seed: 41,
    height: (w) => clamp(150, w * 0.52, 240),
    farFrom: 0.3,
    midFrom: 0.5,
    rightSide: 1,
    fade: [0.62, 0.97, 1],
    left: [[0.36, 0.5], [0.05, 1]],
    right: [[0.34, 0.44], [0.04, 0.86]],
  },
};

function drawStand(stand: Stand, back: HTMLCanvasElement, front: HTMLCanvasElement, w: number, { near, mid, far }: Trees) {
  const h = stand.height(w);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rnd = seeded(stand.seed);

  for (const canvas of [back, front]) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.imageSmoothingQuality = "high";
    const stamp = (set: HTMLCanvasElement[], x: number, size: number) => {
      const width = (size * TREE_W) / TREE_H;
      g.drawImage(set[Math.floor(rnd() * set.length)], x - width / 2, h - size * 0.965, width, size);
    };

    if (canvas === back) {
      // Tall at the sides, low in the middle.
      const tallness = (u: number) => Math.pow(Math.abs(2 * u - 1), 1.4) * (u > 0.5 ? stand.rightSide : 1);
      for (const [set, step, rise, from] of [[far, 0.15 * h, 0.42, stand.farFrom], [mid, 0.25 * h, 0.56, stand.midFrom]] as const) {
        for (let x = -step; x < w + step; x += step * (0.6 + rnd() * 0.8)) {
          const tall = tallness(clamp(0, x / w, 1));
          if (tall >= from) stamp(set, x, h * (0.2 + tall * rise) * (0.74 + rnd() * 0.42));
        }
      }
    } else {
      for (const [x, size] of stand.left) stamp(near, x * h, size * h);
      for (const [x, size] of stand.right) stamp(near, w - x * h, size * h);
    }

    // The feet dissolve into the page. Only the alpha counts here.
    const [start, end, depth] = stand.fade;
    const fade = g.createLinearGradient(0, h * start, 0, h);
    fade.addColorStop(0, "transparent");
    fade.addColorStop(end, `rgb(0 0 0 / ${depth})`);
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = fade;
    g.fillRect(0, h * start, w, h * (1 - start));
  }
}

function TreeLine({ host, place }: { host: HTMLElement; place: Place }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLCanvasElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    const back = backRef.current;
    const front = frontRef.current;
    if (!box || !back || !front) return;
    let alive = true;
    let ro: ResizeObserver | null = null;
    trees ??= growTrees(getComputedStyle(box));
    void trees.then((grown) => {
      if (!alive) return;
      let drawnFor = 0;
      // The height follows the width alone, so nothing else redraws them.
      const draw = () => {
        const w = host.clientWidth;
        if (!w || w === drawnFor) return;
        drawnFor = w;
        box.style.height = `${STANDS[place].height(w)}px`;
        drawStand(STANDS[place], back, front, w, grown);
      };
      ro = new ResizeObserver(draw);
      ro.observe(host);
      draw();
      box.classList.add("is-drawn");
    });
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [host, place]);

  return (
    <div ref={boxRef} className={`dl-winter dl-trees is-${place}`} aria-hidden="true">
      <canvas ref={backRef} className="dl-trees-back" />
      <canvas ref={frontRef} className="dl-trees-front" />
    </div>
  );
}

const self = (el: HTMLElement) => el;

function TreesIn({ selector, place }: { selector: string; place: Place }) {
  const hosts = useMatchingElements(selector, self);
  return hosts.map((host) => createPortal(<TreeLine host={host} place={place} />, host, keyOf(host)));
}

export default function WinterTrees({ landing }: { landing: boolean }) {
  if (!landing) return <TreesIn selector=".st-root .st-footer" place="footer" />;
  return (
    <>
      <TreesIn selector=".landing-wrapper #home" place="hero" />
      <TreesIn selector=".landing-wrapper footer" place="footer" />
      <TreesIn selector=".landing-wrapper .promo-popup-content" place="promo" />
    </>
  );
}
