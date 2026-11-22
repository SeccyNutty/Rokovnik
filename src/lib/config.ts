/** Ime sustava, na jednom mjestu. Latinski: „ono što vrijedi posjetiti”. */
export const APP_NAME = "Visenda";
/** Padeži imena za tekstove: „administrator Visende”, „na Visendi”, „u Visendu”. */
export const APP = { name: APP_NAME, gen: "Visende", dat: "Visendi", acc: "Visendu", loc: "Visendi", ins: "Visendom" } as const;
export const APP_TAGLINE = "Ono što vrijedi posjetiti";
export const TZ = "Europe/Zagreb";

export const isProd = process.env.NODE_ENV === "production";

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Tajna za potpisivanje kolačića i poveznica za potvrdu. */
export function appSecret(): string {
  const s = process.env.APP_SECRET;
  if (s && s.length >= 32) return s;
  if (isProd) throw new Error("APP_SECRET nije postavljen ili je prekratak (najmanje 32 znaka).");
  return "visenda-dev-secret-not-for-production";
}

/** Lozinka administratora. U razvoju je zadana "visenda", u produkciji mora biti postavljena. */
export function adminPassword(): string | null {
  const p = process.env.ADMIN_PASSWORD;
  if (p) return p;
  return isProd ? null : "visenda";
}

/** Google računi koji su administratori (ADMIN_EMAILS, uz ADMIN_EMAIL). */
export function adminEmails(): string[] {
  const all = new Set(list(process.env.ADMIN_EMAILS));
  const one = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (one) all.add(one);
  return [...all];
}

/** Kamo se šalju zahtjevi za nove zajednice. */
export function adminEmail(): string | null {
  return process.env.ADMIN_EMAIL?.trim().toLowerCase() || null;
}

/**
 * Adrese kojima vjerujemo kad prosljeđuju tuđe mailove: za njih se zajednica
 * određuje prema izvornom pošiljatelju iz proslijeđene poruke.
 */
export function forwarderEmails(): string[] {
  const all = new Set(list(process.env.FORWARDER_EMAILS));
  const admin = adminEmail();
  if (admin) all.add(admin);
  return [...all];
}

/** Adresa na koju organizacije šalju mailove (prikazuje se na stranici "Objavi događaj"). */
export function inboundAddress(): string | null {
  return process.env.INBOUND_ADDRESS?.trim() || null;
}

/** Javna adresa aplikacije, bez kose crte na kraju. */
export function configuredBaseUrl(): string | null {
  const u = process.env.APP_URL || process.env.URL || process.env.DEPLOY_PRIME_URL;
  return u ? u.replace(/\/+$/, "") : null;
}
