// How the page on screen came to be there: by a link inside the app, or by loading it or going back. Only the first moves.
let loaded = false;
let wentBack = false;

/** Called once the first page is up. Returns what to call when the app closes. */
export function watchArrivals(): () => void {
  loaded = true;
  const onPop = () => {
    wentBack = true;
  };
  // Before the router's own listener, which puts the page up straight away.
  window.addEventListener("popstate", onPop, true);
  return () => window.removeEventListener("popstate", onPop, true);
}

/** For the page being put up now. iPhone slides back by itself, and two movements would fight. */
export const cameByLink = (): boolean => loaded && !wentBack;

export function pageIsUp(): void {
  wentBack = false;
}
