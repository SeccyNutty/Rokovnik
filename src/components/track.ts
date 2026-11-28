"use client";

import type { TrackPage, ViewLayout } from "@/lib/feed-layout";

export type TrackEvent =
  | { t: "assign" | "view"; l: ViewLayout; p: TrackPage }
  | { t: "switch"; l: ViewLayout; od: ViewLayout; p: TrackPage }
  | { t: "open" | "register"; l: ViewLayout; p: TrackPage; s: string };

/** Anonimni zapis za usporedbu izgleda feeda. Nikad ne smeta stranici. */
export function track(e: TrackEvent): void {
  try {
    const body = JSON.stringify(e);
    if (navigator.sendBeacon?.("/api/e", body)) return;
    void fetch("/api/e", { method: "POST", body, keepalive: true }).catch(() => {});
  } catch {
    // Mjerenje nije važnije od stranice.
  }
}
