import { apiJson, apiOptions } from "@/lib/api";
import { FORMATS, THEMES } from "@/lib/tags";

/** GET /api/v1/oznake: teme i formati koje objave mogu imati. */
export function GET() {
  const list = (xs: readonly { key: string; label: string }[]) => xs.map((t) => ({ kljuc: t.key, naziv: t.label }));
  return apiJson({ teme: list(THEMES), formati: list(FORMATS), oznake: [...list(THEMES), ...list(FORMATS)] });
}

export const OPTIONS = apiOptions;
