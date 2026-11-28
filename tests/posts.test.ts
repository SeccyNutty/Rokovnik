import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests, type Db } from "@/db";
import { communities, dailySalts, feedEvents, items, messageFiles, posters } from "@/db/schema";
import { POST as trackRoute } from "@/app/api/e/route";
import { GET as posterRoute } from "@/app/plakat/[id]/route";
import type { ExtractedItem, Extractor } from "@/lib/extract/types";
import { feedStats, recordFeedEvent, visitorKey } from "@/lib/feed-stats";
import { guessEventFor, ingestEmail, processMessage, type InboundEmail, type PipelineDeps } from "@/lib/pipeline";
import { preparePoster, storePoster } from "@/lib/posters";
import { listPosts, toPostView } from "@/lib/queries";
import { addDays, dateKey } from "@/lib/time";

let db: Db;
let n = 0;
beforeEach(async () => {
  db = await resetDbForTests();
});

const today = dateKey(new Date());
const day = (d: number) => addDays(today, d);

function x(over: Partial<ExtractedItem> & Pick<ExtractedItem, "kind" | "title" | "start_date">): ExtractedItem {
  return {
    summary: "",
    description: "",
    start_time: null,
    end_date: null,
    end_time: null,
    location: null,
    online_url: null,
    registration_url: null,
    organizer: null,
    category: "other",
    themes: ["stem"],
    format: "radionica",
    event_index: null,
    confidence: 0.9,
    ...over,
  };
}

const extractor = (list: ExtractedItem[]): Extractor => async () => ({ extractor: "ai", items: list });

async function community() {
  const [c] = await db.insert(communities).values({ slug: "fsb", name: "FSB" }).returning();
  return c;
}

/** Mail iz poznate zajednice, objavljuje se odmah. */
async function publish(list: ExtractedItem[], extra: Partial<PipelineDeps> & { mail?: Partial<InboundEmail> } = {}) {
  const { mail, ...deps } = extra;
  n += 1;
  return ingestEmail(
    { provider: "test", providerId: `p-${n}`, from: "ured@fsb.unizg.hr", subject: "Objava", text: "tekst", receivedAt: new Date(), trusted: true, ...mail },
    { extract: extractor(list), feedback: async () => {}, notifyAdmin: async () => {}, baseUrl: "https://visenda.example", ...deps },
  );
}

async function withRule() {
  const c = await community();
  const { senderRules } = await import("@/db/schema");
  await db.insert(senderRules).values({ communityId: c.id, kind: "domain", value: "fsb.unizg.hr" });
  return c;
}

const png = (w: number, h: number, color = "#c9281a") => sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();

describe("objave: događaj i rok na jednoj kartici", () => {
  it("rok prijave veže se uz događaj iz istog maila; feed ga prikazuje na kartici događaja", async () => {
    await withRule();
    await publish([
      x({ kind: "event", title: "Radionica 3D ispisa", start_date: day(10), start_time: "16:00", end_time: "18:00", location: "Dvorana B", registration_url: "https://example.org/prijava" }),
      x({ kind: "deadline", title: "Prijava na radionicu 3D ispisa", start_date: day(5), event_index: 0, themes: ["okolis"], format: "prijava" }),
    ]);
    const rows = await db.select().from(items);
    const event = rows.find((r) => r.kind === "event")!;
    const deadline = rows.find((r) => r.kind === "deadline")!;
    expect(deadline.eventId).toBe(event.id);
    // Rok preuzima teme i format događaja.
    expect(deadline.tags).toEqual(event.tags);

    const posts = await listPosts({});
    expect(posts).toHaveLength(1);
    const view = toPostView(posts[0], "https://visenda.example");
    expect(view).toMatchObject({ title: "Radionica 3D ispisa", isCall: false, timeRange: "16:00–18:00", place: "Dvorana B", categoryLabel: "Radionica" });
    expect(view.registration).toMatchObject({ status: "open", url: "https://example.org/prijava" });
    expect(view.registration.deadline).toMatch(/^do \d+\. \d+\./);
  });

  it("samostalni poziv (rok bez događaja) je zasebna objava; redoslijed je po tome što je prvo", async () => {
    await withRule();
    await publish([x({ kind: "event", title: "Hackathon", start_date: day(20), format: "hackathon" })]);
    await publish([x({ kind: "deadline", title: "Stipendija Grada Zagreba", start_date: day(3), format: "prijava", registration_url: "https://example.org/stip" })]);
    const views = (await listPosts({})).map((p) => toPostView(p, ""));
    expect(views.map((v) => v.title)).toEqual(["Stipendija Grada Zagreba", "Hackathon"]);
    expect(views[0]).toMatchObject({ isCall: true, timeRange: "", place: null });
    expect(views[0].registration).toMatchObject({ status: "open", url: "https://example.org/stip" });
    expect(views[1].registration).toMatchObject({ status: "none", deadline: null, url: null });
  });

  it("prošli rok zatvara prijavu; filtar otvorenih prijava ga izostavlja", async () => {
    const c = await community();
    const [ev] = await db
      .insert(items)
      .values({ communityId: c.id, kind: "event", title: "Predavanje", startsAt: new Date(Date.now() + 5 * 864e5), dedupeKey: "a", tags: ["stem", "predavanje"] })
      .returning();
    await db.insert(items).values({ communityId: c.id, kind: "deadline", title: "Prijava", startsAt: new Date(Date.now() - 2 * 864e5), allDay: true, dedupeKey: "b", eventId: ev.id, tags: ev.tags });
    const [open] = await db
      .insert(items)
      .values({ communityId: c.id, kind: "event", title: "Radionica", startsAt: new Date(Date.now() + 6 * 864e5), dedupeKey: "c", tags: ["stem", "radionica"] })
      .returning();
    await db.insert(items).values({ communityId: c.id, kind: "deadline", title: "Prijava 2", startsAt: new Date(Date.now() + 3 * 864e5), allDay: true, dedupeKey: "d", eventId: open.id, tags: open.tags });

    const all = (await listPosts({})).map((p) => toPostView(p, ""));
    expect(all.map((p) => [p.title, p.registration.status])).toEqual([
      ["Predavanje", "closed"],
      ["Radionica", "open"],
    ]);
    expect((await listPosts({ open: true })).map((p) => p.item.title)).toEqual(["Radionica"]);
    expect((await listPosts({ format: "predavanje" })).map((p) => p.item.title)).toEqual(["Predavanje"]);
    expect((await listPosts({ theme: "kultura" })).map((p) => p.item.title)).toEqual([]);
  });

  it("bez izričite veze: rok s naslovom događaja veže se uz jedini događaj, nepovezani poziv ne", () => {
    expect(guessEventFor("Prijava na radionicu robotike", [{ title: "Radionica robotike" }])).toBe(0);
    expect(guessEventFor("Stipendije Grada Zagreba", [{ title: "Radionica robotike" }])).toBeNull();
    expect(guessEventFor("Prijava", [{ title: "A" }, { title: "B" }])).toBeNull();
  });
});

describe("plakati", () => {
  it("bira najveću dovoljno veliku sliku (logo iz potpisa se preskače) i smanjuje je", async () => {
    const big = await png(1600, 2263);
    const logo = await png(200, 60, "#2343d3");
    const out = await preparePoster([
      { filename: "logo.png", contentType: "image/png", dataBase64: logo.toString("base64") },
      { filename: "plakat.png", contentType: "image/png", dataBase64: big.toString("base64") },
      { filename: "upute.pdf", contentType: "application/pdf", dataBase64: "JVBERi0=" },
    ]);
    expect(out).toMatchObject({ contentType: "image/webp" });
    expect(out!.width).toBeLessThanOrEqual(1000);
    expect(out!.height).toBeLessThanOrEqual(1500);
    expect(await preparePoster([{ filename: "logo.png", contentType: "image/png", dataBase64: logo.toString("base64") }])).toBeNull();

    // Isti sadržaj sprema se jednom.
    const a = await storePoster(out!);
    const b = await storePoster(out!);
    expect(a).toBe(b);
    expect(await db.select().from(posters)).toHaveLength(1);

    const res = await posterRoute(new Request("http://x/plakat/" + a), { params: Promise.resolve({ id: a }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect((await posterRoute(new Request("http://x"), { params: Promise.resolve({ id: "nije-id" }) })).status).toBe(404);
  });

  it("plakat iz privitka dobivaju sve objave maila; prikazuje se na kartici", async () => {
    await withRule();
    const poster = (await png(900, 1270)).toString("base64");
    const r = await publish(
      [x({ kind: "event", title: "Smotra", start_date: day(8), format: "sajam" }), x({ kind: "deadline", title: "Prijava na smotru", start_date: day(4), event_index: 0 })],
      { loadAttachments: async () => [{ filename: "plakat.png", contentType: "image/png", dataBase64: poster }], mail: { hasAttachments: true } },
    );
    const rows = await db.select().from(items).where(eq(items.messageId, r.messageId));
    expect(rows.every((row) => row.posterId)).toBe(true);
    const [post] = await listPosts({});
    expect(toPostView(post, "").posterUrl).toBe(`/plakat/${rows[0].posterId}`);
  });

  it("testni mail s plakatom: privitak se sprema uz poruku i čita pri obradi", async () => {
    await withRule();
    const poster = (await png(700, 990)).toString("base64");
    const r = await publish([x({ kind: "event", title: "Panel o energiji", start_date: day(6), format: "panel" })], {
      mail: { attachments: [{ filename: "plakat.png", contentType: "image/png", dataBase64: poster }, { filename: "x.exe", contentType: "application/octet-stream", dataBase64: "AA==" }] },
    });
    expect(await db.select().from(messageFiles)).toHaveLength(1);
    const [row] = await db.select().from(items).where(eq(items.messageId, r.messageId));
    expect(row.posterId).toBeTruthy();
    // Ponovna obrada koristi isti plakat.
    await processMessage(r.messageId, { extract: extractor([x({ kind: "event", title: "Panel o energiji", start_date: day(6), format: "panel" })]) });
    expect(await db.select().from(posters)).toHaveLength(1);
  });
});

describe("mjerenje izgleda feeda", () => {
  const who = { ip: "1.2.3.4", userAgent: "Mozilla/5.0" };

  it("isti posjetitelj u danu ima isti ključ, a sutra drugi; stara tajna se briše", async () => {
    const d1 = new Date("2026-12-01T10:00:00Z");
    const d2 = new Date("2026-12-02T10:00:00Z");
    const a = await visitorKey(who.ip, who.userAgent, d1);
    expect(await visitorKey(who.ip, who.userAgent, new Date("2026-12-01T20:00:00Z"))).toBe(a);
    expect(await visitorKey("5.6.7.8", who.userAgent, d1)).not.toBe(a);
    expect(await visitorKey(who.ip, who.userAgent, d2)).not.toBe(a);
    expect((await db.select().from(dailySalts)).map((s) => s.day)).toEqual(["2026-12-02"]);
  });

  it("zbrojevi po izgledu: prikazi, posjetitelji, otvaranja, dodjele i prelasci", async () => {
    const now = new Date();
    await recordFeedEvent({ kind: "assign", layout: "objave", page: "naslovna" }, who, now);
    await recordFeedEvent({ kind: "view", layout: "objave", page: "naslovna" }, who, now);
    await recordFeedEvent({ kind: "view", layout: "objave", page: "zajednica" }, who, now);
    await recordFeedEvent({ kind: "open", layout: "objave", page: "naslovna" }, who, now);
    await recordFeedEvent({ kind: "switch", layout: "popis", fromLayout: "objave", page: "naslovna" }, who, now);
    await recordFeedEvent({ kind: "view", layout: "popis", page: "naslovna" }, { ip: "9.9.9.9", userAgent: "x" }, now);
    await recordFeedEvent({ kind: "view", layout: "mjesec", page: "naslovna" }, who, now);
    const s = await feedStats(28, now);
    expect(s.totals.objave).toMatchObject({ views: 2, visitors: 1, opens: 1, assigned: 1, switchedOut: 1, switchedIn: 0 });
    expect(s.totals.popis).toMatchObject({ views: 1, visitors: 1, switchedIn: 1 });
    expect(s.totals.mjesec.views).toBe(1);
    expect(s.daily[0]).toMatchObject({ day: dateKey(now), objave: { views: 2, opens: 1 }, popis: { views: 1, opens: 0 } });
  });

  it("POST /api/e: ispravan zapis se sprema; botovi i neispravni podaci se tiho odbacuju", async () => {
    const send = (body: unknown, ua = "Mozilla/5.0 (Windows NT 10.0)") =>
      trackRoute(new Request("http://x/api/e", { method: "POST", body: JSON.stringify(body), headers: { "user-agent": ua, "x-forwarded-for": "8.8.8.8" } }));
    expect((await send({ t: "view", l: "objave", p: "naslovna" })).status).toBe(204);
    expect((await send({ t: "view", l: "objave", p: "naslovna" }, "Googlebot/2.1")).status).toBe(204);
    expect((await send({ t: "hack", l: "objave", p: "naslovna" })).status).toBe(204);
    expect((await send({ t: "open", l: "popis", p: "moj", s: "00000000-0000-4000-8000-000000000001" })).status).toBe(204);
    const rows = await db.select().from(feedEvents);
    expect(rows.map((r) => [r.kind, r.layout, r.page])).toEqual([
      ["view", "objave", "naslovna"],
      ["open", "popis", "moj"],
    ]);
    expect(rows[0].visitor).toMatch(/^[0-9a-f]{24}$/);
  });
});
