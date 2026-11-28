import {
  type AnyPgColumn,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** Binarni podaci (plakati, privitci). postgres-js vraća Buffer, PGlite Uint8Array: oboje postaje Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (v) => v,
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

/** Zajednica = prostor jedne organizacije (FSB, UNIZG, Grad Zagreb…). */
export const communities = pgTable("communities", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /**
   * Provjera pošiljatelja: "strict" objavljuje samo mail koji prođe DMARC (domena iz polja From je
   * dokazana); "relaxed" prihvaća i SPF + DKIM bez DMARC-a, za domene koje DMARC nemaju.
   */
  authMode: text("auth_mode").$type<"strict" | "relaxed">().notNull().default("strict"),
  /** "domain": objavljuje bilo tko s domene; "addresses": samo izričito dopuštene adrese. */
  senderMode: text("sender_mode").$type<"domain" | "addresses">().notNull().default("domain"),
  /**
   * "organization": objave stižu mailom od pošiljatelja te zajednice.
   * "topic": tematska zajednica bez pošiljatelja; skuplja objave svih organizacija s oznakama iz topicTags.
   */
  kind: text("kind").$type<"organization" | "topic">().notNull().default("organization"),
  topicTags: text("topic_tags").array().notNull().default(sql`'{}'::text[]`),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Pravilo svrstavanja: mail s ove domene (ili točne adrese) ide u zajednicu. */
export const senderRules = pgTable("sender_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  communityId: uuid("community_id")
    .notNull()
    .references(() => communities.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"domain" | "address">().notNull(),
  value: text("value").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/**
 * Zahtjev za novu zajednicu: nastaje kad stigne mail s domene koju sustav ne
 * poznaje. Odbijen zahtjev ostaje zapisan i služi kao blokada tog pošiljatelja.
 */
export const communityRequests = pgTable("community_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").$type<"domain" | "address">().notNull(),
  value: text("value").notNull().unique(),
  suggestedName: text("suggested_name").notNull(),
  suggestedSlug: text("suggested_slug").notNull(),
  sampleFrom: text("sample_from").notNull().default(""),
  sampleSubject: text("sample_subject").notNull().default(""),
  /** Je li prvi mail imao dokazanu domenu pošiljatelja. Ako nije, zahtjev nosi upozorenje. */
  verified: boolean("verified").notNull().default(false),
  status: text("status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
  communityId: uuid("community_id").references(() => communities.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
  decidedAt: ts("decided_at"),
});

export type MessageStatus =
  | "pending_community" // čeka potvrdu nove zajednice
  | "processing"
  | "published" // izvučene i objavljene stavke
  | "no_items" // mail bez događaja ili roka
  | "rejected" // pošiljatelj odbijen
  | "unauthenticated" // mail nije prošao provjeru pošiljatelja (SPF/DKIM/DMARC)
  | "held" // pošiljatelj nije dokazan ili nije na popisu: čeka ručnu odluku
  | "failed"; // greška pri obradi, može se ponoviti

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    providerId: text("provider_id").notNull(),
    fromAddress: text("from_address").notNull(),
    fromName: text("from_name").notNull().default(""),
    /** Stvarni pošiljatelj nakon razmotavanja proslijeđene poruke. */
    senderAddress: text("sender_address").notNull(),
    forwardedBy: text("forwarded_by"),
    subject: text("subject").notNull().default(""),
    textBody: text("text_body").notNull().default(""),
    receivedAt: ts("received_at").notNull(),
    auth: jsonb("auth").$type<{ spf?: string; dkim?: string; dmarc?: string } | null>(),
    hasAttachments: boolean("has_attachments").notNull().default(false),
    /** Domena pošiljatelja je dokazana (DMARC) u trenutku primitka. */
    verified: boolean("verified").notNull().default(false),
    /** Automatski ili masovni mail (lista, automatski odgovor): takvima ne šaljemo povratnu poruku. */
    automated: boolean("automated").notNull().default(false),
    communityId: uuid("community_id").references(() => communities.id, { onDelete: "set null" }),
    requestId: uuid("request_id").references(() => communityRequests.id, { onDelete: "set null" }),
    status: text("status").$type<MessageStatus>().notNull(),
    error: text("error"),
    extractor: text("extractor"),
    createdAt: ts("created_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
  },
  (t) => [
    uniqueIndex("messages_provider_uid").on(t.provider, t.providerId),
    index("messages_request_idx").on(t.requestId),
  ],
);

export type ItemKind = "event" | "deadline";
export type ItemStatus = "published" | "hidden";

/** Stavka kalendara: događaj ili rok. */
export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "set null" }),
    kind: text("kind").$type<ItemKind>().notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    description: text("description").notNull().default(""),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at"),
    allDay: boolean("all_day").notNull().default(false),
    location: text("location"),
    onlineUrl: text("online_url"),
    registrationUrl: text("registration_url"),
    organizer: text("organizer"),
    category: text("category").notNull().default("other"),
    /** Teme (1–2) i format (jedan) iz src/lib/tags.ts. */
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    /** Rok prijave na događaj: veza na događaj iz istog maila. Feed ih prikazuje kao jednu objavu. */
    eventId: uuid("event_id").references((): AnyPgColumn => items.id, { onDelete: "set null" }),
    /** Plakat iz privitka maila. */
    posterId: uuid("poster_id").references(() => posters.id, { onDelete: "set null" }),
    confidence: real("confidence").notNull().default(1),
    status: text("status").$type<ItemStatus>().notNull().default("published"),
    dedupeKey: text("dedupe_key").notNull(),
    /** Raste pri svakoj izmjeni da kalendari ažuriraju, a ne dupliciraju događaj. */
    sequence: integer("sequence").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("items_dedupe_uid").on(t.communityId, t.dedupeKey),
    index("items_starts_idx").on(t.startsAt),
    // Kalendar jedne zajednice: nadolazeće stavke poredane po početku.
    index("items_community_starts_idx").on(t.communityId, t.startsAt),
    index("items_tags_idx").using("gin", t.tags),
    index("items_event_idx").on(t.eventId),
  ],
);

/** Plakat (smanjena slika iz privitka). Isti sadržaj sprema se jednom. */
export const posters = pgTable("posters", {
  id: uuid("id").primaryKey().defaultRandom(),
  sha256: text("sha256").notNull().unique(),
  contentType: text("content_type").notNull(),
  width: integer("width"),
  height: integer("height"),
  bytes: bytea("bytes").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/**
 * Privitci maila koji nije stigao preko Resenda (opći ulaz, testni mail iz administracije).
 * Resendove privitke dohvaćamo iz njihovog API-ja, pa se ne spremaju.
 */
export const messageFiles = pgTable("message_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageId: uuid("message_id")
    .notNull()
    .references(() => messages.id, { onDelete: "cascade" }),
  filename: text("filename").notNull().default(""),
  contentType: text("content_type").notNull(),
  data: bytea("data").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/**
 * Mjerenje izgleda feeda (popis / objave / mjesec). Bez osobnih podataka: posjetitelj je
 * sažetak IP adrese i preglednika s tajnom koja vrijedi jedan dan (daily_salts).
 */
export const feedEvents = pgTable(
  "feed_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Dan po zagrebačkom vremenu, "YYYY-MM-DD". */
    day: text("day").notNull(),
    /** "assign" (prva dodjela izgleda), "view", "switch", "open". */
    kind: text("kind").notNull(),
    layout: text("layout").notNull(),
    fromLayout: text("from_layout"),
    page: text("page").notNull(),
    itemId: uuid("item_id"),
    visitor: text("visitor").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("feed_events_day_idx").on(t.day)],
);

/** Dnevna tajna za anonimni ključ posjetitelja; stara se briše. */
export const dailySalts = pgTable("daily_salts", {
  day: text("day").primaryKey(),
  salt: text("salt").notNull(),
});

/** Korisnički račun (prijava putem Googlea). Uloga "organizacija" proizlazi iz tablice communityManagers. */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  googleSub: text("google_sub").notNull().unique(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  role: text("role").$type<"user" | "admin">().notNull().default("user"),
  /** Tajni dio adrese osobnog kalendara (ICS); može se zamijeniti novim. */
  feedToken: text("feed_token").notNull().unique(),
  /** Povećanjem se poništavaju sve postojeće prijave tog računa. */
  sessionEpoch: integer("session_epoch").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastLoginAt: ts("last_login_at").notNull().defaultNow(),
});

/** Tko upravlja zajednicom. Veže se uz e-mail adresu, pa se može dodijeliti i prije prve prijave. */
export const communityManagers = pgTable(
  "community_managers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("community_managers_uid").on(t.communityId, t.email), index("community_managers_email_idx").on(t.email)],
);

export const userFollows = pgTable(
  "user_follows",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_follows_uid").on(t.userId, t.communityId)],
);

export const userSaved = pgTable(
  "user_saved",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_saved_uid").on(t.userId, t.itemId)],
);

/** Brojači za ograničenje učestalosti (prijave, dolazni mailovi, povratne poruke). */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: ts("window_start").notNull(),
  count: integer("count").notNull().default(0),
});

/** Dnevnik važnih radnji: tko je što potvrdio, sakrio, promijenio. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: ts("at").notNull().defaultNow(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    target: text("target").notNull().default(""),
    detail: text("detail").notNull().default(""),
  },
  (t) => [index("audit_log_at_idx").on(t.at)],
);

/**
 * Posjetitelj je tražio da se organizacija pridruži (pretraga nije našla zajednicu).
 * Isti naziv (bez obzira na velika slova i dijakritike) zbraja zahtjeve.
 */
export const organizationRequests = pgTable("organization_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull().unique(),
  website: text("website").notNull().default(""),
  note: text("note").notNull().default(""),
  /** Adrese onih koji žele obavijest kad se organizacija pridruži (neobavezno, najviše 50). */
  contactEmails: text("contact_emails").array().notNull().default(sql`'{}'::text[]`),
  requestCount: integer("request_count").notNull().default(1),
  status: text("status").$type<"pending" | "done" | "dismissed">().notNull().default("pending"),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastRequestedAt: ts("last_requested_at").notNull().defaultNow(),
});

export type OrganizationRequest = typeof organizationRequests.$inferSelect;
export type User = typeof users.$inferSelect;
export type Community = typeof communities.$inferSelect;
export type SenderRule = typeof senderRules.$inferSelect;
export type CommunityRequest = typeof communityRequests.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
export type Poster = typeof posters.$inferSelect;
