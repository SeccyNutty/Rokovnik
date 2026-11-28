import { setItemTagsAction } from "@/app/community-actions";
import { formatOf, tagLabel, themesOf } from "@/lib/tags";
import { SubmitButton } from "./SubmitButton";
import { TagCheckboxes } from "./TagCheckboxes";

/** Teme i format jedne objave u tablici: prikaz i ispravak (administrator ili upravitelj zajednice). */
export function ItemTagsEditor({ itemId, tags, from }: { itemId: string; tags: string[]; from: "admin" | "organizacija" }) {
  const format = formatOf(tags);
  const themes = themesOf(tags);
  return (
    <details className="tagedit">
      <summary>
        {format ? <b>{tagLabel(format)}</b> : "bez formata"}
        {themes.length ? ` · ${themes.map(tagLabel).join(", ")}` : ""}
      </summary>
      <form action={setItemTagsAction}>
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="povratak" value={from} />
        <TagCheckboxes name="tags" selected={tags} idPrefix={`it-${itemId.slice(0, 8)}`} forItem />
        <SubmitButton className="btn btn--small" pending="Spremam…">
          Spremi
        </SubmitButton>
      </form>
    </details>
  );
}
