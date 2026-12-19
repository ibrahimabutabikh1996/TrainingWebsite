"use client";
import "./seasonal.css";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { recallSeason } from "./season-memory";
import { isPanel } from "./SeasonalLayer";

/* The dress of the "distant lights" effect, fetched only when it was the one on. */
const DistantLights = dynamic(() => import("./DistantLights"), { ssr: false });

/* The falling snow, from the first frame of the loading screen — the page's
   own (SeasonalLayer) waits on the server for the switch, and is usually not
   up before the loading screen is gone. Not drawn if a page is already
   snowing, so it never falls twice as thick.

   Drawn on <body>, not where the loading screen is: the panel slides each
   page in with a transform (adminFadeUp, admin.css), and a transformed
   ancestor turns `position: fixed` into "fixed to that box". */
function LoaderSoftSnow() {
  const [snowing, setSnowing] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the DOM on mount
    setSnowing(document.querySelector(".dl-snow") !== null);
  }, []);
  return snowing ? null : createPortal(<DistantLights quiet />, document.body);
}

const noSubscription = () => () => {};

export default function SeasonalLoader({ children }: { children?: ReactNode }) {
  // Off on the server, which cannot see the browser's storage; read on hydration.
  const season = useSyncExternalStore(noSubscription, recallSeason, () => null);
  const pathname = usePathname() ?? "/";
  /* With the distant lights, the panels keep the plain logo. The wreath is a
     picture, not a drawing: it is there as soon as the logo is. */
  if (season === "lights" && !isPanel(pathname)) {
    return (
      <>
        <LoaderSoftSnow />
        <div className="dl-loader">
          <img className="dl-loader-wreath" src="/images/seasonal/loader-wreath.webp" alt="" width={720} height={720} />
          {children}
        </div>
      </>
    );
  }
  return <>{children}</>;
}
