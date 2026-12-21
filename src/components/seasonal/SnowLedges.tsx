"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keyOf, useMatchingElements } from "./anchors";
import { clamp, colorOf, rgba } from "./WinterTrees";

/* Snow settling along the top edge of the cards and the photographs, for the
 * "distant lights" effect. The falling itself is DistantLights': on every frame
 * it calls `measureLedges`, then `settle` for each plain flake that may land,
 * and a flake that lands here is gone from the air. The crystals never land.
 *
 * Each ledge is a small canvas inside the card, or beside the photograph, so it
 * scrolls and slides with it — drawn on the layer of falling snow it would
 * trail behind the card on a phone. It is redrawn only when a flake lands.
 * Nothing settles under reduced motion. */

/* The deepest the snow gets. The row of cards that slides sideways clips what
   rises more than 8px above it. */
const DEEPEST = 7;
const ABOVE = DEEPEST + 1;
/* How far round a rounded corner the snow holds, as a share of its radius. */
const HOLDS = 0.8;

type Shelf = {
  canvas: HTMLCanvasElement;
  w: number;
  drop: Float32Array; // how far the edge has curved down at each px across
  most: Float32Array; // the deepest the snow gets there
  depth: Float32Array;
  left: number; // where its edge is on the screen, as of this frame
  top: number;
  draw: () => void;
};

const onScreen = new Set<Shelf>();

export function measureLedges() {
  for (const l of onScreen) {
    const box = l.canvas.getBoundingClientRect();
    l.left = box.left;
    l.top = box.top + ABOVE;
  }
}

/** Whether a flake that fell from `from` to `to` came to rest on a ledge. */
export function settle(x: number, from: number, to: number, r: number): boolean {
  for (const l of onScreen) {
    const at = Math.round(x - l.left);
    if (at < 0 || at >= l.w || l.most[at] === 0) continue;
    const surface = l.top + l.drop[at] - l.depth[at];
    if (from >= surface || to < surface) continue;
    // A low mound, wider than the flake; the deeper the snow, the less it adds.
    const reach = 5 + r * 1.6;
    const rise = 0.5 + r * 0.22;
    for (let i = Math.max(0, Math.ceil(at - reach)); i <= Math.min(l.w - 1, at + reach); i++) {
      if (l.most[i] === 0) continue;
      const u = (i - at) / reach;
      l.depth[i] += rise * (1 - u * u) * Math.max(0, 1 - l.depth[i] / l.most[i]);
    }
    l.draw();
    return true;
  }
  return false;
}

function Ledge({ target, inside }: { target: HTMLElement; inside: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const css = getComputedStyle(canvas);
    const lit = rgba(colorOf(css, "--dl-snow-lit-rgb"));
    const shade = rgba(colorOf(css, "--dl-snow-shade-rgb"), 0.45);
    const phase = Math.random() * 100;

    const ledge: Shelf = {
      canvas,
      w: 0,
      drop: new Float32Array(),
      most: new Float32Array(),
      depth: new Float32Array(),
      left: 0,
      top: 0,
      draw: () => {
        const { w, drop, depth } = ledge;
        g.clearRect(0, 0, w, canvas.height);
        // The snow, then the shade in the lower part of it, against the edge.
        for (const [color, share] of [[lit, 1], [shade, 0.3]] as const) {
          g.fillStyle = color;
          g.beginPath();
          for (let x = 0; x < w; x++) g.lineTo(x + 0.5, ABOVE + drop[x] - depth[x] * share);
          // Down over the edge's own line, where there is snow to cover it.
          for (let x = w - 1; x >= 0; x--) g.lineTo(x + 0.5, ABOVE + drop[x] + Math.min(1, depth[x]));
          g.fill();
        }
      },
    };

    const place = () => {
      const w = target.offsetWidth;
      if (!w) return;
      // Inside a card, 0,0 is within its border.
      canvas.style.left = `${inside ? -target.clientLeft : target.offsetLeft}px`;
      canvas.style.top = `${(inside ? -target.clientTop : target.offsetTop) - ABOVE}px`;
      canvas.style.setProperty("--dl-middle", `${ABOVE + target.offsetHeight / 2}px`);
      if (w === ledge.w) return;

      const radius = clamp(0, parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0, w / 2);
      const old = ledge.depth;
      ledge.drop = new Float32Array(w);
      ledge.most = new Float32Array(w);
      ledge.depth = new Float32Array(w);
      for (let x = 0; x < w; x++) {
        const into = Math.max(0, radius - x - 0.5, x + 0.5 - (w - radius));
        const round = radius ? into / radius : 0;
        ledge.drop[x] = radius - Math.sqrt(radius * radius - into * into);
        // Uneven along its length, and thinning out round the corners.
        const uneven = 0.74 + 0.16 * Math.sin(x * 0.043 + phase) + 0.1 * Math.sin(x * 0.117 + phase * 2.3);
        ledge.most[x] = DEEPEST * uneven * Math.max(0, 1 - (round / HOLDS) ** 3);
        // A new width keeps the snow that has already settled.
        if (old.length) ledge.depth[x] = Math.min(ledge.most[x], old[Math.floor((x * old.length) / w)]);
      }
      ledge.w = w;
      const h = Math.ceil(ABOVE + radius * (1 - Math.sqrt(1 - HOLDS * HOLDS)) + 2);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      ledge.draw();
    };

    const size = new ResizeObserver(place);
    size.observe(target);
    if (target.parentElement) size.observe(target.parentElement);
    place();

    const seen = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) onScreen.add(ledge);
      else onScreen.delete(ledge);
    });
    seen.observe(canvas);

    /* The photographs drift as the page scrolls (useParallax writes `--py` on
       them): the snow takes the same step, in the same frame. */
    const follow = () => canvas.style.setProperty("--py", target.style.getPropertyValue("--py") || "0px");
    const drift = new MutationObserver(follow);
    if (!inside) {
      drift.observe(target, { attributes: true, attributeFilter: ["style"] });
      follow();
    }

    return () => {
      size.disconnect();
      seen.disconnect();
      drift.disconnect();
      onScreen.delete(ledge);
    };
  }, [target, inside]);

  return <canvas ref={ref} className="dl-winter dl-ledge" aria-hidden="true" />;
}

const self = (el: HTMLElement) => el;

/* Inside the cards; beside the photographs, which can hold nothing, and the
   store's card on the landing page, which clips what it holds. */
const INSIDE = ".landing-wrapper .membership-card, .landing-wrapper .testimonial-card, .st-root .st-card";
const BESIDE = ".landing-wrapper .coach-img, .landing-wrapper .trainer-image, .landing-wrapper .ssc-card";

function Ledges() {
  const cards = useMatchingElements(INSIDE, self);
  const others = useMatchingElements(BESIDE);
  return (
    <>
      {cards.map((el) => createPortal(<Ledge target={el} inside />, el, keyOf(el)))}
      {others.map((el) => el.parentElement && createPortal(<Ledge target={el} inside={false} />, el.parentElement, keyOf(el)))}
    </>
  );
}

export default function SnowLedges() {
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  return still ? null : <Ledges />;
}
