/* The last answer to "which seasonal effect is on?", kept in the browser so the
 * loading screens can dress up without waiting for the server. SeasonalLayer
 * writes it on every visit; a first-ever visit has nothing here yet and gets
 * the plain loading screen. */

const KEY = "xmas-effect";

export type Season = "christmas" | "lights" | null;

export function rememberSeason(season: Season) {
  try {
    localStorage.setItem(KEY, season === "christmas" ? "1" : season === "lights" ? "2" : "0");
  } catch {
    // Storage blocked (private mode, policy): the loading screen stays plain.
  }
}

/* For the very first paint. React leaves a loading screen that came with the
   page alone until the page itself is ready, so there the wreath is put on by
   the stylesheet (seasonal.css), from this mark. Run in the root layout, before
   anything is drawn; the panels are left out, as in SeasonalLoader. */
export const MARK_SEASON = `try{if(localStorage.getItem("${KEY}")==="2"&&!/^\\/(admin|dashboard)/.test(location.pathname))document.documentElement.dataset.season="lights"}catch{}`;

export function recallSeason(): Season {
  try {
    const kept = localStorage.getItem(KEY);
    return kept === "1" ? "christmas" : kept === "2" ? "lights" : null;
  } catch {
    return null;
  }
}
