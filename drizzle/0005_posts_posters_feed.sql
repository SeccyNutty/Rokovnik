-- Teme i formati umjesto oznaka; rok prijave vezan uz događaj; plakati; privitci izvan Resenda; mjerenje izgleda feeda.
WITH "map"("old", "new", "is_format") AS (VALUES
  ('predavanje', 'predavanje', true), ('radionica', 'radionica', true), ('tecaj', 'tecaj', true),
  ('cjelozivotno', 'tecaj', true), ('stipendija', 'prijava', true), ('natjecaj', 'prijava', true),
  ('eu-fondovi', 'prijava', true), ('mobilnost', 'prijava', true), ('hackathon', 'hackathon', true),
  ('sajam', 'sajam', true),
  ('jezici', 'jezici', false), ('okolis', 'okolis', false), ('poljoprivreda', 'okolis', false),
  ('karijera', 'poduzetnistvo', false), ('psiholoska-podrska', 'zdravlje', false),
  ('ukljucivost', 'drustvene', false), ('kultura', 'kultura', false), ('sport', 'sport', false)
)
UPDATE "items" AS i SET "tags" =
  (coalesce((
    SELECT array_agg(x."new" ORDER BY x."ord") FROM (
      SELECT DISTINCT ON (m."new") m."new", u."ord"
      FROM unnest(i."tags") WITH ORDINALITY AS u("t", "ord") JOIN "map" AS m ON m."old" = u."t"
      WHERE NOT m."is_format"
      ORDER BY m."new", u."ord"
    ) AS x
  ), '{}'::text[]))[1:2]
  || ARRAY[coalesce(
    (SELECT m."new" FROM unnest(i."tags") WITH ORDINALITY AS u("t", "ord") JOIN "map" AS m ON m."old" = u."t"
      WHERE m."is_format" ORDER BY u."ord" LIMIT 1),
    CASE
      WHEN i."kind" = 'deadline' THEN 'prijava'
      WHEN i."category" = 'workshop' THEN 'radionica'
      WHEN i."category" = 'hackathon' THEN 'hackathon'
      WHEN i."category" = 'competition' THEN 'natjecanje'
      WHEN i."category" = 'fair' THEN 'sajam'
      WHEN i."category" IN ('scholarship', 'call') THEN 'prijava'
      WHEN i."category" = 'social' THEN 'druzenje'
      ELSE 'predavanje'
    END)]::text[];--> statement-breakpoint
WITH "map"("old", "new") AS (VALUES
  ('predavanje', 'predavanje'), ('radionica', 'radionica'), ('tecaj', 'tecaj'), ('cjelozivotno', 'tecaj'),
  ('stipendija', 'prijava'), ('natjecaj', 'prijava'), ('eu-fondovi', 'prijava'), ('mobilnost', 'prijava'),
  ('hackathon', 'hackathon'), ('sajam', 'sajam'), ('jezici', 'jezici'), ('okolis', 'okolis'),
  ('poljoprivreda', 'okolis'), ('karijera', 'poduzetnistvo'), ('psiholoska-podrska', 'zdravlje'),
  ('ukljucivost', 'drustvene'), ('kultura', 'kultura'), ('sport', 'sport')
)
UPDATE "communities" AS c SET "topic_tags" = coalesce(
  (SELECT array_agg(DISTINCT m."new") FROM unnest(c."topic_tags") AS u("t") JOIN "map" AS m ON m."old" = u."t"),
  '{}'::text[])
  WHERE c."kind" = 'topic';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "posters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sha256" text NOT NULL,
	"content_type" text NOT NULL,
	"width" integer,
	"height" integer,
	"bytes" bytea NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "posters_sha256_unique" UNIQUE("sha256")
);--> statement-breakpoint
ALTER TABLE "posters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "event_id" uuid REFERENCES "items"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "poster_id" uuid REFERENCES "posters"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "items_event_idx" ON "items" ("event_id");--> statement-breakpoint
UPDATE "items" AS d SET "event_id" = e."id"
  FROM "items" AS e
  WHERE d."kind" = 'deadline' AND e."kind" = 'event' AND d."message_id" IS NOT NULL AND d."message_id" = e."message_id"
    AND d."community_id" = e."community_id"
    AND (SELECT count(*) FROM "items" AS x WHERE x."message_id" = d."message_id" AND x."kind" = 'event') = 1;--> statement-breakpoint
UPDATE "items" AS d SET "tags" = e."tags" FROM "items" AS e WHERE d."event_id" = e."id";--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "message_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
	"filename" text DEFAULT '' NOT NULL,
	"content_type" text NOT NULL,
	"data" bytea NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "message_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "feed_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day" text NOT NULL,
	"kind" text NOT NULL,
	"layout" text NOT NULL,
	"from_layout" text,
	"page" text NOT NULL,
	"item_id" uuid,
	"visitor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "feed_events_day_idx" ON "feed_events" ("day");--> statement-breakpoint
ALTER TABLE "feed_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daily_salts" (
	"day" text PRIMARY KEY NOT NULL,
	"salt" text NOT NULL
);--> statement-breakpoint
ALTER TABLE "daily_salts" ENABLE ROW LEVEL SECURITY;
