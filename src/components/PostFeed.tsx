"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import type { FeedLayout, TrackPage } from "@/lib/feed-layout";
import type { PostView } from "@/lib/queries";
import { MONTHS_SHORT, WEEKDAYS_SHORT, weekdayOfKey } from "@/lib/time";
import { AddToCalendar } from "./AddToCalendar";
import { CopyButton } from "./CopyButton";
import { ItemDetail } from "./ItemDetail";
import { Sheet } from "./Sheet";
import { track } from "./track";
import { VisendaMark } from "./VisendaMark";

/** Kratki tekst prijave na kartici i u popisu. */
function registrationText(p: PostView): string {
  const r = p.registration;
  if (r.status === "none") return "Nema prijave";
  if (!r.deadline) return "Prijave su otvorene";
  return r.status === "closed" ? `Prijave zatvorene (${r.deadline.replace(/^do /, "rok ")})` : `Prijave ${r.deadline}`;
}

/**
 * Feed objava u jednom od dva izgleda: "popis" (po danima) ili "objave" (kartice kao plakati).
 * Klik na objavu otvara opis s prijavom i dodavanjem u kalendar.
 */
export function PostFeed(props: { posts: PostView[]; layout: FeedLayout; page: TrackPage; todayKey: string; showCommunity: boolean; empty: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? (props.posts.find((p) => p.id === openId) ?? null) : null;
  const show = (p: PostView) => {
    track({ t: "open", l: props.layout, p: props.page, s: p.id });
    setOpenId(p.id);
  };
  const registered = (p: PostView) => track({ t: "register", l: props.layout, p: props.page, s: p.id });

  if (!props.posts.length) return <div className="agenda">{props.empty}</div>;

  return (
    <>
      {props.layout === "popis" ? (
        <PostList posts={props.posts} todayKey={props.todayKey} showCommunity={props.showCommunity} onOpen={show} />
      ) : (
        <PostCards posts={props.posts} onOpen={show} onRegister={registered} />
      )}
      <Sheet
        open={!!open}
        onClose={() => setOpenId(null)}
        label={open?.title ?? "Opis"}
        footer={open ? <AddToCalendar key={open.id} links={open.links} itemId={open.id} /> : null}
      >
        {open ? (
          <>
            <ItemDetail item={open} onRegister={() => registered(open)} />
            <p className="small muted" style={{ marginTop: 16 }}>
              <Link href={`/d/${open.id}`}>Otvori kao stranicu</Link>
              {" · "}
              <CopyButton text={open.pageUrl} label="Kopiraj poveznicu" className="linklike" />
            </p>
          </>
        ) : null}
      </Sheet>
    </>
  );
}

function PostList(props: { posts: PostView[]; todayKey: string; showCommunity: boolean; onOpen: (p: PostView) => void }) {
  const days = useMemo(() => {
    const map = new Map<string, PostView[]>();
    for (const p of props.posts) {
      const list = map.get(p.dayKey);
      if (list) list.push(p);
      else map.set(p.dayKey, [p]);
    }
    return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  }, [props.posts]);

  return (
    <div className="agenda" data-izgled="popis">
      {days.map(([key, list]) => {
        const [, month, day] = key.split("-").map(Number);
        return (
          <section key={key} className={key === props.todayKey ? "day day--today" : "day"}>
            <div className="day__date">
              <span className="day__num">{day}</span>
              <span className="day__wd">{key === props.todayKey ? "danas" : WEEKDAYS_SHORT[weekdayOfKey(key)]}</span>
              <span className="day__mo">{MONTHS_SHORT[month - 1]}</span>
            </div>
            <ul className="day__list">
              {list.map((p) => (
                <li key={p.id}>
                  <button type="button" className={p.isCall ? "entry entry--rok" : "entry"} onClick={() => props.onOpen(p)}>
                    <span className="entry__time">
                      {p.isCall ? (
                        <>
                          <span className="rok">rok</span>
                          {p.timeLabel ? <small>{p.timeLabel}</small> : null}
                        </>
                      ) : /^\d/.test(p.timeLabel) ? (
                        p.timeLabel
                      ) : (
                        <small>{p.timeLabel}</small>
                      )}
                    </span>
                    <span>
                      <span className="entry__title">{p.title}</span>
                      <span className="entry__meta">
                        {props.showCommunity ? <b>{p.communityName}</b> : null}
                        {props.showCommunity && (p.location || p.categoryLabel) ? " · " : null}
                        {p.location ?? p.categoryLabel}
                      </span>
                      {!p.isCall && p.registration.deadline ? (
                        <span className={p.registration.status === "closed" ? "entry__reg entry__reg--closed" : "entry__reg"}>{registrationText(p)}</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function PostCards(props: { posts: PostView[]; onOpen: (p: PostView) => void; onRegister: (p: PostView) => void }) {
  return (
    <ol className="posts" data-izgled="objave">
      {props.posts.map((p) => (
        <li key={p.id}>
          <article className={p.isCall ? "post post--rok" : "post"} aria-labelledby={`post-${p.id}`}>
            <button type="button" className="post__media" tabIndex={-1} aria-hidden="true" onClick={() => props.onOpen(p)}>
              {p.posterUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- plakat dolazi iz naše baze, veličina je već prilagođena
                <img className="post__poster" src={p.posterUrl} alt="" loading="lazy" decoding="async" />
              ) : (
                <span className="post__logo">
                  <VisendaMark size={88} />
                  <span className="post__logo-name">{p.communityName}</span>
                </span>
              )}
            </button>
            <div className="post__body">
              <div className="post__org">
                <VisendaMark size={22} />
                <b>{p.communityName}</b>
                {p.categoryLabel ? <span className="post__format">{p.categoryLabel}</span> : null}
              </div>
              <h3 className="post__title" id={`post-${p.id}`}>
                <button type="button" onClick={() => props.onOpen(p)}>
                  {p.title}
                </button>
              </h3>
              {p.summary ? <p className="post__summary">{p.summary}</p> : null}
              <dl className="post__facts">
                <div>
                  <dt>{p.isCall ? "Rok" : "Datum"}</dt>
                  <dd>{p.dateLabel}</dd>
                </div>
                <div>
                  <dt>Vrijeme</dt>
                  <dd>{p.timeRange || (p.isCall ? "do kraja dana" : "nije navedeno")}</dd>
                </div>
                <div>
                  <dt>Mjesto</dt>
                  <dd>{p.place ?? "nije navedeno"}</dd>
                </div>
                <div>
                  <dt>Prijava</dt>
                  <dd className={p.registration.status === "closed" ? "is-closed" : p.registration.status === "open" ? "is-open" : undefined}>
                    {p.isCall ? (p.registration.deadline ? `Prijave ${p.registration.deadline}` : "Prijave su otvorene") : registrationText(p)}
                  </dd>
                </div>
              </dl>
              <div className="post__actions">
                {p.registration.url && p.registration.status !== "closed" ? (
                  <a className="btn" href={p.registration.url} target="_blank" rel="noopener noreferrer nofollow" onClick={() => props.onRegister(p)}>
                    Prijavi se
                  </a>
                ) : p.registration.status === "open" ? (
                  <span className="small muted">Poveznica na prijavu nije navedena</span>
                ) : null}
                <button type="button" className="btn btn--quiet" onClick={() => props.onOpen(p)}>
                  Detalji
                </button>
              </div>
            </div>
          </article>
        </li>
      ))}
    </ol>
  );
}
