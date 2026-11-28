import { getPoster } from "@/lib/posters";

/** Plakat objave. Sadržaj pod jednim id-om se nikad ne mijenja, pa se smije dugo čuvati. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const poster = await getPoster(id);
  if (!poster) return new Response("Plakat ne postoji.", { status: 404 });
  return new Response(new Uint8Array(poster.bytes), {
    headers: {
      "Content-Type": poster.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Length": String(poster.bytes.length),
    },
  });
}
