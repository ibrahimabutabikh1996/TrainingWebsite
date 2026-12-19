"use client";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getSeasonalFlags } from "@/app/seasonal-actions";
import { rememberSeason } from "./season-memory";

/* The "distant lights" effect for every page but the landing page: soft lights
 * and snow, toned down in the panels — those are places people work.
 *
 * Mounted once in the root layout, so it survives client navigations and asks
 * for the switch once per visit. With the switch off, nothing below is
 * downloaded at all.
 *
 * Left out:
 *  - "/" and /cms-preview — LandingClient draws the landing page's own,
 *    following the content manager's unsaved switch so the preview is live;
 *  - /export-* — those pages are photographed into PDFs. */

const DistantLights = dynamic(() => import("./DistantLights"), { ssr: false });

function isExcluded(path: string) {
  return path === "/" || path.startsWith("/cms-preview") || path.startsWith("/export-");
}

/* The panels, where people work: the distant lights are toned down there. */
export function isPanel(path: string) {
  return path.startsWith("/admin") || path.startsWith("/dashboard");
}

export default function SeasonalLayer() {
  const pathname = usePathname() ?? "/";
  const excluded = isExcluded(pathname);
  const [distantLights, setDistantLights] = useState(false);

  /* The mark on <html> (MARK_SEASON) is for the page that was opened. Past it,
     the loading screens are React's, and SeasonalLoader dresses them. */
  const opened = useRef(pathname);
  useLayoutEffect(() => {
    if (pathname !== opened.current) delete document.documentElement.dataset.season;
  }, [pathname]);

  /* Asked on every page, excluded ones too, because the answer is also kept
     for the loading screens (SeasonalLoader), which draw before any data. */
  useEffect(() => {
    /* No "ask only once" guard: in development React runs this twice, and the
       guard kept the second run from asking while the first run's answer was
       thrown away by `alive` — so the snow never came on outside the landing
       page. In production this runs once per visit (the layout persists). */
    let alive = true;
    getSeasonalFlags()
      .then((f) => {
        rememberSeason(f.distantLights ? "lights" : null);
        if (!alive) return;
        setDistantLights(f.distantLights);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!distantLights || excluded) return null;
  return <DistantLights quiet={isPanel(pathname)} />;
}
