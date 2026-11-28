import { z } from "zod";
import { FEED_EVENT_KINDS, recordFeedEvent } from "@/lib/feed-stats";
import { TRACK_PAGES } from "@/lib/feed-layout";
import { allow } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

const LAYOUTS = ["popis", "objave", "mjesec"] as const;
const Body = z.object({
  t: z.enum(FEED_EVENT_KINDS),
  l: z.enum(LAYOUTS),
  p: z.enum(TRACK_PAGES),
  od: z.enum(LAYOUTS).optional(),
  s: z.string().uuid().optional(),
});

/** Botovi i alati za pregled poveznica ne ulaze u brojke. */
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|curl|wget|python-requests/i;

/**
 * POST /api/e: anonimni zapis za usporedbu izgleda feeda (prikaz, dodjela, prelazak, otvaranje
 * objave, klik na prijavu). Odgovor je uvijek 204, da mjerenje nikad ne smeta stranici.
 */
export async function POST(request: Request) {
  const done = new Response(null, { status: 204 });
  try {
    const raw = await request.text();
    if (raw.length > 2000) return done;
    const parsed = Body.safeParse(JSON.parse(raw));
    if (!parsed.success) return done;
    const userAgent = request.headers.get("user-agent") ?? "";
    if (!userAgent || BOT.test(userAgent)) return done;
    const ip = (request.headers.get("x-nf-client-connection-ip") ?? request.headers.get("x-forwarded-for") ?? "lokalno").split(",")[0].trim();
    if (!(await allow(`e:${ip}`, 300, 3600))) return done;
    const b = parsed.data;
    await recordFeedEvent(
      { kind: b.t, layout: b.l, fromLayout: b.t === "switch" ? (b.od ?? null) : null, page: b.p, itemId: b.t === "open" || b.t === "register" ? (b.s ?? null) : null },
      { ip, userAgent },
    );
  } catch (e) {
    console.error("Zapis mjerenja nije spremljen:", e);
  }
  return done;
}
