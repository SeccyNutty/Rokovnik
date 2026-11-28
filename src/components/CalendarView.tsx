import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { baseUrl } from "@/lib/base-url";
import { isFeedLayout, LAYOUT_COOKIE, randomLayout, type FeedLayout, type TrackPage, type ViewLayout } from "@/lib/feed-layout";
import { listFacetCounts, listItems, listPosts, listUpcoming, toPostView, toView } from "@/lib/queries";
import { isFormat, isTheme, tagLabel, type TopicRule } from "@/lib/tags";
import { addDays, dateKey, formatDateLong, isValidDateKey, MONTHS_NOMINATIVE, WEEKDAYS_SHORT, weekdayOfKey, zonedToUtc } from "@/lib/time";
import { Agenda } from "./Agenda";
import { IconNext, IconPrev } from "./icons";
import { LayoutTracker } from "./LayoutTracker";
import { LinkHint } from "./LinkHint";
import { PostFeed } from "./PostFeed";

export type SearchParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function hrefWith(basePath: string, params: SearchParams, changes: Record<string, string | null>, hash = ""): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || k in changes) continue;
    for (const x of Array.isArray(v) ? v : [v]) q.append(k, x);
  }
  for (const [k, v] of Object.entries(changes)) if (v) q.set(k, v);
  const s = q.toString();
  return `${basePath}${s ? `?${s}` : ""}${hash}`;
}

/**
 * Feed objava (popis ili kartice) i mjesečni kalendar, s filtrima tema, formata i otvorenih
 * prijava. Stanje filtara je u adresi, pa radi i bez JavaScripta; izgled feeda pamti kolačić.
 *
 * Ugrađeni kalendar (widget, `external`) ostaje kalendar stavki: događaji i rokovi zasebno,
 * s filtrom "sve / događaji / rokovi".
 */
export async function CalendarView(props: {
  basePath: string;
  params: SearchParams;
  communityIds?: string[];
  /** Pravila tematskih zajednica: objave s njihovim temama i formatima. */
  topics?: TopicRule[];
  /** Pojedinačno spremljene stavke, uz stavke odabranih zajednica. */
  itemIds?: string[];
  showCommunity: boolean;
  empty: ReactNode;
  /** Najviše objava u feedu (zadano 150). */
  limit?: number;
  /** Ugrađeni kalendar: stavke se otvaraju u novoj kartici. */
  external?: boolean;
  /** Sakrij filtre i izbor prikaza (ugrađeni kalendar s fiksnim postavkama). */
  hideControls?: boolean;
  /** Stranica za mjerenje izgleda feeda (nije potrebno za ugrađeni kalendar). */
  page?: TrackPage;
}) {
  const { basePath, params } = props;
  const widget = !!props.external;
  const month = one(params.prikaz) === "mjesec";
  const now = new Date();
  const todayKey = dateKey(now);
  const scope = { communityIds: props.communityIds, topics: props.topics, itemIds: props.itemIds };

  // Ugrađeni kalendar: vrsta (događaji/rokovi), bez tema i formata.
  const vrsta = widget ? one(params.vrsta) : undefined;
  const kind = vrsta === "rokovi" ? "deadline" : vrsta === "dogadaji" ? "event" : undefined;
  const themeParam = widget ? undefined : one(params.tema);
  const formatParam = widget ? undefined : one(params.format);
  const theme = isTheme(themeParam) ? themeParam : undefined;
  const format = isFormat(formatParam) ? formatParam : undefined;
  const openOnly = !widget && one(params.prijave) === "otvorene";

  // Izgled feeda: izbor iz prekidača, zapamćeni izbor ili nasumična dodjela.
  let layout: FeedLayout = "popis";
  if (!widget) {
    const asked = one(params.izgled);
    const saved = (await cookies()).get(LAYOUT_COOKIE)?.value;
    layout = isFeedLayout(asked) ? asked : isFeedLayout(saved) ? saved : randomLayout();
  }
  const viewLayout: ViewLayout = month ? "mjesec" : layout;

  const [origin, facets] = await Promise.all([
    baseUrl(),
    widget || props.hideControls ? Promise.resolve({ themes: [], formats: [] }) : listFacetCounts(scope, now),
  ]);
  // Odabrana tema ili format ostaju u izborniku i kad trenutno nema objava.
  const shownThemes = facets.themes.slice(0, 12);
  if (theme && !shownThemes.some((t) => t.key === theme)) shownThemes.push({ key: theme, n: 0 });
  const shownFormats = facets.formats.slice(0, 12);
  if (format && !shownFormats.some((t) => t.key === format)) shownFormats.push({ key: format, n: 0 });

  const facetRow = (label: string, param: "tema" | "format", list: { key: string; n: number }[], current: string | undefined, all: string) =>
    list.length > 1 || current ? (
      <div className="chips chips--tags" role="group" aria-label={label}>
        <span className="chips__label" aria-hidden="true">
          {label}
        </span>
        <Link className="chip chip--tag" href={hrefWith(basePath, params, { [param]: null, dan: null })} aria-current={!current ? "true" : undefined}>
          {all}
          <LinkHint />
        </Link>
        {list.map((t) => (
          <Link key={t.key} className="chip chip--tag" href={hrefWith(basePath, params, { [param]: t.key, dan: null })} aria-current={current === t.key ? "true" : undefined}>
            {tagLabel(t.key)}
            {t.n ? <span className="chip__n">{t.n}</span> : null}
            <LinkHint />
          </Link>
        ))}
      </div>
    ) : null;

  const reset = { prikaz: null, m: null, dan: null };
  const controls = props.hideControls ? null : widget ? (
    <div className="controls">
      <div className="chips" role="group" aria-label="Vrsta">
        <Link className="chip" href={hrefWith(basePath, params, { vrsta: null, dan: null })} aria-current={!kind ? "true" : undefined}>
          Sve
          <LinkHint />
        </Link>
        <Link className="chip" href={hrefWith(basePath, params, { vrsta: "dogadaji", dan: null })} aria-current={kind === "event" ? "true" : undefined}>
          <span className="chip__dot" />
          Događaji
          <LinkHint />
        </Link>
        <Link className="chip" href={hrefWith(basePath, params, { vrsta: "rokovi", dan: null })} aria-current={kind === "deadline" ? "true" : undefined}>
          <span className="chip__dot chip__dot--rok" />
          Rokovi
          <LinkHint />
        </Link>
      </div>
      <div className="seg" role="group" aria-label="Prikaz">
        <Link href={hrefWith(basePath, params, reset)} aria-current={!month ? "true" : undefined}>
          Popis
          <LinkHint />
        </Link>
        <Link href={hrefWith(basePath, params, { prikaz: "mjesec" })} aria-current={month ? "true" : undefined}>
          Mjesec
          <LinkHint />
        </Link>
      </div>
    </div>
  ) : (
    <div className="controls">
      <div className="seg seg--layout" role="group" aria-label="Izgled">
        <Link href={hrefWith(basePath, params, { ...reset, izgled: "popis" })} aria-current={viewLayout === "popis" ? "true" : undefined}>
          Popis
          <LinkHint />
        </Link>
        <Link href={hrefWith(basePath, params, { ...reset, izgled: "objave" })} aria-current={viewLayout === "objave" ? "true" : undefined}>
          Objave
          <LinkHint />
        </Link>
        <Link href={hrefWith(basePath, params, { prikaz: "mjesec", izgled: null })} aria-current={month ? "true" : undefined}>
          Mjesec
          <LinkHint />
        </Link>
      </div>
      <div className="chips" role="group" aria-label="Prijave">
        <Link
          className="chip"
          href={hrefWith(basePath, params, { prijave: openOnly ? null : "otvorene", dan: null })}
          aria-current={openOnly ? "true" : undefined}
          aria-pressed={openOnly}
        >
          <span className="chip__dot chip__dot--rok" />
          Otvorene prijave
          <LinkHint />
        </Link>
      </div>
      {facetRow("Tema", "tema", shownThemes, theme, "Sve teme")}
      {facetRow("Format", "format", shownFormats, format, "Svi formati")}
    </div>
  );
  const tracker = widget || !props.page ? null : <LayoutTracker layout={viewLayout} page={props.page} />;

  if (!month) {
    if (widget) {
      const rows = await listUpcoming({ ...scope, kind, limit: props.limit ?? 150 }, now);
      return (
        <>
          {controls}
          <Agenda items={rows.map((r) => toView(r, origin, now))} todayKey={todayKey} showCommunity={props.showCommunity} empty={props.empty} external />
        </>
      );
    }
    const posts = await listPosts({ ...scope, theme, format, open: openOnly, limit: props.limit ?? 150 }, now);
    return (
      <>
        {tracker}
        {controls}
        <PostFeed
          posts={posts.map((p) => toPostView(p, origin, now))}
          layout={layout}
          page={props.page ?? "naslovna"}
          todayKey={todayKey}
          showCommunity={props.showCommunity}
          empty={props.empty}
        />
      </>
    );
  }

  // ── Mjesec ──
  const mParam = one(params.m);
  const m = mParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(mParam) ? mParam : todayKey.slice(0, 7);
  const [year, monthNo] = m.split("-").map(Number);
  const firstKey = `${m}-01`;
  const nextMonth = monthNo === 12 ? `${year + 1}-01` : `${year}-${String(monthNo + 1).padStart(2, "0")}`;
  const prevMonth = monthNo === 1 ? `${year - 1}-12` : `${year}-${String(monthNo - 1).padStart(2, "0")}`;
  const lastKey = addDays(`${nextMonth}-01`, -1);
  const gridStart = addDays(firstKey, -weekdayOfKey(firstKey));
  const gridEnd = addDays(lastKey, 6 - weekdayOfKey(lastKey));
  const cells: string[] = [];
  for (let k = gridStart; k <= gridEnd; k = addDays(k, 1)) cells.push(k);

  const rows = await listItems({ ...scope, kind, theme, format, from: zonedToUtc(gridStart), to: zonedToUtc(addDays(gridEnd, 1)), limit: 400 });
  const byDay = new Map<string, typeof rows>();
  for (const r of rows) {
    const start = dateKey(r.startsAt);
    const end = r.endsAt && r.kind === "event" ? dateKey(r.endsAt) : start;
    for (let k = start < gridStart ? gridStart : start; k <= end && k <= gridEnd; k = addDays(k, 1)) {
      const list = byDay.get(k);
      if (list) list.push(r);
      else byDay.set(k, [r]);
    }
  }

  const danParam = one(params.dan);
  let selected = danParam && isValidDateKey(danParam) && danParam >= gridStart && danParam <= gridEnd ? danParam : null;
  if (!selected) {
    if (todayKey >= firstKey && todayKey <= lastKey) selected = todayKey;
    else selected = cells.find((k) => k >= firstKey && k <= lastKey && byDay.has(k)) ?? firstKey;
  }
  const selectedItems = (byDay.get(selected) ?? []).map((r) => ({ ...toView(r, origin, now), dayKey: selected! }));

  return (
    <>
      {tracker}
      {controls}
      <div className="month">
        <div className="month__bar">
          <div className="month__title">
            {MONTHS_NOMINATIVE[monthNo - 1]} {year}.
          </div>
          <div className="month__nav">
            <Link prefetch={false} href={hrefWith(basePath, params, { m: prevMonth, dan: null })} aria-label="Prethodni mjesec">
              <IconPrev />
              <LinkHint />
        </Link>
            <Link prefetch={false} href={hrefWith(basePath, params, { m: nextMonth, dan: null })} aria-label="Sljedeći mjesec">
              <IconNext />
              <LinkHint />
        </Link>
          </div>
        </div>
        <div className="month__grid">
          {WEEKDAYS_SHORT.map((w) => (
            <div key={w} className="month__wd">
              {w}
            </div>
          ))}
          {cells.map((k) => {
            const list = byDay.get(k) ?? [];
            const cls = ["cell", k < firstKey || k > lastKey ? "cell--out" : "", k === todayKey ? "cell--today" : "", k === selected ? "cell--selected" : ""]
              .filter(Boolean)
              .join(" ");
            const label = `${formatDateLong(k)}${list.length ? `, stavki: ${list.length}` : ""}`;
            return (
              <Link key={k} prefetch={false} className={cls} href={hrefWith(basePath, params, { dan: k }, "#dan")} aria-label={label} scroll={false}>
                <span className="cell__num">{Number(k.slice(8))}</span>
                {list.length ? (
                  <>
                    <ul className="cell__items">
                      {list.slice(0, 2).map((r) => (
                        <li key={r.id} className={r.kind === "deadline" ? "is-rok" : undefined}>
                          {r.title}
                        </li>
                      ))}
                    </ul>
                    {list.length > 2 ? <div className="cell__more">još {list.length - 2}</div> : null}
                    <span className="cell__dots">
                      {list.slice(0, 4).map((r) => (
                        <i key={r.id} className={r.kind === "deadline" ? "is-rok" : undefined} />
                      ))}
                    </span>
                  </>
                ) : null}
                <LinkHint />
        </Link>
            );
          })}
        </div>
      </div>
      <h3 className="dayhead" id="dan">
        {formatDateLong(selected)}
      </h3>
      <Agenda
        items={selectedItems}
        todayKey={todayKey}
        showCommunity={props.showCommunity}
        external={props.external}
        empty={<div className="empty"><p>Za ovaj dan nema objava.</p></div>}
      />
    </>
  );
}
