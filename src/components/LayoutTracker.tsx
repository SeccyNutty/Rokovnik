"use client";

import { useEffect } from "react";
import { LAYOUT_COOKIE, isFeedLayout, type TrackPage, type ViewLayout } from "@/lib/feed-layout";
import { track } from "./track";

function readCookie(): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${LAYOUT_COOKIE}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Pamti izgled feeda i bilježi prikaz. Prvi posjet: zapis o dodjeli izgleda. Promjena preko
 * prekidača (?izgled=…): zapis o prelasku, a parametar se uklanja iz adrese, da se
 * podijeljena poveznica ne nameće drugima.
 */
export function LayoutTracker({ layout, page }: { layout: ViewLayout; page: TrackPage }) {
  useEffect(() => {
    const previous = readCookie();
    if (isFeedLayout(layout)) {
      if (!previous) track({ t: "assign", l: layout, p: page });
      else if (previous !== layout && isFeedLayout(previous)) track({ t: "switch", l: layout, od: previous, p: page });
      if (previous !== layout) document.cookie = `${LAYOUT_COOKIE}=${layout}; path=/; max-age=31536000; samesite=lax`;
    }
    track({ t: "view", l: layout, p: page });
    const url = new URL(window.location.href);
    if (url.searchParams.has("izgled")) {
      url.searchParams.delete("izgled");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }, [layout, page]);
  return null;
}
