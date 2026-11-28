import type { ItemView, PostView } from "@/lib/queries";

const isPost = (item: ItemView | PostView): item is PostView => "registration" in item;

/**
 * Opis jedne objave: koristi se u prozoru s opisom i na zasebnoj stranici. Za objavu iz feeda
 * (događaj s rokom prijave ili samostalni poziv) prikazuje i prijavu: rok i poveznicu.
 */
export function ItemDetail({ item, heading = "h2", onRegister }: { item: ItemView | PostView; heading?: "h1" | "h2"; onRegister?: () => void }) {
  const H = heading;
  const text = item.description || item.summary;
  const post = isPost(item) ? item : null;
  const isRok = post ? post.isCall : item.kind === "deadline";
  const reg = post?.registration;
  return (
    <article className={isRok ? "detail detail--rok" : "detail"}>
      {item.posterUrl ? (
        <div className="detail__poster">
          {/* eslint-disable-next-line @next/next/no-img-element -- plakat dolazi iz naše baze, veličina je već prilagođena */}
          <img src={item.posterUrl} alt={`Plakat: ${item.title}`} decoding="async" />
        </div>
      ) : null}
      <div className="detail__kind">
        {isRok ? <span className="rok">rok</span> : null}
        <span>
          {item.categoryLabel ? `${item.categoryLabel} · ` : ""}
          {item.communityName}
        </span>
      </div>
      <H className="detail__title">{item.title}</H>
      <dl className="facts">
        <div>
          <dt>{isRok ? "Rok" : "Kada"}</dt>
          <dd>{item.when}</dd>
        </div>
        {item.location ? (
          <div>
            <dt>Gdje</dt>
            <dd>{item.location}</dd>
          </div>
        ) : null}
        {item.onlineUrl ? (
          <div>
            <dt>Online</dt>
            <dd>
              <a href={item.onlineUrl} target="_blank" rel="noopener noreferrer nofollow">
                Otvori poveznicu
              </a>
            </dd>
          </div>
        ) : null}
        {reg && !post?.isCall ? (
          <div>
            <dt>Prijava</dt>
            <dd>
              {reg.status === "none"
                ? "Nema prijave"
                : reg.deadlineLong
                  ? reg.status === "closed"
                    ? `Prijave su zatvorene (rok: ${reg.deadlineLong})`
                    : `Do ${reg.deadlineLong}`
                  : "Prijave su otvorene"}
            </dd>
          </div>
        ) : null}
        {item.organizer ? (
          <div>
            <dt>Organizira</dt>
            <dd>{item.organizer}</dd>
          </div>
        ) : null}
      </dl>
      {text ? <p className="detail__text">{text}</p> : null}
      {item.themes.length || item.format ? (
        <ul className="tags" aria-label="Teme i format">
          {item.format ? (
            <li>
              <a className="tag-pill tag-pill--format" href={`/?format=${item.format.key}`}>
                {item.format.label}
              </a>
            </li>
          ) : null}
          {item.themes.map((t) => (
            <li key={t.key}>
              <a className="tag-pill" href={`/?tema=${t.key}`}>
                {t.label}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {item.unsure ? (
        <p className="detail__unsure">Termin je automatski pročitan iz obavijesti i nije sasvim siguran. Provjeri ga kod organizatora.</p>
      ) : null}
      {item.registrationUrl && reg?.status !== "closed" ? (
        <div className="detail__actions">
          <a className="btn btn--quiet" href={item.registrationUrl} target="_blank" rel="noopener noreferrer nofollow" onClick={onRegister}>
            Otvori prijavu
          </a>
        </div>
      ) : null}
    </article>
  );
}
