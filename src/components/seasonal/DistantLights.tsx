"use client";
import "./distant-lights.css";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMatchingElements } from "./anchors";
import { snowflakePath } from "./crystals";
import SnowBurst from "./SnowBurst";
import SnowLedges, { measureLedges, settle } from "./SnowLedges";
import WinterGarland, { StoreGarland } from "./WinterGarland";
import WinterTrees from "./WinterTrees";

/* A quiet winter effect for the whole site, switched by `distant_lights_active`
 * in the content manager: soft out-of-focus lights behind the page, and snow
 * falling in front of it. Most of the snow is small and soft; one flake in
 * CRYSTAL_EVERY is a six-armed crystal, large enough to be seen as one. With
 * them come snowy firs (WinterTrees), a garland and a wreath on the landing
 * page and pine on the store's window (WinterGarland), snow off every button
 * that is pressed (SnowBurst), and the plain flakes settling along the tops of
 * the cards and photographs (SnowLedges).
 *
 * Mounted by SeasonalLayer on every page but the landing page, and by
 * LandingClient there, so the content manager's preview follows its unsaved
 * switch. `landing` also draws the lights over the hero's photograph, which
 * covers the layer behind the page. `quiet` is for the panels, where people
 * work: less snow, smaller crystals, no lights, and none of the rest.
 *
 * Takes no clicks, pauses while the tab is hidden, and is a still picture
 * under reduced motion. */

const CRYSTAL_EVERY = 6;

/* The lights go into the hero itself, not its parent. */
const self = (el: HTMLElement) => el;

type Light = {
  x: number; // 0 … 1 of the layer
  y: number;
  heroY: number;
  r: number;
  a: number;
  warm: boolean;
  phase: number;
  freq: number;
  depth: number; // how much of the scroll it follows
};

type Flake = {
  x: number;
  y: number;
  z: number; // 0 far … 1 near
  r: number;
  a: number;
  fall: number;
  phase: number;
  crystal: number; // -1 for a soft flake, else which crystal sprite
  rot: number;
  spin: number;
  lands: boolean; // whether it settles on a card it meets, or falls on past
};

function radialSprite(stops: [number, string][]) {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return c;
  const h = size / 2;
  const grad = g.createRadialGradient(h, h, 0, h, h, h);
  for (const [at, color] of stops) grad.addColorStop(at, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/* A light out of focus: an even disc, a little brighter at its rim. */
const lightSprite = (rgb: string) =>
  radialSprite([
    [0, `rgba(${rgb}, 0.45)`],
    [0.7, `rgba(${rgb}, 0.4)`],
    [0.84, `rgba(${rgb}, 0.58)`],
    [1, `rgba(${rgb}, 0)`],
  ]);

const flakeSprite = (rgb: string) =>
  radialSprite([
    [0, `rgba(${rgb}, 1)`],
    [0.35, `rgba(${rgb}, 0.8)`],
    [1, `rgba(${rgb}, 0)`],
  ]);

function crystalSprite(rgb: string, seed: number) {
  const size = 96;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return c;
  g.translate(size / 2, size / 2);
  g.scale(size * 0.43, size * 0.43);
  g.lineCap = "round";
  g.lineWidth = 0.1;
  g.strokeStyle = `rgba(${rgb}, 1)`;
  g.shadowColor = `rgba(${rgb}, 0.7)`;
  g.shadowBlur = 4;
  g.stroke(new Path2D(snowflakePath(seed)));
  return c;
}

export default function DistantLights({ landing = false, quiet = false }: { landing?: boolean; quiet?: boolean }) {
  /* Looked for once the page is up, not on the first render: coming back to the
     landing page from another one, this renders together with the hero, before
     the hero is in the document. Elsewhere the selector matches nothing. */
  const [hero] = useMatchingElements(landing ? ".landing-wrapper #home" : "#dl-no-hero", self);
  const backRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLCanvasElement>(null);
  const snowRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const snow = snowRef.current;
    const snowCtx = snow?.getContext("2d");
    if (!snow || !snowCtx) return;
    const back = backRef.current;
    const backCtx = back?.getContext("2d") ?? null;
    const heroCanvas = heroRef.current;
    const heroCtx = heroCanvas?.getContext("2d") ?? null;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const css = getComputedStyle(snow);
    const token = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const snowRgb = token("--text-rgb", "248, 250, 252");
    const warm = lightSprite(token("--dl-warm-rgb", "255, 205, 120"));
    const blue = lightSprite(token("--primary-rgb", "96, 165, 250"));
    const soft = flakeSprite(snowRgb);
    const crystals = [11, 23, 37, 53].map((seed) => crystalSprite(snowRgb, seed));

    let w = 0;
    let h = 0;
    let dpr = 1;
    let heroW = 0;
    let heroH = 0;
    let lights: Light[] = [];
    let flakes: Flake[] = [];
    let raf = 0;
    let last = 0;

    const fit = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, cw: number, ch: number) => {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const makeLight = (small: boolean): Light => {
      const x = Math.random();
      const y = Math.random();
      return {
        x,
        y,
        /* Over the photograph the lights keep to the sides and the lower half,
           clear of the faces in it. */
        heroY: x > 0.14 && x < 0.86 ? 0.5 + y * 0.45 : y,
        r: (small ? 8 : 12) + Math.random() * (small ? 22 : 36),
        a: 0.16 + Math.random() * 0.3,
        warm: Math.random() < 0.7,
        phase: Math.random() * Math.PI * 2,
        freq: 0.25 + Math.random() * 0.35,
        depth: 0.04 + Math.random() * 0.12,
      };
    };

    const makeFlake = (i: number, small: boolean): Flake => {
      const isCrystal = i % CRYSTAL_EVERY === 0;
      // More far flakes than near ones; a crystal is always near enough to read.
      const z = isCrystal ? 0.6 + Math.random() * 0.4 : Math.random() ** 1.5;
      const crystalR = quiet ? 5 + Math.random() * 3 : small ? 6.5 + Math.random() * 4 : 8 + Math.random() * 6;
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        z,
        r: isCrystal ? crystalR : 1.2 + z * 3.4,
        a: isCrystal ? 0.85 + Math.random() * 0.15 : 0.4 + z * 0.55,
        fall: isCrystal ? 26 + Math.random() * 26 : 22 + z * 62,
        phase: Math.random() * Math.PI * 2,
        crystal: isCrystal ? Math.floor(Math.random() * crystals.length) : -1,
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.9,
        // Half of the plain ones, so there is still snow below the cards.
        lands: !quiet && !isCrystal && Math.random() < 0.5,
      };
    };

    /* About one flake per 4300px² of screen: ~70 on a phone, capped at 220. */
    const flakeCount = () => {
      let n = Math.max(60, Math.min(220, Math.round((w * h) / 4300)));
      if ((navigator.hardwareConcurrency || 8) <= 4) n = Math.round(n * 0.7);
      if (quiet) n = Math.round(n * 0.4);
      return still ? Math.round(n * 0.5) : n;
    };

    const drawLights = (ctx: CanvasRenderingContext2D, cw: number, ch: number, t: number, overHero: boolean) => {
      ctx.clearRect(0, 0, cw, ch);
      ctx.globalCompositeOperation = "lighter";
      const scrolled = overHero ? 0 : window.scrollY;
      for (const l of lights) {
        const span = ch + l.r * 2;
        const at = (overHero ? l.heroY : l.y) * span - scrolled * l.depth;
        const x = l.x * cw + Math.sin(t * 0.12 + l.phase) * 8;
        const y = (((at % span) + span) % span) - l.r + Math.cos(t * 0.1 + l.phase) * 6;
        ctx.globalAlpha = l.a * (0.65 + 0.35 * Math.sin(t * l.freq + l.phase));
        ctx.drawImage(l.warm ? warm : blue, x - l.r, y - l.r, l.r * 2, l.r * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    const drawSnow = () => {
      snowCtx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        snowCtx.globalAlpha = f.a;
        const d = f.r * 2;
        if (f.crystal >= 0) {
          snowCtx.translate(f.x, f.y);
          snowCtx.rotate(f.rot);
          snowCtx.drawImage(crystals[f.crystal], -f.r, -f.r, d, d);
          snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        } else {
          snowCtx.drawImage(soft, f.x - f.r, f.y - f.r, d, d);
        }
      }
      snowCtx.globalAlpha = 1;
    };

    const draw = (t: number) => {
      /* Only the light layers that can be seen: the hero's while it is on
         screen, the page's once the hero no longer fills it. */
      const heroBottom = heroCanvas ? heroCanvas.getBoundingClientRect().bottom : 0;
      if (heroCtx && (still || heroBottom > 0)) drawLights(heroCtx, heroW, heroH, t, true);
      if (backCtx && (still || heroBottom < h)) drawLights(backCtx, w, h, t, false);
      drawSnow();
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const t = now / 1000;
      const wind = 14 * Math.sin(t * 0.21) + 6 * Math.sin(t * 0.63 + 1.3);
      if (!quiet) measureLedges();
      for (const f of flakes) {
        const from = f.y;
        f.y += f.fall * dt;
        f.x += (wind * (0.35 + f.z) + Math.cos(t * 0.7 + f.phase) * 8) * dt;
        f.rot += f.spin * dt;
        if (f.y > h + f.r || (f.lands && settle(f.x, from, f.y, f.r))) {
          f.y = -f.r;
          f.x = Math.random() * w;
        }
        if (f.x > w + f.r) f.x = -f.r;
        else if (f.x < -f.r) f.x = w + f.r;
      }
      draw(t);
      raf = requestAnimationFrame(step);
    };

    const fitHero = () => {
      if (!heroCanvas || !heroCtx) return;
      heroW = heroCanvas.clientWidth;
      heroH = heroCanvas.clientHeight;
      fit(heroCanvas, heroCtx, heroW, heroH);
      if (still) draw(0);
    };

    /* A phone's address bar sliding away changes the height alone, on every
       scroll: the snow and the lights stay as they are and only the canvases
       are refitted. A new width lays everything out again. */
    const resize = () => {
      const newWidth = window.innerWidth !== w;
      w = window.innerWidth;
      h = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      fit(snow, snowCtx, w, h);
      if (back && backCtx) fit(back, backCtx, w, h);
      if (newWidth) {
        const small = w <= 640;
        lights = quiet ? [] : Array.from({ length: small ? 14 : 28 }, () => makeLight(small));
        flakes = Array.from({ length: flakeCount() }, (_, i) => makeFlake(i, small));
      }
      fitHero();
      if (still) draw(0);
    };

    const start = () => {
      if (still || raf) return;
      last = 0;
      raf = requestAnimationFrame(step);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    resize();
    start();

    const heroSize = heroCanvas ? new ResizeObserver(fitHero) : null;
    if (heroCanvas) heroSize?.observe(heroCanvas);
    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      heroSize?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [quiet, hero]);

  return (
    <>
      {!quiet && <canvas ref={backRef} className="dl-layer dl-back" aria-hidden="true" />}
      <canvas ref={snowRef} className="dl-layer dl-snow" aria-hidden="true" />
      {hero && createPortal(<canvas ref={heroRef} className="dl-layer dl-hero" aria-hidden="true" />, hero)}
      {!quiet && <WinterTrees landing={landing} />}
      {landing && <WinterGarland />}
      {!landing && !quiet && <StoreGarland />}
      {!quiet && <SnowBurst />}
      {!quiet && <SnowLedges />}
    </>
  );
}
