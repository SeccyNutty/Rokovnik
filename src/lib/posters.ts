import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { posters } from "@/db/schema";

/**
 * Plakati iz privitaka maila. Od slika u mailu biramo najveću dovoljno veliku (male slike su
 * najčešće logotipi iz potpisa), smanjujemo je i spremamo kao WebP. PDF plakati se zasad
 * ne pretvaraju u sliku.
 */

export type PosterInput = { filename: string; contentType: string; dataBase64: string };

const IMAGE = /^image\/(jpeg|png|webp)$/;
/** Manja strana slike ispod ovoga nije plakat (logo, ikona). */
const MIN_SIDE = 300;
/** Bez sharpa (rezerva): najmanja i najveća veličina datoteke koju spremamo neobrađenu. */
const MIN_BYTES = 15 * 1024;
const MAX_RAW_BYTES = 1_500_000;

type Sharp = typeof import("sharp").default;
let sharpLoad: Promise<Sharp | null> | null = null;

/** sharp je izvorni modul; ako se na nekom poslužitelju ne učita, radi rezerva bez obrade. */
function loadSharp(): Promise<Sharp | null> {
  sharpLoad ??= import("sharp")
    .then((m) => m.default)
    .catch((e) => {
      console.error("sharp nije dostupan, plakati se spremaju neobrađeni:", e);
      return null;
    });
  return sharpLoad;
}

export type PreparedPoster = { contentType: string; bytes: Buffer; width: number | null; height: number | null };

/** Odabire plakat među privitcima i priprema ga za spremanje. */
export async function preparePoster(files: PosterInput[]): Promise<PreparedPoster | null> {
  const images = files.filter((f) => IMAGE.test(f.contentType)).map((f) => ({ ...f, buf: Buffer.from(f.dataBase64, "base64") }));
  if (!images.length) return null;
  const sharp = await loadSharp();

  if (!sharp) {
    const best = images.filter((i) => i.buf.length >= MIN_BYTES && i.buf.length <= MAX_RAW_BYTES).sort((a, b) => b.buf.length - a.buf.length)[0];
    return best ? { contentType: best.contentType, bytes: best.buf, width: null, height: null } : null;
  }

  let best: { buf: Buffer; area: number } | null = null;
  for (const img of images) {
    try {
      const meta = await sharp(img.buf).metadata();
      const [w, h] = meta.orientation && meta.orientation >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
      if (!w || !h || Math.min(w, h) < MIN_SIDE) continue;
      if (!best || w * h > best.area) best = { buf: img.buf, area: w * h };
    } catch {
      // Oštećena ili nepodržana slika: preskačemo je.
    }
  }
  if (!best) return null;
  const { data, info } = await sharp(best.buf)
    .rotate()
    .resize({ width: 1000, height: 1500, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });
  return { contentType: "image/webp", bytes: data, width: info.width, height: info.height };
}

/** Sprema plakat (isti sadržaj samo jednom) i vraća njegov id. */
export async function storePoster(p: PreparedPoster): Promise<string> {
  const db = await getDb();
  const sha256 = createHash("sha256").update(p.bytes).digest("hex");
  const [row] = await db
    .insert(posters)
    .values({ sha256, contentType: p.contentType, width: p.width, height: p.height, bytes: p.bytes })
    .onConflictDoNothing()
    .returning({ id: posters.id });
  if (row) return row.id;
  const [existing] = await db.select({ id: posters.id }).from(posters).where(eq(posters.sha256, sha256));
  return existing.id;
}

/** Plakat iz privitaka ili null. Greška nikad ne ruši obradu maila. */
export async function posterFromAttachments(files: PosterInput[]): Promise<string | null> {
  try {
    const prepared = await preparePoster(files);
    return prepared ? await storePoster(prepared) : null;
  } catch (e) {
    console.error("Plakat nije spremljen:", e);
    return null;
  }
}

export async function getPoster(id: string): Promise<{ contentType: string; bytes: Buffer } | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const db = await getDb();
  const [row] = await db.select({ contentType: posters.contentType, bytes: posters.bytes }).from(posters).where(eq(posters.id, id));
  return row ?? null;
}

export const posterUrl = (id: string) => `/plakat/${id}`;
