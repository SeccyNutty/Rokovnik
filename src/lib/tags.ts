/**
 * Teme i formati objava. Popisi su fiksni, da se objave različitih organizacija mogu
 * pouzdano filtrirati i skupljati u tematske zajednice (npr. svi hackathoni na jednom mjestu).
 *
 * Objava ima 1–2 teme i točno jedan format. U bazi su zajedno u stupcu items.tags
 * (ključevi tema i formata se ne preklapaju), pa za filtre vrijedi isti GIN indeks.
 * AI ih dodjeljuje pri čitanju maila; organizacija i administrator ih mogu ispraviti.
 */
export const THEMES = [
  { key: "stem", label: "STEM" },
  { key: "digitalno", label: "Digitalno i AI" },
  { key: "drustvene", label: "Društvene i humanističke znanosti" },
  { key: "poduzetnistvo", label: "Poduzetništvo i karijera" },
  { key: "kultura", label: "Umjetnost i kultura" },
  { key: "zdravlje", label: "Zdravlje i psihologija" },
  { key: "okolis", label: "Okoliš i održivost" },
  { key: "jezici", label: "Jezici" },
  { key: "sport", label: "Sport" },
] as const;

export const FORMATS = [
  { key: "predavanje", label: "Predavanje" },
  { key: "radionica", label: "Radionica" },
  { key: "hackathon", label: "Hackathon" },
  { key: "panel", label: "Panel rasprava" },
  { key: "suceljavanje", label: "Sučeljavanje" },
  { key: "konferencija", label: "Konferencija" },
  { key: "sajam", label: "Sajam i smotra" },
  { key: "natjecanje", label: "Natjecanje" },
  { key: "tecaj", label: "Tečaj" },
  { key: "druzenje", label: "Druženje" },
  /** Poziv bez događaja: stipendija, natječaj, EU poziv, razmjena… */
  { key: "prijava", label: "Prijava" },
] as const;

export type ThemeKey = (typeof THEMES)[number]["key"];
export type FormatKey = (typeof FORMATS)[number]["key"];
export type TagKey = ThemeKey | FormatKey;

export const THEME_KEYS = THEMES.map((t) => t.key) as unknown as readonly [ThemeKey, ...ThemeKey[]];
export const FORMAT_KEYS = FORMATS.map((t) => t.key) as unknown as readonly [FormatKey, ...FormatKey[]];
export const TAG_KEYS = [...THEME_KEYS, ...FORMAT_KEYS] as unknown as readonly [TagKey, ...TagKey[]];
export const MAX_THEMES = 2;

const THEME_SET = new Set<string>(THEME_KEYS);
const FORMAT_SET = new Set<string>(FORMAT_KEYS);
const LABELS = new Map<string, string>([...THEMES, ...FORMATS].map((t) => [t.key, t.label]));

export function tagLabel(key: string): string {
  return LABELS.get(key) ?? key;
}

export const isTheme = (key: unknown): key is ThemeKey => typeof key === "string" && THEME_SET.has(key);
export const isFormat = (key: unknown): key is FormatKey => typeof key === "string" && FORMAT_SET.has(key);
export const isTag = (key: unknown): key is TagKey => isTheme(key) || isFormat(key);

export const themesOf = (tags: readonly string[] | null | undefined): ThemeKey[] => (tags ?? []).filter(isTheme);
export const formatOf = (tags: readonly string[] | null | undefined): FormatKey | null => (tags ?? []).find(isFormat) ?? null;

function keysFrom(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[,\s]+/) : [];
  return list.map((raw) => (typeof raw === "string" ? raw.trim().toLowerCase() : "")).filter(Boolean);
}

/** Očisti teme: samo poznate, bez ponavljanja, najviše `max`. */
export function cleanThemes(input: unknown, max = MAX_THEMES): ThemeKey[] {
  const out: ThemeKey[] = [];
  for (const key of keysFrom(input)) {
    if (isTheme(key) && !out.includes(key)) out.push(key);
    if (out.length >= max) break;
  }
  return out;
}

/** Prvi poznati format iz ulaza ili null. */
export function cleanFormat(input: unknown): FormatKey | null {
  return keysFrom(input).find(isFormat) ?? null;
}

/** Spremljeni oblik: teme, pa format. */
export function composeTags(themes: readonly ThemeKey[], format: FormatKey | null): TagKey[] {
  return [...themes.slice(0, MAX_THEMES), ...(format ? [format] : [])];
}

/** Očisti mješoviti popis (npr. iz obrasca): najviše 2 teme i jedan format. */
export function cleanTags(input: unknown): TagKey[] {
  const keys = keysFrom(input);
  return composeTags(cleanThemes(keys), cleanFormat(keys));
}

/** Pravilo tematske zajednice: objava mora imati jednu od tema (ako su zadane) I jedan od formata (ako su zadani). */
export type TopicRule = { themes: ThemeKey[]; formats: FormatKey[] };

export function topicRule(topicTags: readonly string[]): TopicRule {
  return { themes: topicTags.filter(isTheme), formats: topicTags.filter(isFormat) };
}

/** Sve teme i formati tematske zajednice (za obrasce), bez ograničenja broja. */
export function cleanTopicTags(input: unknown): TagKey[] {
  const out: TagKey[] = [];
  for (const key of keysFrom(input)) if (isTag(key) && !out.includes(key)) out.push(key);
  return out;
}

/** Format → stara kategorija (stupac items.category ostaje radi API-ja i kalendara). */
export const CATEGORY_FROM_FORMAT: Record<FormatKey, string> = {
  predavanje: "lecture",
  radionica: "workshop",
  hackathon: "hackathon",
  panel: "lecture",
  suceljavanje: "lecture",
  konferencija: "lecture",
  sajam: "fair",
  natjecanje: "competition",
  tecaj: "workshop",
  druzenje: "social",
  prijava: "call",
};

/** Stara kategorija → format (rezerva kad AI ne vrati format). */
export const FORMAT_FROM_CATEGORY: Record<string, FormatKey | undefined> = {
  lecture: "predavanje",
  workshop: "radionica",
  hackathon: "hackathon",
  competition: "natjecanje",
  fair: "sajam",
  scholarship: "prijava",
  call: "prijava",
  social: "druzenje",
};

/** Teme prema ključnim riječima: za čitanje bez AI-ja i kao rezerva. */
const THEME_WORDS: [ThemeKey, RegExp][] = [
  ["digitalno", /\bai\b|umjetn[ae] inteligencij|digital|programir|softver|kibernet|podatk|data science|machine learning|aplikacij|\bweb\b|\bit\b/],
  ["stem", /strojarst|elektrotehni|matemati|fizik|kemij|biolog|inženjer|inzenjer|tehni[čc]k|znanost|science|engineering|laborator|3d ispis|energetik|robot|mehatron/],
  ["poduzetnistvo", /poduzet|startup|start-up|karijer|poslodav|praks[ae]|zapošljav|zaposljav|career|job|investit|ekonomij/],
  ["drustvene", /društv|drustv|humanist|filozof|povijes|sociolog|politi[čc]|pravo\b|pravni|manjin|uključiv|ukljuciv|inkluz|demokrac/],
  ["kultura", /koncert|izložb|izlozb|kazališ|kazalis|film|glazb|umjetn|kultur|knjiž|knjiz|festival/],
  ["zdravlje", /zdravlj|psiholo|stres|savjetovališ|mentaln|medicin|prva pomoć|nutricion/],
  ["okolis", /okoliš|okolis|klimat|održiv|odrziv|zelen[aiu] |recikl|poljoprivred|ekolog|obnovljiv/],
  ["jezici", /\bjezik|njemačk|njemack|engleskog|francusk|talijansk|španjolsk|spanjolsk|language/],
  ["sport", /sport|futsal|nogomet|košark|kosark|trčanj|trcanj|rekreac|maraton/],
];

/** Format prema ključnim riječima. */
const FORMAT_WORDS: [FormatKey, RegExp][] = [
  ["hackathon", /hackathon|hakaton|game jam|ideathon/],
  ["panel", /panel/],
  ["suceljavanje", /sučeljavanj|suceljavanj|debat/],
  ["konferencija", /konferencij|simpozij|kongres|summit|conference/],
  ["radionica", /radionic|workshop/],
  ["tecaj", /tečaj|tecaj|course|edukacij|škola |cjeloživotn|cjelozivotn/],
  ["sajam", /sajam|sajm|smotr|dan otvorenih|expo/],
  ["natjecanje", /natjecanj|prvenstv|competition|turnir/],
  ["druzenje", /druženj|druzenj|zabav|party|koncert|quiz|kviz|izlet/],
  ["prijava", /stipendij|natječaj|natjecaj|javni poziv|\bpoziv za\b|call for|erasmus|razmjen|potpor[ae]/],
  ["predavanje", /predavanj|lecture|seminar|tribin|obran[ai] doktor|gostujuć|gostujuc|talk/],
];

export function guessThemes(text: string, max = MAX_THEMES): ThemeKey[] {
  const t = text.toLowerCase();
  const out: ThemeKey[] = [];
  for (const [key, re] of THEME_WORDS) {
    if (re.test(t)) out.push(key);
    if (out.length >= max) break;
  }
  return out;
}

/** Format prema tekstu; rok bez događaja je "prijava", a događaj bez jasnog formata "predavanje". */
export function guessFormat(text: string, kind: "event" | "deadline"): FormatKey {
  const t = text.toLowerCase();
  for (const [key, re] of FORMAT_WORDS) {
    if (key === "prijava" && kind === "event") continue;
    if (re.test(t)) return key;
  }
  return kind === "deadline" ? "prijava" : "predavanje";
}
