"use client";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { keyOf, useMatchingElements } from "./anchors";
import { seeded } from "./crystals";
import { clamp, colorOf, greens, mix, rgba, type Rgb } from "./WinterTrees";

/* Fir, holly and berries for the "distant lights" effect,: a garland under
 * the landing page's navigation bar, a wreath on the corner of its promotional
 * window, and pine boughs with cones on the corner of the store's. Mounted by
 * DistantLights. Decoration only: no lights, no clicks, and nothing is redrawn
 * unless the width changes. */

type Point = [x: number, y: number];
/* A point of a stem: where, which way it runs, and how full its needles are. */
type Stem = [x: number, y: number, dir: number, own: number][];

/* The brushes every piece is painted with. `k` is the scale of the piece. */
function brushes(g: CanvasRenderingContext2D, css: CSSStyleDeclaration, k: number, dpr: number, rnd: () => number) {
  const green = greens(css);
  const hollyDark = colorOf(css, "--dl-holly-dark-rgb");
  const hollyLight = colorOf(css, "--dl-holly-light-rgb");
  const berryLight = colorOf(css, "--dl-berry-light-rgb");
  const berryMid = colorOf(css, "--dl-berry-rgb");
  const berryDark = colorOf(css, "--dl-berry-dark-rgb");
  const snowShade = colorOf(css, "--dl-snow-shade-rgb");
  const snow = colorOf(css, "--dl-snow-rgb");
  const snowLit = colorOf(css, "--dl-snow-lit-rgb");
  const bark = colorOf(css, "--dl-bark-light-rgb");
  const dusk = colorOf(css, "--dl-dusk-rgb");
  const coneDark = colorOf(css, "--dl-cone-dark-rgb");
  const coneMid = colorOf(css, "--dl-cone-rgb");
  const coneLight = colorOf(css, "--dl-cone-light-rgb");

  const shadow = (on: boolean) => {
    g.shadowColor = on ? rgba(dusk, 0.62) : "transparent";
    g.shadowBlur = 2 * k * dpr;
    g.shadowOffsetY = 0.8 * k * dpr;
  };

  /* Little heaps of snow: in shade below, lit above. */
  const heaps = (mounds: [x: number, y: number, r: number][], thick: number) => {
    const layers: [number, number, number, Rgb][] = [
      [0.4 * k, 0.8 * k, 1, snowShade],
      [0, -thick * 0.22, 0.86, snow],
      [-0.4 * k, -thick * 0.46, 0.5, snowLit],
    ];
    for (const [dx, dy, size, color] of layers) {
      g.fillStyle = rgba(color, 0.97);
      g.beginPath();
      for (const [x, y, r] of mounds) {
        g.moveTo(x + dx + r * size * 1.5, y + dy);
        g.ellipse(x + dx, y + dy, r * size * 1.5, r * size * 0.8, 0, 0, Math.PI * 2);
      }
      g.fill();
    }
  };

  /* Snow settled around these points, never quite on them. */
  const dusting = (points: Point[], r: number) =>
    heaps(points.map(([x, y]) => [x + (rnd() - 0.5) * r, y + (rnd() - 0.5) * r * 0.7, r * (0.5 + rnd() * 0.75)]), r);

  /* A spiny leaf, lit on its upper half, with a pale rib. */
  const leaf = (x: number, y: number, dir: number, L: number, light: number) => {
    const W = L * 0.34;
    const holly = (v: number) => rgba(mix(hollyDark, hollyLight, clamp(0, v, 1)));
    g.save();
    g.translate(x, y);
    g.rotate(dir);
    g.beginPath();
    g.moveTo(0, 0);
    let at = 0;
    for (const [u, v] of [[0.24, 1], [0.54, 1.08], [0.8, 0.72]]) {
      g.quadraticCurveTo(((at + u) / 2) * L, -W * 0.42, u * L, -W * v);
      at = u;
    }
    g.quadraticCurveTo(0.88 * L, -W * 0.3, L, 0);
    g.quadraticCurveTo(0.88 * L, W * 0.3, 0.8 * L, W * 0.72);
    for (const [u, v] of [[0.54, 1.08], [0.24, 1]]) {
      g.quadraticCurveTo(((at + u) / 2) * L, W * 0.42, u * L, W * v);
      at = u;
    }
    g.quadraticCurveTo(0.12 * L, W * 0.42, 0, 0);
    const fill = g.createLinearGradient(0, -W, 0, W);
    fill.addColorStop(0, holly(light + 0.22));
    fill.addColorStop(0.5, holly(light));
    fill.addColorStop(0.52, holly(light - 0.18));
    fill.addColorStop(1, holly(light - 0.3));
    shadow(true);
    g.fillStyle = fill;
    g.fill();
    shadow(false);
    g.strokeStyle = rgba(mix(hollyLight, snowLit, 0.55), 0.45);
    g.lineWidth = 0.6 * k;
    g.beginPath();
    g.moveTo(L * 0.06, 0);
    g.lineTo(L * 0.92, 0);
    g.stroke();
    g.restore();
  };

  const berry = (x: number, y: number, r: number) => {
    const fill = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    fill.addColorStop(0, rgba(berryLight));
    fill.addColorStop(0.45, rgba(berryMid));
    fill.addColorStop(1, rgba(berryDark));
    shadow(true);
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    shadow(false);
    g.fillStyle = rgba(snowLit, 0.75);
    g.beginPath();
    g.arc(x - r * 0.34, y - r * 0.4, r * 0.2, 0, Math.PI * 2);
    g.fill();
  };

  /* One flat fir bough: a bending stem, its side twigs shortening to the tip.
     `dust` is the share of its twigs with snow on them. */
  const bough = (x: number, y: number, dir: number, L: number, bend: number, light: number, dust = 0) => {
    const at = (u: number): Point => {
      const a = dir + bend * u * 0.5;
      return [x + Math.cos(a) * L * u, y + Math.sin(a) * L * u];
    };
    const stems: Stem[] = [];
    const pairs = Math.max(2, Math.round(L / (8.5 * k)));
    for (let i = 0; i < pairs; i++) {
      for (const side of [-1, 1]) {
        const u = (i + 0.35 + (side > 0 ? 0.4 : 0) + rnd() * 0.2) / (pairs + 0.6);
        const [sx, sy] = at(u);
        const out = dir + bend * u + side * (0.62 + rnd() * 0.22);
        const len = (L * 0.34 * (1 - u * 0.75) + 4 * k) * (0.8 + rnd() * 0.4);
        const n = Math.max(4, Math.round(len / (1.5 * k)));
        stems.push(
          Array.from({ length: n }, (_, j) => {
            const v = (j + 1) / n;
            const a = out - side * 0.25 * v;
            return [sx + Math.cos(a) * v * len, sy + Math.sin(a) * v * len, a, 1 - v * 0.35];
          })
        );
      }
    }
    const n = Math.max(6, Math.round(L / (1.5 * k)));
    const main: Stem = Array.from({ length: n + 1 }, (_, i) => [...at(i / n), dir + (bend * i) / n, 1 - (i / n) * 0.3]);
    stems.push(main);

    for (const [len, tone, width] of [[8.4, light - 0.38, 1.7], [7.8, light - 0.08, 1.15], [6.6, light + 0.2, 0.8]]) {
      g.strokeStyle = rgba(green(clamp(0, tone, 1)));
      g.lineWidth = width * k;
      g.beginPath();
      for (const stem of stems) {
        for (const [px, py, a, own] of stem) {
          for (const side of [-1, 1]) {
            const na = a + side * (0.5 + rnd() * 0.45);
            const l = len * k * own * (0.7 + rnd() * 0.45);
            g.moveTo(px, py);
            g.lineTo(px + Math.cos(na) * l, py + Math.sin(na) * l);
          }
        }
      }
      g.stroke();
    }
    g.strokeStyle = rgba(bark, 0.9);
    g.lineWidth = 1.1 * k;
    g.beginPath();
    g.moveTo(x, y);
    for (const [px, py] of main.slice(1, Math.round(n * 0.8))) g.lineTo(px, py);
    g.stroke();
    if (!dust) return;
    for (const stem of stems) {
      if (rnd() > dust) continue;
      const from = Math.floor(stem.length * (0.15 + rnd() * 0.3));
      const run = stem.slice(from, from + Math.round(stem.length * (0.3 + rnd() * 0.35)));
      dusting(run.filter((_, i) => i % 2 === 0).map(([px, py]) => [px, py - 1.6 * k]), (1.5 + rnd() * 0.8) * k);
    }
  };

  /* A pine cone hanging by its stalk, its scales overlapping like tiles. */
  const cone = (x: number, y: number, dir: number, L: number) => {
    const W = L * 0.31;
    g.save();
    g.translate(x, y);
    g.rotate(dir);
    shadow(true);
    g.fillStyle = rgba(coneDark);
    g.beginPath();
    g.ellipse(L * 0.5, 0, L * 0.5, W * 0.92, 0, 0, Math.PI * 2);
    g.fill();
    shadow(false);
    const rows = 8;
    for (let i = rows; i >= 0; i--) {
      const u = (i + 0.4) / (rows + 0.8);
      const half = W * Math.pow(Math.sin(Math.PI * (0.13 + u * 0.8)), 0.75);
      const count = i > rows - 2 ? 3 : 4;
      const odd = i % 2 === 1;
      for (let j = 0; j < count; j++) {
        // From one edge of the row to the other, every second row shifted.
        const v = ((j + (odd ? 0.5 : 0)) / (count - (odd ? 0 : 1))) * 2 - 1;
        const size = L * 0.105 * (1.15 - Math.abs(v) * 0.3);
        const lit = 0.62 - v * 0.3 + rnd() * 0.14;
        const fill = g.createLinearGradient(u * L - size, 0, u * L + size * 1.1, 0);
        fill.addColorStop(0, rgba(mix(coneDark, coneMid, lit)));
        fill.addColorStop(1, rgba(mix(coneMid, coneLight, lit)));
        g.fillStyle = fill;
        g.beginPath();
        g.ellipse(u * L, v * half, size, size * 0.92, 0, -Math.PI / 2, Math.PI / 2);
        g.lineTo(u * L - size * 0.9, v * half);
        g.fill();
      }
    }
    g.restore();
  };

  return { green, heaps, dusting, leaf, berry, bough, cone };
}

const HOLLY_FAN = [-1.25, 1.2, -0.45, 0.5];
const HOLLY_BERRIES: Point[] = [[-3.4, 0.5], [3.2, 0], [0, 5]];

/* The garland: uneven swags of fir, dark holly where it is pinned and a little
   between, and snow lying along its upper side. */
function drawGarland(canvas: HTMLCanvasElement, w: number, h: number, k: number) {
  const dpr = clamp(1, window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  g.lineCap = "round";
  g.lineJoin = "round";
  const rnd = seeded(58);
  const { green, heaps, leaf, berry } = brushes(g, getComputedStyle(canvas), k, dpr, rnd);

  // The line it hangs on, sampled every couple of pixels.
  const line: Point[] = [];
  const pins: number[] = [];
  let x0 = -40 * k - rnd() * 60 * k;
  let y0 = 11 * k;
  while (x0 < w + 30) {
    const span = (135 + rnd() * 135) * k;
    const y1 = (10 + rnd() * 4) * k;
    const sag = span * (0.085 + rnd() * 0.045);
    pins.push(line.length);
    const n = Math.round(span / 2);
    for (let i = 0; i < n; i++) {
      const u = i / n;
      line.push([x0 + span * u, y0 + (y1 - y0) * u + sag * 4 * u * (1 - u)]);
    }
    x0 += span;
    y0 = y1;
  }
  /* Needles point both ways along it. */
  const dirs = line.map((_, i) => {
    const a = line[Math.max(0, i - 2)];
    const b = line[Math.min(line.length - 1, i + 2)];
    return Math.atan2(b[1] - a[1], b[0] - a[0]) + (i % 2 ? Math.PI : 0);
  });

  // Fuller here, thinner there, never even.
  const shift = rnd() * 9;
  const fullness = (x: number) =>
    0.86 + 0.26 * Math.sin((x * 0.042) / k + shift) + 0.2 * Math.sin((x * 0.114) / k + shift * 2.3);
  const needles = (points: Point[], dir: (i: number) => number, len: number, tone: number, width: number) => {
    g.strokeStyle = rgba(green(tone));
    g.lineWidth = width * k;
    g.beginPath();
    points.forEach(([x, y], i) => {
      for (const side of [-1, 1]) {
        const a = dir(i) + side * (0.45 + rnd() * 0.75);
        const l = len * k * (0.5 + rnd() * 0.75) * fullness(x);
        g.moveTo(x, y);
        g.quadraticCurveTo(
          x + Math.cos(a) * l * 0.55,
          y + Math.sin(a) * l * 0.5,
          x + Math.cos(a) * l,
          y + Math.sin(a) * l + l * 0.14
        );
      }
    });
    g.stroke();
  };

  // Loose twigs off its underside, behind everything.
  for (let i = 6; i < line.length; i += Math.round(9 + rnd() * 16)) {
    const a = Math.PI / 2 + (rnd() - 0.5) * 1.7;
    const L = (rnd() < 0.28 ? 19 + rnd() * 8 : 8 + rnd() * 9) * k * (w <= 480 ? 0.8 : 1);
    const twig = Array.from({ length: 12 }, (_, s): Point => {
      const d = (L * (s + 1)) / 12;
      return [line[i][0] + Math.cos(a) * d, line[i][1] + Math.sin(a) * d];
    });
    needles(twig, () => a, 5.4, 0.1 + rnd() * 0.2, 1.1);
    needles(twig, () => a, 4.6, 0.36 + rnd() * 0.22, 0.8);
  }
  // The body, from its shadow outwards.
  const every = (n: number, from = 0) => line.filter((_, i) => i % n === from);
  needles(line, (i) => dirs[i], 11, 0.04, 1.8);
  needles(line, (i) => dirs[i], 10, 0.26, 1.2);
  needles(line, (i) => dirs[i], 8.6, 0.5, 0.9);
  needles(every(2, 1), (i) => dirs[i * 2 + 1], 7, 0.8, 0.7);

  // Snow in broken runs, then needle tips standing up through it.
  for (let i = 2; i < line.length; ) {
    const run = Math.round(9 + rnd() * 30);
    const thick = (2 + rnd() * 1.5) * k;
    heaps(
      line.slice(i, i + run + 1).map(([x, y], s) => [
        x + (rnd() - 0.5) * 2 * k,
        y - 4.4 * k + (rnd() - 0.5) * 1.5 * k,
        thick * Math.pow(Math.sin(Math.PI * (0.06 + (s / run) * 0.88)), 0.6) * (0.55 + rnd() * 0.75),
      ]),
      thick
    );
    i += run + Math.round(4 + rnd() * 15);
  }
  needles(every(5), (i) => dirs[i * 5], 8, 0.6, 0.75);

  const holly = (i: number, big: boolean) => {
    const [x, top] = line[Math.min(i, line.length - 1)];
    const y = top + 1.5 * k;
    const base = Math.PI / 2 + (rnd() - 0.5) * 0.5;
    const fan = big ? HOLLY_FAN : rnd() < 0.5 ? [-0.8, 0.7] : [-0.2, 1.1];
    for (const a of fan) {
      leaf(x, y, base + a + (rnd() - 0.5) * 0.3, (big ? 21 : 16.5) * k * (0.85 + rnd() * 0.3), 0.36 + rnd() * 0.22);
    }
    const spots: Point[] = big ? HOLLY_BERRIES : rnd() < 0.5 ? [[-1.8, 0], [2.4, 1.6]] : [[0, 1]];
    for (const [dx, dy] of spots) berry(x + dx * k, y + dy * k, (3.1 + rnd() * 0.6) * k);
    const r = (big ? 2.3 : 1.7) * k;
    heaps(
      Array.from({ length: big ? 9 : 6 }, () => [
        x + (rnd() - 0.5) * (big ? 15 : 9) * k,
        y - 4.6 * k + rnd() * 1.2 * k,
        r * (0.6 + rnd() * 0.6),
      ]),
      r
    );
  };
  pins.forEach((pin, n) => {
    const length = (pins[n + 1] ?? line.length) - pin;
    holly(Math.round(pin + length * (0.42 + rnd() * 0.2)), false);
    if (length > 100 * k) holly(Math.round(pin + length * (0.2 + rnd() * 0.08)), false);
    holly(pin, true);
  });
}

/* The wreath's canvas, and its centre in it, before scaling. */
const WREATH_SIZE = 120;
const WREATH_CENTER = 56;

/* The wreath: three rings of short boughs, snow on its upper half, and holly
   at its foot. */
function drawWreath(canvas: HTMLCanvasElement, k: number) {
  const dpr = clamp(1, window.devicePixelRatio || 1, 2);
  canvas.width = canvas.height = Math.round(WREATH_SIZE * k * dpr);
  const g = canvas.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  g.lineCap = "round";
  const rnd = seeded(97);
  const { heaps, leaf, berry, bough } = brushes(g, getComputedStyle(canvas), k, dpr, rnd);

  const c = WREATH_CENTER * k;
  const R = 27 * k;
  for (const [off, count, len, light] of [[4, 15, 19, 0.2], [-4, 13, 16, 0.3], [0, 16, 18, 0.5]]) {
    for (let i = 0; i < count; i++) {
      const t = ((i + rnd() * 0.5) / count) * Math.PI * 2;
      const r = R + off * k;
      const dir = t + Math.PI / 2 + (rnd() - 0.5) * 0.9;
      bough(c + Math.cos(t) * r, c + Math.sin(t) * r, dir, len * k, 0.5, light + rnd() * 0.12);
    }
  }
  const snowLine = R + 4 * k;
  for (let i = 0; i < 13; i++) {
    const t = -Math.PI * (0.1 + 0.8 * (i / 12));
    const r = (1.5 + rnd() * 1.3) * k;
    heaps(
      Array.from({ length: 4 }, () => [
        c + Math.cos(t) * snowLine + (rnd() - 0.5) * 9 * k,
        c + Math.sin(t) * snowLine + (rnd() - 0.5) * 3 * k,
        r * (0.5 + rnd() * 0.75),
      ]),
      r
    );
  }
  for (const t of [-2.2, -0.7, 0.35, 2.75]) berry(c + Math.cos(t) * R, c + Math.sin(t) * R, 2.9 * k);
  const foot = c + R + k;
  leaf(c, foot, Math.PI + 0.12, 25 * k, 0.72);
  leaf(c, foot, -0.12, 25 * k, 0.8);
  leaf(c, foot, Math.PI / 2 + 0.1, 17 * k, 0.66);
  for (const [dx, dy] of [[-3.8, -1], [3.8, -1.4], [0, 3.6]]) berry(c + dx * k, foot + dy * k, 3.9 * k);
}

/* The pine's canvas, and where the window's corner falls in it, before scaling. */
const PINE_WIDTH = 184;
const PINE_HEIGHT = 172;
const PINE_CORNER = 40;

type Circle = { x: number; y: number; r: number };

/* Snowy boughs spreading from the window's corner, along its top and down its
   side, with two cones and a few berries. `close` is the window's close button,
   left clear. */
function drawPine(canvas: HTMLCanvasElement, k: number, close: Circle | null) {
  const dpr = clamp(1, window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(PINE_WIDTH * k * dpr);
  canvas.height = Math.round(PINE_HEIGHT * k * dpr);
  const g = canvas.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  g.translate(PINE_CORNER * k, PINE_CORNER * k);
  g.lineCap = "round";
  const { dusting, berry, bough, cone } = brushes(g, getComputedStyle(canvas), k, dpr, seeded(97));

  const c = 4 * k;
  for (const [dir, len, bend, light, dust] of [
    [0.7, 62, 0, 0.2, 0.2],
    [-2.5, 26, 0, 0.25, 0.4],
    [1.86, 46, -0.3, 0.32, 0.4],
    [-0.34, 54, 0.4, 0.34, 0.5],
    [1.42, 108, 0.14, 0.46, 0.55],
    [0.08, 122, -0.1, 0.52, 0.65],
  ]) {
    bough(c, c, dir, len * k, bend, light, dust);
  }
  cone(c + 5 * k, c + k, 0.16, 29 * k);
  cone(c - 2 * k, c + 5 * k, 1.62, 31 * k);
  dusting(Array.from({ length: 7 }, (_, i): Point => [c + (9 + i * 2.6) * k, c - 5 * k]), 1.9 * k);
  dusting([[c - 7 * k, c + 13 * k], [c - 5 * k, c + 11 * k], [c - 8 * k, c + 17 * k]], 1.5 * k);
  for (const [dx, dy, r] of [[-5, -2, 3.8], [2.4, -5, 3.6], [1, 2.6, 4]]) berry(c + dx * k, c + dy * k, r * k);

  if (!close) return;
  // Any opaque paint: only its alpha counts here.
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = "black";
  g.beginPath();
  g.arc(close.x, close.y, close.r, 0, Math.PI * 2);
  g.fill();
}

/* Part of the hero, so it leaves with it rather than following the bar. */
function NavGarland({ hero }: { hero: HTMLElement }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const nav = hero.closest(".landing-wrapper")?.querySelector<HTMLElement>("#navbar");
    if (!canvas || !nav) return;
    let drawnFor = 0;
    let navHeight = 0;
    const place = () => {
      const w = hero.clientWidth;
      if (!w) return;
      const k = clamp(0.74, w / 1000, 1.2);
      const h = Math.ceil(80 * k);
      const redraw = w !== drawnFor;
      /* The bar shrinks once the page scrolls: the garland keeps to its full
         height, the one it has when the two are seen together. */
      navHeight = redraw ? nav.offsetHeight : Math.max(navHeight, nav.offsetHeight);
      canvas.style.top = `${navHeight - 6 * k}px`;
      if (!redraw) return;
      drawnFor = w;
      canvas.style.height = `${h}px`;
      drawGarland(canvas, w, h, k);
    };
    const ro = new ResizeObserver(place);
    ro.observe(hero);
    ro.observe(nav);
    place();
    return () => ro.disconnect();
  }, [hero]);

  return <canvas ref={ref} className="dl-winter dl-garland" aria-hidden="true" />;
}

/* Beside the window's card, not in it: the card clips what it holds. On the
   right, the corner across from the close button. */
function PromoWreath({ card }: { card: HTMLElement }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let drawnAt = 0;
    const place = () => {
      const w = card.offsetWidth;
      if (!w) return;
      const k = clamp(0.8, w / 440, 1);
      canvas.style.left = `${card.offsetLeft + w - (24 + WREATH_CENTER) * k}px`;
      canvas.style.top = `${card.offsetTop + (25 - WREATH_CENTER) * k}px`;
      if (k === drawnAt) return;
      drawnAt = k;
      canvas.style.width = canvas.style.height = `${WREATH_SIZE * k}px`;
      drawWreath(canvas, k);
    };
    const ro = new ResizeObserver(place);
    ro.observe(card);
    if (card.parentElement) ro.observe(card.parentElement);
    place();
    return () => ro.disconnect();
  }, [card]);

  return <canvas ref={ref} className="dl-winter dl-wreath" aria-hidden="true" />;
}

/* The store's window: on the left, spreading from behind the close button. */
function StorePine({ card }: { card: HTMLElement }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let drawnAt = 0;
    const place = () => {
      const w = card.offsetWidth;
      if (!w) return;
      const k = clamp(0.8, w / 440, 1);
      canvas.style.left = `${card.offsetLeft - PINE_CORNER * k}px`;
      canvas.style.top = `${card.offsetTop - PINE_CORNER * k}px`;
      if (k === drawnAt) return;
      drawnAt = k;
      canvas.style.width = `${PINE_WIDTH * k}px`;
      canvas.style.height = `${PINE_HEIGHT * k}px`;
      const close = card.querySelector<HTMLElement>(".promo-popup-close");
      const r = close ? close.offsetWidth / 2 : 0;
      drawPine(
        canvas,
        k,
        close && { x: card.clientLeft + close.offsetLeft + r, y: card.clientTop + close.offsetTop + r, r: r + 1.5 }
      );
    };
    const ro = new ResizeObserver(place);
    ro.observe(card);
    if (card.parentElement) ro.observe(card.parentElement);
    place();
    return () => ro.disconnect();
  }, [card]);

  return <canvas ref={ref} className="dl-winter dl-pine" aria-hidden="true" />;
}

const self = (el: HTMLElement) => el;

export function StoreGarland() {
  const cards = useMatchingElements(".st-root .promo-popup-card");
  return cards.map((card) => card.parentElement && createPortal(<StorePine card={card} />, card.parentElement, keyOf(card)));
}

export default function WinterGarland() {
  const heroes = useMatchingElements(".landing-wrapper #home", self);
  const cards = useMatchingElements(".landing-wrapper .promo-popup-card");
  return (
    <>
      {heroes.map((hero) => createPortal(<NavGarland hero={hero} />, hero, keyOf(hero)))}
      {cards.map((card) => card.parentElement && createPortal(<PromoWreath card={card} />, card.parentElement, keyOf(card)))}
    </>
  );
}
