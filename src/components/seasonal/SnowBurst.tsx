"use client";
import { useEffect } from "react";
import { snowflakePath } from "./crystals";
import { clamp, colorOf, rgba } from "./WinterTrees";

/* Snow thrown off a button when it is pressed, for the "distant lights" effect.
 * One listener for the whole page and no change to any button. The canvas
 * exists only while there is snow in the air. Mounted by DistantLights outside
 * the panels; nothing is thrown under reduced motion. */

/* Every button, and the links drawn as one. */
const PRESSABLE = [
  "button",
  '[role="button"]',
  'input[type="submit"]',
  'a[class*="btn"]',
  "a.promo-popup-cta",
  "a.nav-cta",
  "a.hero-scroll-cue",
  "#navbar .nav-links a",
  "a.st-header-main",
  "a.st-stage-shop",
].join(", ");

/* Presses in quick succession add up to this many bits and no more. */
const MOST_BITS = 320;

type Bit = {
  kind: "speck" | "crystal" | "powder";
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number; // its angle
  spin: number;
  drag: number; // how fast the air stops it
  age: number;
  life: number;
  alpha: number;
};

const between = (min: number, max: number) => min + Math.random() * (max - min);

function throwFrom(box: DOMRect, px: number, py: number): Bit[] {
  const bits: Bit[] = [];
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const count = Math.round(clamp(46, 40 + box.width * 0.16, 92));
  for (let i = 0; i < count; i++) {
    // Half from under the finger, half shaken off the button's own edge.
    const struck = i % 2 === 0;
    const crystal = i % 7 === 1;
    const a = between(0, Math.PI * 2);
    const x = struck ? px + Math.cos(a) * 6 : between(box.left, box.right);
    const y = struck ? py + Math.sin(a) * 6 : Math.random() < 0.72 ? box.top : box.bottom;
    const dir = struck ? a : Math.atan2(y - cy, (x - cx) * 0.7) + between(-0.35, 0.35);
    const speed = struck ? between(120, 500) : between(70, 260);
    bits.push({
      kind: crystal ? "crystal" : "speck",
      x,
      y,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed - between(70, 140),
      r: crystal ? between(5, 9) : 1.2 + Math.random() ** 1.7 * 3.6,
      a,
      spin: between(-2.5, 2.5),
      drag: crystal ? 3.4 : between(2.2, 3.6),
      age: 0,
      life: between(0.75, 1.4),
      alpha: between(0.75, 1),
    });
  }
  // A breath of powder where it was struck.
  for (let i = 0; i < 9; i++) {
    const a = between(0, Math.PI * 2);
    bits.push({
      kind: "powder",
      x: px + between(-0.25, 0.25) * box.width,
      y: py + between(-0.25, 0.25) * box.height,
      vx: Math.cos(a) * 70,
      vy: Math.sin(a) * 34 - 40,
      r: between(13, 26),
      a,
      spin: 0,
      drag: 4,
      age: 0,
      life: between(0.5, 0.75),
      alpha: 0.3,
    });
  }
  return bits;
}

export default function SnowBurst() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const crystal = new Path2D(snowflakePath(23));
    let bits: Bit[] = [];
    let canvas: HTMLCanvasElement | null = null;
    let raf = 0;

    const clear = () => {
      cancelAnimationFrame(raf);
      canvas?.remove();
      canvas = null;
      bits = [];
    };

    const open = () => {
      const c = document.createElement("canvas");
      c.className = "dl-winter dl-burst";
      c.setAttribute("aria-hidden", "true");
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      c.width = Math.round(window.innerWidth * dpr);
      c.height = Math.round(window.innerHeight * dpr);
      const g = c.getContext("2d");
      if (!g) return;
      document.body.append(c);
      canvas = c;
      const snow = colorOf(getComputedStyle(c), "--dl-snow-lit-rgb");
      g.scale(dpr, dpr);
      g.fillStyle = g.strokeStyle = rgba(snow);
      g.lineCap = "round";
      g.lineWidth = 0.16;

      let last = performance.now();
      const step = (now: number) => {
        const dt = clamp(0, (now - last) / 1000, 0.034);
        last = now;
        g.clearRect(0, 0, window.innerWidth, window.innerHeight);
        bits = bits.filter((b) => (b.age += dt) < b.life);
        for (const b of bits) {
          // Light stuff: thrown hard, stopped by the air, then drifting down.
          const slowed = Math.exp(-b.drag * dt);
          b.vx *= slowed;
          b.vy = b.vy * slowed + (b.kind === "powder" ? 20 : 330) * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.a += b.spin * dt;
          const left = 1 - b.age / b.life;
          g.save();
          g.translate(b.x, b.y);
          g.globalAlpha = b.alpha * (b.kind === "powder" ? left : Math.min(1, left * 1.8));
          if (b.kind === "powder") {
            const r = b.r * (2.5 - left * 1.5);
            const fill = g.createRadialGradient(0, 0, 0, 0, 0, r);
            fill.addColorStop(0, rgba(snow));
            fill.addColorStop(1, rgba(snow, 0));
            g.fillStyle = fill;
            g.fillRect(-r, -r, r * 2, r * 2);
          } else if (b.kind === "crystal") {
            g.rotate(b.a);
            g.scale(b.r, b.r);
            g.stroke(crystal);
          } else {
            g.beginPath();
            g.ellipse(0, 0, b.r, b.r * 0.86, b.a, 0, Math.PI * 2);
            g.fill();
          }
          g.restore();
        }
        if (bits.length) raf = requestAnimationFrame(step);
        else clear();
      };
      raf = requestAnimationFrame(step);
    };

    /* A click, not a touch: a finger only scrolling past throws nothing, and the
       keyboard gets it too. Captured, so a window that closes itself is still
       there to be measured. */
    const onClick = (e: MouseEvent) => {
      const button = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
      const box = button?.getBoundingClientRect();
      if (!box?.width || bits.length > MOST_BITS) return;
      // From the keyboard there is no point that was pressed: use the middle.
      const pointed = e.detail > 0;
      const px = pointed ? e.clientX : box.left + box.width / 2;
      const py = pointed ? e.clientY : box.top + box.height / 2;
      bits = bits.concat(throwFrom(box, px, py));
      if (!canvas) open();
    };

    document.addEventListener("click", onClick, { capture: true, passive: true });
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      clear();
    };
  }, []);

  return null;
}
