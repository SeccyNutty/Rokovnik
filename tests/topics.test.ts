import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests, type Db } from "@/db";
import { communities, items, senderRules } from "@/db/schema";
import { parseExtractedItems } from "@/lib/extract/types";
import { extractWithRules } from "@/lib/extract/heuristic";
import { nameKey, requestOrganization } from "@/lib/org-requests";
import { approveRequest, createCommunity, ingestEmail, toNewItem } from "@/lib/pipeline";
import { listCommunities, listFacetCounts, listItems, scopeFor } from "@/lib/queries";
import { cleanTags, cleanTopicTags, guessFormat, guessThemes, topicRule } from "@/lib/tags";

let db: Db;
beforeEach(async () => {
  db = await resetDbForTests();
});

const future = (days: number) => new Date(Date.now() + days * 24 * 3600_000);

async function org(slug: string) {
  const [c] = await db.insert(communities).values({ slug, name: slug.toUpperCase() }).returning();
  return c;
}
async function item(communityId: string, title: string, tags: string[], days = 10, status: "published" | "hidden" = "published") {
  const [row] = await db
    .insert(items)
    .values({ communityId, kind: "event", title, startsAt: future(days), dedupeKey: `${title}-${days}`, tags, status })
    .returning();
  return row;
}

describe("teme i formati", () => {
  it("čišćenje: najviše dvije teme i jedan format, nepoznato se odbacuje", () => {
    expect(cleanTags(["stem", "STEM", "izmisljena", "radionica", "digitalno", "sport", "hackathon"])).toEqual(["stem", "digitalno", "radionica"]);
    expect(cleanTags("predavanje, jezici")).toEqual(["jezici", "predavanje"]);
    expect(cleanTags(null)).toEqual([]);
    expect(cleanTopicTags(["stem", "hackathon", "panel", "lazno"])).toEqual(["stem", "hackathon", "panel"]);
    expect(topicRule(["stem", "hackathon"])).toEqual({ themes: ["stem"], formats: ["hackathon"] });
  });

  it("AI odgovor: nepoznate vrijednosti se odbacuju, stari oblik (tags) se još prihvaća", () => {
    const [a, b, c] = parseExtractedItems({
      items: [
        { kind: "deadline", title: "Stipendije Grada", start_date: "2027-01-15", themes: ["drustvene", "lazna"], format: "prijava", confidence: 0.9 },
        { kind: "event", title: "Radionica", start_date: "2027-01-16", confidence: 0.9 },
        { kind: "event", title: "Stari oblik", start_date: "2027-01-16", tags: ["stem", "radionica"], event_index: 3, confidence: 0.9 },
      ],
    });
    expect(a).toMatchObject({ themes: ["drustvene"], format: "prijava", event_index: null });
    expect(b).toMatchObject({ themes: [], format: null });
    expect(c).toMatchObject({ themes: ["stem"], format: "radionica", event_index: 3 });
  });

  it("bez AI-ja teme i format se pogađaju po ključnim riječima", async () => {
    expect(guessThemes("Hackathon umjetne inteligencije na FER-u")).toContain("digitalno");
    expect(guessFormat("Natječaj za dodjelu stipendija Grada Zagreba", "deadline")).toBe("prijava");
    expect(guessFormat("Panel rasprava o energiji", "event")).toBe("panel");
    expect(guessFormat("Nešto bez formata", "event")).toBe("predavanje");
    const out = await extractWithRules({ subject: "Radionica lemljenja", text: "Radionica će se održati 9. 12. 2026. u 15 h. Prijave do 5. 12. 2026.", receivedAt: new Date("2026-11-18T09:00:00Z") });
    expect(out.items[0]).toMatchObject({ kind: "event", format: "radionica" });
    expect(out.items[1]).toMatchObject({ kind: "deadline", format: "radionica", event_index: 0 });
  });

  it("stavka bez tema i formata od AI-ja dobiva ih iz naslova; stara kategorija prati format", () => {
    const [x] = parseExtractedItems({ items: [{ kind: "event", title: "Predavanje o robotici", start_date: "2026-12-03", confidence: 0.9 }] });
    const row = toNewItem(x, "00000000-0000-4000-8000-000000000000", null, new Date("2026-11-18T09:00:00Z"))!;
    expect(row.tags).toEqual(["stem", "predavanje"]);
    expect(row.category).toBe("lecture");
    const [y] = parseExtractedItems({ items: [{ kind: "deadline", title: "Rok", start_date: "2026-12-03", format: "prijava", confidence: 0.9 }] });
    expect(toNewItem(y, "00000000-0000-4000-8000-000000000000", null, new Date("2026-11-18T09:00:00Z"))!.category).toBe("call");
  });
});

describe("tematske zajednice", () => {
  it("tema skuplja objave svih organizacija: jedna od tema I jedan od formata", async () => {
    const fsb = await org("fsb");
    const grad = await org("grad");
    await item(fsb.id, "AI hackathon", ["digitalno", "hackathon"]);
    await item(grad.id, "Gradski hackathon", ["okolis", "hackathon"]);
    await item(grad.id, "AI predavanje", ["digitalno", "predavanje"]);
    await item(grad.id, "Skriveni hackathon", ["digitalno", "hackathon"], 12, "hidden");
    const hack = await createCommunity({ name: "Hackathoni", topicTags: ["hackathon", "nepoznata"] });
    expect(hack).toMatchObject({ kind: "topic", topicTags: ["hackathon"] });
    expect((await listItems(scopeFor([hack]))).map((r) => r.title).sort()).toEqual(["AI hackathon", "Gradski hackathon"]);

    const aiHack = await createCommunity({ name: "AI hackathoni", topicTags: ["digitalno", "hackathon"] });
    expect((await listItems(scopeFor([aiHack]))).map((r) => r.title)).toEqual(["AI hackathon"]);

    // Organizacija + tema zajedno (Moj kalendar): unija bez duplikata.
    const both = await listItems(scopeFor([hack, fsb]));
    expect(both.map((r) => r.title).sort()).toEqual(["AI hackathon", "Gradski hackathon"]);

    const list = await listCommunities();
    expect(list.find((c) => c.slug === hack.slug)?.upcoming).toBe(2);
    expect(list.find((c) => c.slug === aiHack.slug)?.upcoming).toBe(1);
    expect(list.find((c) => c.slug === "grad")?.upcoming).toBe(2);
  });

  it("filtar po temi i formatu i brojanje u opsegu", async () => {
    const grad = await org("grad");
    await item(grad.id, "Gradska stipendija", ["drustvene", "prijava"]);
    await item(grad.id, "Koncert", ["kultura", "druzenje"]);
    await item(grad.id, "Poziv", ["drustvene", "prijava"]);
    expect((await listItems({ communityIds: [grad.id], format: "prijava" })).map((r) => r.title).sort()).toEqual(["Gradska stipendija", "Poziv"]);
    expect((await listItems({ communityIds: [grad.id], theme: "kultura" })).map((r) => r.title)).toEqual(["Koncert"]);
    expect(await listFacetCounts({ communityIds: [grad.id] })).toEqual({
      themes: [
        { key: "drustvene", n: 2 },
        { key: "kultura", n: 1 },
      ],
      formats: [
        { key: "prijava", n: 2 },
        { key: "druzenje", n: 1 },
      ],
    });
    // Prazan opseg = prazan rezultat (npr. tema bez pravila).
    expect(await listItems({ communityIds: [], topics: [] })).toEqual([]);
  });

  it("pošiljatelj se nikad ne veže uz tematsku zajednicu", async () => {
    const topic = await createCommunity({ name: "Radionice", topicTags: ["radionica"] });
    const r = await ingestEmail(
      { provider: "test", providerId: "t1", from: "ured@novi.example", subject: "Radionica", text: "Radionica 9. 12. 2030. u 15 h.", receivedAt: new Date(), auth: { dmarc: "pass", spf: "pass", dkim: "pass" } },
      { notifyAdmin: async () => {}, feedback: async () => {} },
    );
    const approved = await approveRequest(r.requestId!, { existingCommunityId: topic.id }, { notifyAdmin: async () => {}, feedback: async () => {} });
    expect(approved!.community.kind).toBe("organization");
    expect(approved!.community.id).not.toBe(topic.id);
    expect(await db.select().from(senderRules).where(eq(senderRules.communityId, topic.id))).toHaveLength(0);
  });
});

describe("tražene organizacije", () => {
  it("isti naziv zbraja zahtjeve, administrator dobiva mail za prvi i treći", async () => {
    const sent: string[] = [];
    const notify = async (subject: string) => void sent.push(subject);
    expect(nameKey("Tehničko veleučilište u Zagrebu!")).toBe("tehnicko veleuciliste u zagrebu");

    expect(await requestOrganization({ name: "Tehničko veleučilište u Zagrebu", email: "ana@gmail.com", website: "https://tvz.hr" }, { notify })).toEqual({ ok: true, count: 1 });
    expect(await requestOrganization({ name: "tehnicko veleuciliste u zagrebu", email: "ANA@gmail.com" }, { notify })).toEqual({ ok: true, count: 2 });
    expect(await requestOrganization({ name: "TEHNIČKO VELEUČILIŠTE U ZAGREBU", email: "ivo@gmail.com" }, { notify })).toEqual({ ok: true, count: 3 });
    expect(sent).toEqual(["Tražena zajednica: Tehničko veleučilište u Zagrebu", "Tražena zajednica: Tehničko veleučilište u Zagrebu (3 zahtjeva)"]);

    const { listOrganizationRequests } = await import("@/lib/queries");
    const [row] = await listOrganizationRequests();
    expect(row).toMatchObject({ requestCount: 3, website: "https://tvz.hr", contactEmails: ["ana@gmail.com", "ivo@gmail.com"] });
  });

  it("odbija neispravne podatke i postojeće zajednice", async () => {
    await org("fsb");
    expect(await requestOrganization({ name: "fs" })).toMatchObject({ ok: false, reason: "naziv" });
    expect(await requestOrganization({ name: "Udruga X", website: "javascript:alert(1)" })).toMatchObject({ ok: false, reason: "web" });
    expect(await requestOrganization({ name: "Udruga X", email: "nije-mail" })).toMatchObject({ ok: false, reason: "email" });
    expect(await requestOrganization({ name: "fsb" })).toMatchObject({ ok: false, reason: "postoji", slug: "fsb" });
  });
});
