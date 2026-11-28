import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { communities, communityManagers, communityRequests, items, messages, organizationRequests, senderRules, type Community, type Item } from "@/db/schema";
import { cachedQuery } from "./cache";
import { addEventLinks, type AddLinks } from "./calendar-links";
import type { IcsItem } from "./ics";
import { posterUrl } from "./posters";
import { candidateDomains } from "./sender";
import { formatOf, isFormat, isTheme, tagLabel, themesOf, topicRule, type TopicRule } from "./tags";
import { dateKey, formatDateLong, formatDateShort, formatWhen, startOfToday, timeKey } from "./time";

/**
 * Datum kao parametar u ručno pisanom SQL-u. Pogon postgres-js ne prima Date izvan stupca
 * (PGlite prima), pa ga šaljemo kao ISO tekst s izričitim tipom.
 */
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** Polje teksta kao parametar (radi jednako u postgres-js i PGlite). */
const textArray = (xs: string[]) => sql`ARRAY[${sql.join(xs.map((x) => sql`${x}`), sql`, `)}]::text[]`;
const overlaps = (xs: string[]) => sql`${items.tags} && ${textArray(xs)}`;
const hasTag = (x: string) => sql`${x} = ANY(${items.tags})`;

/** Uvjet tematske zajednice: jedna od tema (ako su zadane) I jedan od formata (ako su zadani). */
function topicCondition(r: TopicRule): SQL | undefined {
  const parts = [r.themes.length ? overlaps(r.themes) : undefined, r.formats.length ? overlaps(r.formats) : undefined].filter((x): x is SQL => !!x);
  if (!parts.length) return undefined;
  return parts.length === 1 ? parts[0] : and(...parts);
}

export type ItemRow = Item & { communityName: string; communitySlug: string };

type Chip = { key: string; label: string };

/** Stavka pripremljena za prikaz: svi tekstovi termina izračunati su na poslužitelju. */
export type ItemView = {
  id: string;
  kind: "event" | "deadline";
  title: string;
  summary: string;
  description: string;
  /** Dan pod kojim se stavka prikazuje u popisu, "YYYY-MM-DD". */
  dayKey: string;
  /** Kratka oznaka vremena u popisu: "14:15", "cijeli dan", "do 12:00" ili "". */
  timeLabel: string;
  when: string;
  location: string | null;
  onlineUrl: string | null;
  registrationUrl: string | null;
  organizer: string | null;
  /** Format objave (npr. "Radionica"); za popis i opis. */
  categoryLabel: string | null;
  themes: Chip[];
  format: Chip | null;
  communityName: string;
  communitySlug: string;
  links: AddLinks;
  pageUrl: string;
  posterUrl: string | null;
  unsure: boolean;
};

/** Prijava na objavu: rok (ako postoji) i poveznica. */
export type Registration = {
  /** "none": nema prijave; "open": prijave su otvorene; "closed": rok je prošao. */
  status: "none" | "open" | "closed";
  /** "do 5. 12." ili "do 5. 12. u 12:00"; null ako nema roka. */
  deadline: string | null;
  /** Puni opis roka za opis objave. */
  deadlineLong: string | null;
  url: string | null;
};

/**
 * Objava u feedu: događaj (s rokom prijave, ako ga ima) ili samostalni poziv (rok bez događaja).
 * Kalendari i dalje rade sa stavkama, pa rok ima i svoj datum u kalendaru.
 */
export type PostView = ItemView & {
  /** Samostalni poziv: stipendija, natječaj, prijava bez događaja. */
  isCall: boolean;
  /** "četvrtak, 10. prosinca 2026." (za višednevni: raspon). */
  dateLabel: string;
  /** "16:00–18:00", "16:00", "cijeli dan", "do 12:00" ili "". */
  timeRange: string;
  /** Mjesto ili "Online". */
  place: string | null;
  registration: Registration;
};

export function toIcs(r: ItemRow): IcsItem {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    summary: r.summary,
    description: r.description,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    allDay: r.allDay,
    location: r.location,
    onlineUrl: r.onlineUrl,
    registrationUrl: r.registrationUrl,
    communityName: r.communityName,
    category: r.category,
    tags: r.tags,
    sequence: r.sequence,
    updatedAt: r.updatedAt,
  };
}

export function toView(r: ItemRow, baseUrl: string, now = new Date()): ItemView {
  const startKey = dateKey(r.startsAt);
  const todayKey = dateKey(now);
  const ongoing = r.endsAt && startKey < todayKey && dateKey(r.endsAt) >= todayKey;
  let timeLabel = "";
  if (r.kind === "deadline") timeLabel = r.allDay ? "" : `do ${timeKey(r.startsAt)}`;
  else if (ongoing) timeLabel = "traje";
  else timeLabel = r.allDay ? "cijeli dan" : timeKey(r.startsAt);
  const format = formatOf(r.tags);
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    summary: r.summary,
    description: r.description,
    dayKey: ongoing ? todayKey : startKey,
    timeLabel,
    when: formatWhen(r),
    location: r.location,
    onlineUrl: r.onlineUrl,
    registrationUrl: r.registrationUrl,
    organizer: r.organizer,
    categoryLabel: format ? tagLabel(format) : null,
    themes: themesOf(r.tags).map((key) => ({ key, label: tagLabel(key) })),
    format: format ? { key: format, label: tagLabel(format) } : null,
    communityName: r.communityName,
    communitySlug: r.communitySlug,
    links: addEventLinks(toIcs(r), baseUrl),
    pageUrl: `${baseUrl}/d/${r.id}`,
    posterUrl: r.posterId ? posterUrl(r.posterId) : null,
    unsure: r.confidence < 0.5,
  };
}

/** Je li rok još otvoren: rok bez vremena vrijedi do kraja dana. */
function deadlineOpen(d: ItemRow, now: Date): boolean {
  return d.allDay ? dateKey(d.startsAt) >= dateKey(now) : d.startsAt.getTime() >= now.getTime();
}

function deadlineLabels(d: ItemRow, now: Date): { short: string; long: string } {
  const key = dateKey(d.startsAt);
  const year = Number(dateKey(now).slice(0, 4));
  const time = d.allDay ? "" : ` u ${timeKey(d.startsAt)}`;
  return { short: `do ${formatDateShort(key, year)}${time}`, long: `${formatDateLong(key)}${d.allDay ? "" : `, do ${timeKey(d.startsAt)}`}` };
}

/** Objava za prikaz: glavna stavka (događaj ili poziv) i rok prijave vezan uz događaj. */
export function toPostView(post: PostRow, baseUrl: string, now = new Date()): PostView {
  const r = post.item;
  const view = toView(post.deadline && !r.posterId && post.deadline.posterId ? { ...r, posterId: post.deadline.posterId } : r, baseUrl, now);
  const isCall = r.kind === "deadline";
  const startKey = dateKey(r.startsAt);
  const endKey = r.endsAt ? dateKey(r.endsAt) : startKey;
  let timeRange = "";
  if (isCall) timeRange = r.allDay ? "" : `do ${timeKey(r.startsAt)}`;
  else if (!r.allDay) timeRange = r.endsAt && endKey === startKey ? `${timeKey(r.startsAt)}–${timeKey(r.endsAt)}` : timeKey(r.startsAt);
  else timeRange = "cijeli dan";
  const dateLabel = !isCall && endKey !== startKey ? `${formatDateLong(startKey)} – ${formatDateLong(endKey)}` : formatDateLong(startKey);

  const deadline = isCall ? r : post.deadline;
  const url = r.registrationUrl ?? post.deadline?.registrationUrl ?? null;
  let registration: Registration;
  if (deadline) {
    const labels = deadlineLabels(deadline, now);
    registration = { status: deadlineOpen(deadline, now) ? "open" : "closed", deadline: labels.short, deadlineLong: labels.long, url };
  } else {
    registration = { status: url ? "open" : "none", deadline: null, deadlineLong: null, url };
  }
  return {
    ...view,
    registrationUrl: url,
    isCall,
    dateLabel,
    timeRange,
    place: r.location ?? (r.onlineUrl ? "Online" : null),
    registration,
  };
}

const itemColumns = {
  id: items.id,
  communityId: items.communityId,
  messageId: items.messageId,
  kind: items.kind,
  title: items.title,
  summary: items.summary,
  description: items.description,
  startsAt: items.startsAt,
  endsAt: items.endsAt,
  allDay: items.allDay,
  location: items.location,
  onlineUrl: items.onlineUrl,
  registrationUrl: items.registrationUrl,
  organizer: items.organizer,
  category: items.category,
  tags: items.tags,
  eventId: items.eventId,
  posterId: items.posterId,
  confidence: items.confidence,
  status: items.status,
  dedupeKey: items.dedupeKey,
  sequence: items.sequence,
  createdAt: items.createdAt,
  updatedAt: items.updatedAt,
  communityName: communities.name,
  communitySlug: communities.slug,
};

/**
 * Opseg stavki: zajednice organizacija, tematske zajednice (teme i formati) i pojedinačno
 * spremljene stavke, spojeni s ILI. Ako nijedno nije zadano, opseg su sve objave; ako je
 * zadano, ali je sve prazno, rezultat je prazan.
 */
export type Scope = {
  communityIds?: string[];
  /** Pravila tematskih zajednica. */
  topics?: TopicRule[];
  /** Pojedinačno spremljene stavke (uz njih i rokovi vezani uz spremljeni događaj). */
  itemIds?: string[];
};

/** Suženje feeda: tema, format, samo objave s otvorenom prijavom. */
export type Facets = { theme?: string; format?: string; open?: boolean };

export type ItemFilter = Scope & {
  kind?: "event" | "deadline";
  theme?: string;
  format?: string;
  /** Stavke koje još traju ili počinju nakon ovog trenutka. */
  from?: Date;
  /** Stavke koje počinju prije ovog trenutka. */
  to?: Date;
  limit?: number;
  includeHidden?: boolean;
};

/** SQL uvjet opsega; null znači "sigurno prazno", undefined "bez ograničenja". */
function scopeCondition(f: Scope): SQL | null | undefined {
  if (f.communityIds === undefined && f.topics === undefined && f.itemIds === undefined) return undefined;
  const parts: SQL[] = [];
  if (f.communityIds?.length) parts.push(inArray(items.communityId, f.communityIds));
  for (const t of f.topics ?? []) {
    const c = topicCondition(t);
    if (c) parts.push(c);
  }
  if (f.itemIds?.length) parts.push(or(inArray(items.id, f.itemIds), inArray(items.eventId, f.itemIds))!);
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : or(...parts)!;
}

const facetConditions = (f: { theme?: string; format?: string }) => [
  f.theme && isTheme(f.theme) ? hasTag(f.theme) : undefined,
  f.format && isFormat(f.format) ? hasTag(f.format) : undefined,
];

/** Opseg za skup zajednica: organizacije po id-u, tematske po pravilima. */
export function scopeFor(cs: Pick<Community, "id" | "kind" | "topicTags">[]): { communityIds: string[]; topics: TopicRule[] } {
  return {
    communityIds: cs.filter((c) => c.kind !== "topic").map((c) => c.id),
    topics: cs.filter((c) => c.kind === "topic" && c.topicTags.length).map((c) => topicRule(c.topicTags)),
  };
}

export async function scopeForIds(ids: string[]): Promise<{ communityIds: string[]; topics: TopicRule[] }> {
  if (!ids.length) return { communityIds: [], topics: [] };
  const db = await getDb();
  return scopeFor(await db.select().from(communities).where(inArray(communities.id, ids)));
}

const sorted = (xs?: string[]) => (xs ? [...xs].sort() : undefined);
const sortedTopics = (ts?: TopicRule[]) =>
  ts
    ?.map((t) => ({ themes: [...t.themes].sort(), formats: [...t.formats].sort() }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const scopeKey = (f: Scope): Scope => ({ communityIds: sorted(f.communityIds), topics: sortedTopics(f.topics), itemIds: sorted(f.itemIds) });

/** Filtar u obliku pogodnom za ključ predmemorije: datumi kao ISO tekst, polja poredana. */
type ItemFilterKey = Omit<ItemFilter, "from" | "to"> & { from?: string; to?: string };

const listItemsCached = cachedQuery("stavke", (k: ItemFilterKey) =>
  listItemsFresh({ ...k, from: k.from ? new Date(k.from) : undefined, to: k.to ? new Date(k.to) : undefined }),
);

/** Stavke prema filtru. Javni upiti idu kroz predmemoriju; administracija (includeHidden) uvijek čita bazu. */
export function listItems(f: ItemFilter = {}): Promise<ItemRow[]> {
  if (f.includeHidden) return listItemsFresh(f);
  return listItemsCached({
    ...scopeKey(f),
    kind: f.kind,
    theme: f.theme,
    format: f.format,
    from: f.from?.toISOString(),
    to: f.to?.toISOString(),
    limit: f.limit,
  });
}

async function listItemsFresh(f: ItemFilter = {}): Promise<ItemRow[]> {
  const scope = scopeCondition(f);
  if (scope === null) return [];
  const db = await getDb();
  const where = [
    f.includeHidden ? undefined : eq(items.status, "published"),
    scope,
    f.kind ? eq(items.kind, f.kind) : undefined,
    ...facetConditions(f),
    f.from ? gte(sql`coalesce(${items.endsAt}, ${items.startsAt})`, ts(f.from)) : undefined,
    f.to ? lt(items.startsAt, f.to) : undefined,
  ].filter(Boolean);
  return db
    .select(itemColumns)
    .from(items)
    .innerJoin(communities, eq(items.communityId, communities.id))
    .where(and(...where))
    .orderBy(asc(items.startsAt), asc(items.title))
    .limit(f.limit ?? 200);
}

export function listUpcoming(f: Omit<ItemFilter, "from"> = {}, now = new Date()): Promise<ItemRow[]> {
  return listItems({ ...f, from: startOfToday(now) });
}

// ── Objave (feed) ─────────────────────────────────────────────────────────────

export type PostRow = { item: ItemRow; deadline: ItemRow | null };
export type PostFilter = Scope & Facets & { limit?: number };
type PostFilterKey = Scope & Facets & { limit?: number; today: string };

/**
 * Nadolazeće objave: događaji (koji još traju ili tek počinju) i samostalni pozivi (rok bez
 * događaja), poredani po tome što je prvo. Rok prijave vezan uz događaj ne pojavljuje se
 * zasebno, nego na kartici svog događaja.
 */
const listPostsCached = cachedQuery("objave", (k: PostFilterKey) => listPostsFresh(k, new Date(k.today)));

export function listPosts(f: PostFilter = {}, now = new Date()): Promise<PostRow[]> {
  return listPostsCached({ ...scopeKey(f), theme: f.theme, format: f.format, open: f.open || undefined, limit: f.limit, today: startOfToday(now).toISOString() });
}

async function listPostsFresh(f: PostFilter, today: Date): Promise<PostRow[]> {
  const db = await getDb();
  // Spremljeni rok prijave znači i spremljen događaj.
  let itemIds = f.itemIds;
  if (itemIds?.length) {
    const parents = await db.select({ id: items.eventId }).from(items).where(and(inArray(items.id, itemIds), isNotNull(items.eventId)));
    itemIds = [...new Set([...itemIds, ...parents.map((p) => p.id!)])];
  }
  const scope = scopeCondition({ ...f, itemIds });
  if (scope === null) return [];
  const upcoming = upcomingPost(today);
  const open = f.open
    ? or(
        eq(items.kind, "deadline"),
        // Događaj s rokom prijave koji još nije prošao (rok je redak iste tablice, pod imenom d).
        sql`exists (select 1 from "items" as "d" where "d"."event_id" = ${items.id} and "d"."status" = 'published' and "d"."starts_at" >= ${ts(today)})`,
      )
    : undefined;
  const main = await db
    .select(itemColumns)
    .from(items)
    .innerJoin(communities, eq(items.communityId, communities.id))
    .where(and(eq(items.status, "published"), scope, upcoming, open, ...facetConditions(f)))
    .orderBy(asc(items.startsAt), asc(items.title))
    .limit(f.limit ?? 150);
  const eventIds = main.filter((r) => r.kind === "event").map((r) => r.id);
  const deadlines = eventIds.length
    ? await db
        .select(itemColumns)
        .from(items)
        .innerJoin(communities, eq(items.communityId, communities.id))
        .where(and(eq(items.status, "published"), eq(items.kind, "deadline"), inArray(items.eventId, eventIds)))
        .orderBy(asc(items.startsAt))
    : [];
  // Ako događaj ima više rokova, prikazuje se prvi koji još nije prošao (inače zadnji).
  const byEvent = new Map<string, ItemRow>();
  for (const dl of deadlines) {
    const current = byEvent.get(dl.eventId!);
    if (!current || current.startsAt < today) byEvent.set(dl.eventId!, dl);
  }
  return main.map((item) => ({ item, deadline: item.kind === "event" ? (byEvent.get(item.id) ?? null) : null }));
}

/** Nadolazeća objava: događaj koji još traje ili tek počinje, ili samostalni poziv kojem rok nije prošao. */
function upcomingPost(today: Date) {
  return or(
    and(eq(items.kind, "event"), gte(sql`coalesce(${items.endsAt}, ${items.startsAt})`, ts(today))),
    and(eq(items.kind, "deadline"), isNull(items.eventId), gte(items.startsAt, ts(today))),
  );
}

/** Koliko nadolazećih objava ima koja tema i koji format u opsegu (za filtre). */
const facetCountsCached = cachedQuery("teme-formati", async (k: Scope & { today: string }) => {
  const scope = scopeCondition(k);
  if (scope === null) return [] as { key: string; n: number }[];
  const db = await getDb();
  const today = new Date(k.today);
  const rows = await db
    .select({ tags: items.tags })
    .from(items)
    .where(
      and(
        eq(items.status, "published"),
        scope,
        upcomingPost(today),
      ),
    )
    .limit(3000);
  const counts = new Map<string, number>();
  for (const r of rows) for (const t of r.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
});

/** Broj nadolazećih objava po temi i formatu. */
export async function listFacetCounts(f: Scope, now = new Date()): Promise<{ themes: { key: string; n: number }[]; formats: { key: string; n: number }[] }> {
  const all = await facetCountsCached({ ...scopeKey(f), today: startOfToday(now).toISOString() });
  return { themes: all.filter((t) => isTheme(t.key)), formats: all.filter((t) => isFormat(t.key)) };
}

/** Rok prijave vezan uz događaj (za stranicu događaja). */
export async function getDeadlineFor(eventId: string, now = new Date()): Promise<ItemRow | null> {
  const db = await getDb();
  const rows = await db
    .select(itemColumns)
    .from(items)
    .innerJoin(communities, eq(items.communityId, communities.id))
    .where(and(eq(items.status, "published"), eq(items.kind, "deadline"), eq(items.eventId, eventId)))
    .orderBy(asc(items.startsAt));
  const today = startOfToday(now);
  return rows.find((r) => r.startsAt >= today) ?? rows.at(-1) ?? null;
}

const getItemCached = cachedQuery("stavka", (id: string) => getItemFresh(id, false));

export function getItem(id: string, includeHidden = false): Promise<ItemRow | null> {
  return includeHidden ? getItemFresh(id, true) : getItemCached(id.toLowerCase());
}

async function getItemFresh(id: string, includeHidden: boolean): Promise<ItemRow | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select(itemColumns)
    .from(items)
    .innerJoin(communities, eq(items.communityId, communities.id))
    .where(and(eq(items.id, id), includeHidden ? undefined : eq(items.status, "published")));
  return row ?? null;
}

export type CommunityWithCount = Community & { upcoming: number };

const listCommunitiesCached = cachedQuery("zajednice", (todayIso: string) => listCommunitiesFresh(new Date(todayIso)));

/** Sve zajednice s brojem nadolazećih objava. */
export function listCommunities(now = new Date()): Promise<CommunityWithCount[]> {
  return listCommunitiesCached(startOfToday(now).toISOString());
}

async function listCommunitiesFresh(today: Date): Promise<CommunityWithCount[]> {
  const db = await getDb();
  // Broje se objave kao u feedu: rok vezan uz događaj nije zasebna objava.
  const upcoming = and(eq(items.status, "published"), upcomingPost(today));
  // Dva neovisna upita idu usporedno (svaki svojom vezom).
  const [all, counts] = await Promise.all([
    db.select().from(communities).orderBy(asc(communities.name)),
    db.select({ communityId: items.communityId, n: count() }).from(items).where(upcoming).groupBy(items.communityId),
  ]);
  const byId = new Map(counts.map((c) => [c.communityId, Number(c.n)]));
  // Tematske zajednice broje objave svih organizacija prema svojim temama i formatima.
  const topics = all.filter((c) => c.kind === "topic" && c.topicTags.length);
  const topicCounts = await Promise.all(
    topics.map(async (c) => {
      const rule = topicCondition(topicRule(c.topicTags));
      const [row] = rule ? await db.select({ n: count() }).from(items).where(and(upcoming, rule)) : [{ n: 0 }];
      return [c.id, Number(row?.n ?? 0)] as const;
    }),
  );
  for (const [id, n] of topicCounts) byId.set(id, n);
  return all.map((c) => ({ ...c, upcoming: byId.get(c.id) ?? 0 }));
}

const communityBySlugCached = cachedQuery("zajednica", async (slug: string): Promise<Community | null> => {
  const db = await getDb();
  const [row] = await db.select().from(communities).where(eq(communities.slug, slug));
  return row ?? null;
});

export function getCommunityBySlug(slug: string): Promise<Community | null> {
  const clean = slug.toLowerCase();
  // Neispravne adrese ne idu ni u predmemoriju ni u bazu.
  return /^[a-z0-9-]{1,60}$/.test(clean) ? communityBySlugCached(clean) : Promise.resolve(null);
}

const communitiesBySlugsCached = cachedQuery("zajednice-po-adresi", async (clean: string[]): Promise<Community[]> => {
  const db = await getDb();
  return db.select().from(communities).where(inArray(communities.slug, clean)).orderBy(asc(communities.name));
});

export function getCommunitiesBySlugs(slugs: string[]): Promise<Community[]> {
  const clean = [...new Set(slugs.map((s) => s.toLowerCase()).filter((s) => /^[a-z0-9-]{1,60}$/.test(s)))].sort();
  return clean.length ? communitiesBySlugsCached(clean) : Promise.resolve([]);
}

// ── Administracija ────────────────────────────────────────────────────────────

export async function listRequests(status: "pending" | "approved" | "rejected" = "pending") {
  const db = await getDb();
  return db.select().from(communityRequests).where(eq(communityRequests.status, status)).orderBy(desc(communityRequests.createdAt));
}

export async function getRequest(id: string) {
  const db = await getDb();
  const [row] = await db.select().from(communityRequests).where(eq(communityRequests.id, id));
  return row ?? null;
}

export async function listRecentMessages(limit = 30) {
  const db = await getDb();
  return db
    .select({
      id: messages.id,
      subject: messages.subject,
      senderAddress: messages.senderAddress,
      forwardedBy: messages.forwardedBy,
      status: messages.status,
      error: messages.error,
      extractor: messages.extractor,
      receivedAt: messages.receivedAt,
      communityName: communities.name,
    })
    .from(messages)
    .leftJoin(communities, eq(messages.communityId, communities.id))
    .orderBy(desc(messages.createdAt))
    .limit(limit);
}

export async function listRules() {
  const db = await getDb();
  return db.select().from(senderRules).orderBy(asc(senderRules.value));
}

export async function listRecentItems(limit = 40): Promise<ItemRow[]> {
  const db = await getDb();
  return db
    .select(itemColumns)
    .from(items)
    .innerJoin(communities, eq(items.communityId, communities.id))
    .orderBy(desc(items.updatedAt))
    .limit(limit);
}

/**
 * Postoji li zajednica čija je domena šira ili uža varijanta ove (npr. zahtjev za
 * stud.fsb.unizg.hr, a fsb.unizg.hr već pripada FSB-u)? Služi kao podsjetnik u zahtjevu.
 */
export async function relatedCommunities(request: { kind: "domain" | "address"; value: string }): Promise<{ id: string; name: string; domain: string }[]> {
  if (request.kind !== "domain") return [];
  const db = await getDb();
  const rows = await db
    .select({ id: communities.id, name: communities.name, domain: senderRules.value })
    .from(senderRules)
    .innerJoin(communities, eq(senderRules.communityId, communities.id))
    .where(eq(senderRules.kind, "domain"));
  const parents = candidateDomains(request.value).slice(1);
  return rows.filter((r) => parents.includes(r.domain) || r.domain.endsWith(`.${request.value}`));
}


/** Zadržani mailovi (nedokazan pošiljatelj ili adresa izvan popisa), po zajednicama. */
export async function listHeldMessages(communityIds?: string[]) {
  if (communityIds && !communityIds.length) return [];
  const db = await getDb();
  return db
    .select({ id: messages.id, communityId: messages.communityId, subject: messages.subject, senderAddress: messages.senderAddress, error: messages.error, receivedAt: messages.receivedAt })
    .from(messages)
    .where(and(eq(messages.status, "held"), communityIds ? inArray(messages.communityId, communityIds) : undefined))
    .orderBy(desc(messages.createdAt))
    .limit(100);
}

export async function listManagers(communityIds?: string[]) {
  if (communityIds && !communityIds.length) return [];
  const db = await getDb();
  return db
    .select()
    .from(communityManagers)
    .where(communityIds ? inArray(communityManagers.communityId, communityIds) : undefined)
    .orderBy(asc(communityManagers.email));
}

export async function listRulesFor(communityIds: string[]) {
  if (!communityIds.length) return [];
  const db = await getDb();
  return db.select().from(senderRules).where(inArray(senderRules.communityId, communityIds)).orderBy(asc(senderRules.value));
}

/** Objave zajednica kojima korisnik upravlja (uključujući skrivene). */
export async function listItemsForManager(communityIds: string[], limit = 60): Promise<ItemRow[]> {
  if (!communityIds.length) return [];
  const db = await getDb();
  return db
    .select(itemColumns)
    .from(items)
    .innerJoin(communities, eq(items.communityId, communities.id))
    .where(inArray(items.communityId, communityIds))
    .orderBy(desc(items.startsAt))
    .limit(limit);
}


// ── Tražene organizacije ──────────────────────────────────────────────────────

export async function listOrganizationRequests(status: "pending" | "done" | "dismissed" = "pending") {
  const db = await getDb();
  return db
    .select()
    .from(organizationRequests)
    .where(eq(organizationRequests.status, status))
    .orderBy(desc(organizationRequests.requestCount), desc(organizationRequests.lastRequestedAt))
    .limit(200);
}
