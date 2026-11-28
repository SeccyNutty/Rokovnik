/**
 * Izgled feeda: "popis" (po danima) ili "objave" (kartice kao na društvenoj mreži). Novi
 * posjetitelj nasumično dobiva jedan od dva izgleda (pola-pola), a izbor se pamti u kolačiću
 * bez ikakvog identifikatora. Mjesečni prikaz je treći izgled, ali nije dio usporedbe.
 */
export const LAYOUT_COOKIE = "visenda_izgled";
export const FEED_LAYOUTS = ["popis", "objave"] as const;
export type FeedLayout = (typeof FEED_LAYOUTS)[number];
export type ViewLayout = FeedLayout | "mjesec";
export const isFeedLayout = (v: unknown): v is FeedLayout => v === "popis" || v === "objave";

export const TRACK_PAGES = ["naslovna", "zajednica", "moj"] as const;
export type TrackPage = (typeof TRACK_PAGES)[number];

export function randomLayout(rand = Math.random()): FeedLayout {
  return rand < 0.5 ? "popis" : "objave";
}
