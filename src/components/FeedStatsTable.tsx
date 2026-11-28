import type { FeedStats, LayoutTotals } from "@/lib/feed-stats";
import { formatDateShort } from "@/lib/time";

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1).replace(".", ",")} %` : "–");

/** Usporedba izgleda feeda (popis i objave) za administraciju. */
export function FeedStatsTable({ stats }: { stats: FeedStats }) {
  const { popis, objave, mjesec } = stats.totals;
  const row = (label: string, get: (t: LayoutTotals) => string | number, note?: string) => (
    <tr>
      <th scope="row">
        {label}
        {note ? <div className="small muted">{note}</div> : null}
      </th>
      <td className="num">{get(popis)}</td>
      <td className="num">{get(objave)}</td>
    </tr>
  );
  return (
    <>
      <div className="paper tablewrap">
        <table className="table">
          <caption className="sr-only">Usporedba izgleda feeda, zadnjih {stats.days} dana</caption>
          <thead>
            <tr>
              <th scope="col">Zadnjih {stats.days} dana</th>
              <th scope="col" className="num">
                Popis
              </th>
              <th scope="col" className="num">
                Objave
              </th>
            </tr>
          </thead>
          <tbody>
            {row("Otvaranja objave po prikazu", (t) => pct(t.opens, t.views), "glavna usporedba: koliko izgled potiče na klik")}
            {row("Klik na prijavu po prikazu", (t) => pct(t.registers, t.views))}
            {row("Prikazi feeda", (t) => t.views)}
            {row("Posjetitelji", (t) => t.visitors, "jedinstveni po danu, zbrojeno")}
            {row("Otvaranja objava", (t) => t.opens)}
            {row("Klikovi na prijavu", (t) => t.registers)}
            {row("Dodijeljeno novim posjetiteljima", (t) => t.assigned, "trebalo bi biti otprilike pola-pola")}
            {row("Prešli na ovaj izgled", (t) => t.switchedIn)}
            {row("Napustili ovaj izgled", (t) => t.switchedOut)}
          </tbody>
        </table>
      </div>
      <p className="note">
        Mjesečni prikaz: {mjesec.views} prikaza. Mjeri se anonimno (bez kolačića za praćenje i bez osobnih podataka); zapisi se brišu nakon 90 dana.
      </p>
      {stats.daily.length ? (
        <details className="paper paper--pad">
          <summary>Po danima</summary>
          <div className="tablewrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Dan</th>
                  <th scope="col" className="num">Popis: prikazi</th>
                  <th scope="col" className="num">Popis: otvaranja</th>
                  <th scope="col" className="num">Objave: prikazi</th>
                  <th scope="col" className="num">Objave: otvaranja</th>
                </tr>
              </thead>
              <tbody>
                {stats.daily.map((d) => (
                  <tr key={d.day}>
                    <td>{formatDateShort(d.day)}</td>
                    <td className="num">{d.popis.views}</td>
                    <td className="num">{d.popis.opens}</td>
                    <td className="num">{d.objave.views}</td>
                    <td className="num">{d.objave.opens}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </>
  );
}
