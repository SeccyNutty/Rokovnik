import { createHmac, randomBytes } from "node:crypto";
import { count, countDistinct, eq, gte, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { dailySalts, feedEvents } from "@/db/schema";
import { addDays, dateKey } from "./time";

/**
 * Mjerenje izgleda feeda, bez osobnih podataka. Posjetitelj je sažetak (HMAC) IP adrese i
 * preglednika s tajnom koja vrijedi jedan dan i zatim se briše, pa se isti posjetitelj ne može
 * povezati kroz dane ni s ičim drugim. Pojedinačni zapisi čuvaju se 90 dana.
 */

export const FEED_EVENT_KINDS = ["assign", "view", "switch", "open", "register"] as const;
export type FeedEventKind = (typeof FEED_EVENT_KINDS)[number];

const KEEP_DAYS = 90;

/** Tajna za današnji dan; pri prvom zapisu u danu stare tajne i stari zapisi se brišu. */
async function saltFor(day: string): Promise<string> {
  const db = await getDb();
  const [row] = await db.select().from(dailySalts).where(eq(dailySalts.day, day));
  if (row) return row.salt;
  await db.insert(dailySalts).values({ day, salt: randomBytes(32).toString("hex") }).onConflictDoNothing();
  await db.delete(dailySalts).where(lt(dailySalts.day, day));
  await db.delete(feedEvents).where(lt(feedEvents.day, addDays(day, -KEEP_DAYS)));
  const [fresh] = await db.select().from(dailySalts).where(eq(dailySalts.day, day));
  return fresh.salt;
}

export async function visitorKey(ip: string, userAgent: string, now = new Date()): Promise<string> {
  const salt = await saltFor(dateKey(now));
  return createHmac("sha256", salt).update(`${ip}|${userAgent}`).digest("hex").slice(0, 24);
}

export async function recordFeedEvent(
  e: { kind: FeedEventKind; layout: string; fromLayout?: string | null; page: string; itemId?: string | null },
  who: { ip: string; userAgent: string },
  now = new Date(),
): Promise<void> {
  const db = await getDb();
  await db.insert(feedEvents).values({
    day: dateKey(now),
    kind: e.kind,
    layout: e.layout,
    fromLayout: e.fromLayout ?? null,
    page: e.page,
    itemId: e.itemId ?? null,
    visitor: await visitorKey(who.ip, who.userAgent, now),
  });
}

export type LayoutTotals = {
  views: number;
  /** Zbroj dnevnih jedinstvenih posjetitelja. */
  visitors: number;
  opens: number;
  registers: number;
  assigned: number;
  switchedIn: number;
  switchedOut: number;
};

export type FeedStats = {
  days: number;
  from: string;
  totals: Record<"popis" | "objave" | "mjesec", LayoutTotals>;
  daily: { day: string; popis: { views: number; opens: number }; objave: { views: number; opens: number } }[];
};

const empty = (): LayoutTotals => ({ views: 0, visitors: 0, opens: 0, registers: 0, assigned: 0, switchedIn: 0, switchedOut: 0 });

/** Pregled za administraciju: zadnjih `days` dana. */
export async function feedStats(days = 28, now = new Date()): Promise<FeedStats> {
  const db = await getDb();
  const from = addDays(dateKey(now), -(days - 1));
  const rows = await db
    .select({ day: feedEvents.day, kind: feedEvents.kind, layout: feedEvents.layout, fromLayout: feedEvents.fromLayout, n: count(), visitors: countDistinct(feedEvents.visitor) })
    .from(feedEvents)
    .where(gte(feedEvents.day, from))
    .groupBy(feedEvents.day, feedEvents.kind, feedEvents.layout, feedEvents.fromLayout);

  const totals = { popis: empty(), objave: empty(), mjesec: empty() };
  const daily = new Map<string, FeedStats["daily"][number]>();
  for (const r of rows) {
    const layout = r.layout as keyof typeof totals;
    const t = totals[layout];
    if (!t) continue;
    const n = Number(r.n);
    if (r.kind === "view") {
      t.views += n;
      t.visitors += Number(r.visitors);
    } else if (r.kind === "open") t.opens += n;
    else if (r.kind === "register") t.registers += n;
    else if (r.kind === "assign") t.assigned += n;
    else if (r.kind === "switch") {
      t.switchedIn += n;
      const out = totals[r.fromLayout as keyof typeof totals];
      if (out) out.switchedOut += n;
    }
    if ((layout === "popis" || layout === "objave") && (r.kind === "view" || r.kind === "open")) {
      const d = daily.get(r.day) ?? { day: r.day, popis: { views: 0, opens: 0 }, objave: { views: 0, opens: 0 } };
      d[layout][r.kind === "view" ? "views" : "opens"] += n;
      daily.set(r.day, d);
    }
  }
  // Jedinstveni posjetitelji po izgledu u danu: zbroj po danima (isti posjetitelj u dva dana broji se dvaput).
  return { days, from, totals, daily: [...daily.values()].sort((a, b) => (a.day < b.day ? 1 : -1)) };
}

/** Samo za testove: broj zapisa. */
export async function countFeedEvents(kind?: FeedEventKind): Promise<number> {
  const db = await getDb();
  const [row] = await db.select({ n: count() }).from(feedEvents).where(kind ? eq(feedEvents.kind, kind) : undefined);
  return Number(row?.n ?? 0);
}
