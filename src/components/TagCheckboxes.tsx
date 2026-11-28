import { FORMATS, MAX_THEMES, THEMES } from "@/lib/tags";

/**
 * Izbor tema i formata kvačicama; obje skupine šalju se pod istim imenom. Za objavu vrijedi
 * najviše 2 teme i jedan format (višak se pri spremanju odbacuje); tematska zajednica smije više.
 */
export function TagCheckboxes({ name, selected, idPrefix, forItem = false }: { name: string; selected: string[]; idPrefix: string; forItem?: boolean }) {
  const group = (title: string, list: readonly { key: string; label: string }[], hint: string) => (
    <fieldset className="tagpick__group">
      <legend>
        {title} <span className="muted">{hint}</span>
      </legend>
      <div className="tagpick">
        {list.map((t) => (
          <label key={t.key} className="tagpick__item" htmlFor={`${idPrefix}-${t.key}`}>
            <input
              id={`${idPrefix}-${t.key}`}
              type={forItem && list === FORMATS ? "radio" : "checkbox"}
              name={name}
              value={t.key}
              defaultChecked={selected.includes(t.key)}
            />
            <span>{t.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div className="tagpick__wrap">
      {group("Teme", THEMES, forItem ? `(najviše ${MAX_THEMES})` : "(bilo koja od odabranih)")}
      {group("Format", FORMATS, forItem ? "(jedan)" : "(bilo koji od odabranih)")}
    </div>
  );
}
