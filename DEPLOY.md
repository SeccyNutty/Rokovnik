# Postavljanje online

Četiri računa i oko pola sata. Supabase, Resend i Netlify imaju besplatnu razinu; AI (Anthropic) se plaća po korištenju, za pilot u centima. Redoslijed je bitan samo utoliko što zadnji korak (webhook) treba adresu aplikacije.

## 1. Baza: Supabase

Ovdje se čuvaju zajednice, objave, primljeni mailovi i zahtjevi. Aplikacija se na bazu spaja isključivo s poslužitelja, običnim Postgres spojem; Supabase API, `anon` ključ i `service_role` ključ ne koriste se i ne treba ih nigdje upisivati.

### 1.1 Napravi projekt

1. Otvori [supabase.com](https://supabase.com) → **Start your project** i prijavi se (može GitHub računom).
2. **New project**, pa ispuni:
   - **Name**: `visenda`
   - **Database Password**: klikni **Generate a password** i **odmah ga spremi** (npr. u upravitelj lozinki). Prikazuje se samo jednom. Ako ga izgubiš, postavi novi u *Project Settings → Database → Database password → Reset*.
   - **Region**: **Central EU (Frankfurt)** — najbliže Hrvatskoj, pa je baza brža.
   - **Plan**: Free.
3. **Create new project**. Priprema traje oko minutu.

### 1.2 Kopiraj connection string

1. U projektu klikni **Connect** (gumb pri vrhu stranice).
2. Odaberi **Transaction pooler**. Dobiješ niz oblika:

   ```
   postgresql://postgres.abcdefghijklmnop:[YOUR-PASSWORD]@aws-1-eu-central-1.pooler.supabase.com:6543/postgres
   ```

3. `[YOUR-PASSWORD]` (zajedno s uglatim zagradama) zamijeni lozinkom iz koraka 1.1. To je `DATABASE_URL`.

**Zašto baš Transaction pooler, a ne Direct connection:** izravni spoj (`db.<ref>.supabase.co:5432`) na besplatnom planu radi samo preko IPv6, a Netlify i slični poslužitelji spajaju se preko IPv4; spoj bi pucao s „network is unreachable". Pooler je dostupan preko IPv4 na svim planovima. Uz to, aplikacija pri svakom zahtjevu otvara kratkotrajne spojeve, a upravo za to pooler služi (aplikacija zato koristi `prepare: false`, što transakcijski način traži).

**Ako lozinka sadrži posebne znakove** (`@ : / ? # [ ] %` i slično), u nizu ih treba zamijeniti kodom: `@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23`, `%` → `%25`. Jednostavnije je generiranu lozinku ostaviti kakva jest ili postaviti novu bez tih znakova.

### 1.3 Isprobaj spoj sa svog računala

U mapi projekta napravi datoteku `.env.local` s jednim retkom (niz obavezno u navodnicima):

```bash
DATABASE_URL="postgresql://postgres.abcdefghijklmnop:lozinka@aws-1-eu-central-1.pooler.supabase.com:6543/postgres"
```

pa pokreni:

```bash
pnpm db:migrate
```

Ispis **„Migracije su primijenjene."** znači da spoj radi i da su tablice napravljene. Provjeri ih u Supabaseu pod **Table Editor**: trebaju postojati `communities`, `items`, `messages`, `community_requests` i `sender_rules`.

Ako želiš lokalno raditi s ugrađenom bazom umjesto sa Supabaseom, samo obriši ili zakomentiraj redak `DATABASE_URL`.

### 1.4 Česte greške

| Poruka | Uzrok i rješenje |
|---|---|
| `password authentication failed` | Kriva lozinka ili neizmijenjen `[YOUR-PASSWORD]`. Ako je lozinka s posebnim znakovima, kodiraj ih (1.2) ili postavi novu. |
| `network is unreachable` / `ENETUNREACH` | Koristiš izravni spoj na IPv6. Uzmi **Transaction pooler** (port 6543). |
| `Tenant or user not found` | Korisničko ime mora biti `postgres.<oznaka-projekta>`, a ne samo `postgres`. Kopiraj niz ponovno iz **Connect**. |
| `prepared statement ... already exists` | Nedostaje `prepare: false`. Aplikacija ga postavlja sama; javlja se ako spajaš nekim drugim alatom. |
| Spoj radi, a onda prestane | Besplatni projekt pauzira se nakon 7 dana bez ijednog upita na bazu. U Supabaseu klikni **Resume project**; podaci ostaju. Za pilot bez prometa postavi npr. GitHub Action koji jednom dnevno otvori `/api/health`. |

### 1.5 Što dalje

Isti `DATABASE_URL` upisuješ i na Netlify (korak 4). Tablice se ondje rade same, jer je `pnpm db:migrate` dio build naredbe u `netlify.toml`.

**Besplatni plan:** 500 MB baze i bez automatskih sigurnosnih kopija. Za Visendu je 500 MB i više nego dovoljno (tekst objava), ali kopije napravi sam prije širenja: *Database → Backups* nudi preuzimanje, ili lokalno `pg_dump "$DATABASE_URL" > kopija.sql`.

## 2. AI za čitanje mailova: Anthropic ili Gemini

Na console.anthropic.com napravi API ključ: `ANTHROPIC_API_KEY`. Jedna okružnica stoji djelić centa. Bez ključa aplikacija radi, ali mailove čita jednostavnim pravilima, što za stvarne okružnice nije dovoljno pouzdano.

Zadani model je `claude-haiku-5-5` (`LLM_MODEL`). Ako želiš drugi, provjeri točan naziv u Anthropicovoj dokumentaciji.

**Alternativa: Gemini.** Ključ napraviš u Google AI Studiju (aistudio.google.com → Get API key) i upišeš kao `GEMINI_API_KEY`. Besplatni sloj ne traži karticu, ali ima ograničenje brzine i Google u njemu smije koristiti poslani sadržaj za poboljšanje svojih proizvoda, pa ga nemoj koristiti za tuđe okružnice (npr. FSB) bez dopuštenja. Plaćeni sloj to ne radi. Zadani model je `gemini-3.6-flash` (`GEMINI_MODEL`); ako Google javi da model ne postoji, u AI Studiju pogledaj trenutni naziv.

Ako su postavljena oba ključa, `LLM_PROVIDER=gemini` ili `LLM_PROVIDER=anthropic` odlučuje koji se koristi. Na stranici /admin piše koji je aktivan.

## 3. Mail: Resend

Registriraj se **e-mail adresom na koju želiš primati zahtjeve za nove zajednice** (to će biti `ADMIN_EMAIL`): bez vlastite domene Resend šalje samo na adresu vlasnika računa.

1. **API Keys → Create**: `RESEND_API_KEY`.
2. **Emails → Receiving**: zapiši svoju domenu oblika `<nešto>.resend.app`. Svaka adresa na toj domeni stiže u sustav; odaberi jednu, npr. `objavi@<nešto>.resend.app`. To je `INBOUND_ADDRESS`.
3. Webhook dodaješ u koraku 5, kad znaš adresu aplikacije.

## 4. Hosting: Netlify

1. **Add new site → Import from GitHub** i odaberi repozitorij. Build naredba i mapa čitaju se iz `netlify.toml`.
2. **Site configuration → Environment variables**, prema `.env.example`:

| Varijabla | Vrijednost |
|---|---|
| `DATABASE_URL` | iz koraka 1 |
| `APP_SECRET` | nasumičnih 32+ znakova (`openssl rand -hex 32`) |
| `ADMIN_PASSWORD` | lozinka za `/admin` |
| `ANTHROPIC_API_KEY` | iz koraka 2 |
| `RESEND_API_KEY` | iz koraka 3 |
| `INBOUND_ADDRESS` | iz koraka 3 |
| `ADMIN_EMAIL` | tvoja adresa (ista kao Resend račun) |
| `RESEND_WEBHOOK_SECRET` | dodaješ nakon koraka 5 |
| `APP_URL` | javna adresa, npr. `https://visenda.netlify.app` (sve poveznice u mailovima i prijava grade se od nje) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | iz koraka 7 (računi) |
| `ADMIN_EMAILS` | Google adrese administratora, odvojene zarezom |

3. Deploy. Provjera: `https://<tvoja-stranica>/api/health` treba vratiti `"ok": true` i `"izvlacenje": "ai"`.

Ako build na Netlifyju zapne na Next.js verziji, ista aplikacija bez izmjena radi i na Vercelu (iste varijable; build naredba `pnpm db:migrate && pnpm build`).

## 5. Poveži primanje maila

U Resendu: **Webhooks → Add Webhook**

- URL: `https://<tvoja-stranica>/api/inbound/resend`
- događaj: `email.received`

Kopiraj **Signing secret** (počinje s `whsec_`) u varijablu `RESEND_WEBHOOK_SECRET` na Netlifyju i ponovno pokreni deploy.

## 6. Prvi test

1. `/admin` → **Testni mail**: provjera obrade bez pravog maila.
2. Sa svoje adrese (`ADMIN_EMAIL`) **proslijedi** jednu okružnicu na `INBOUND_ADDRESS`. Očekivano:
   - sustav prepozna izvornog pošiljatelja (npr. domenu `fsb.unizg.hr`);
   - stigne ti mail „nova zajednica?” s poveznicom; otvori je i klikni **Potvrdi zajednicu**;
   - okružnica se obradi i objavi, a sljedeće s iste domene objavljuju se odmah.
3. Otvori zajednicu, klikni na događaj i isprobaj **Dodaj u moj kalendar** te **Prati u svom kalendaru** na mobitelu i na računalu.

## 7. Računi: prijava putem Googlea

Bez ovog koraka stranica radi, ali gosti ne mogu otvoriti račun (Moj kalendar, praćenje zajednica), a administracija radi samo s lozinkom.

1. Otvori [Google Cloud Console](https://console.cloud.google.com/) i napravi projekt (npr. „Visenda”).
2. **Google Auth Platform** (u starijem izborniku: *APIs & Services → OAuth consent screen*):
   - naziv aplikacije „Visenda”, e-mail za podršku, tip korisnika **External**;
   - dozvole (scopes): samo `openid`, `email`, `profile`. To su osnovne dozvole, pa Google aplikaciju ne mora pregledavati;
   - status objave prebaci na **In production**. Dok je u statusu *Testing*, prijaviti se mogu samo adrese upisane kao testni korisnici.
3. **Clients** (*Credentials → Create credentials → OAuth client ID*), vrsta **Web application**. Pod **Authorized redirect URIs** dodaj:
   - `https://visenda.netlify.app/api/auth/google/callback`
   - `http://localhost:3000/api/auth/google/callback` (za lokalni rad)
4. Kopiraj **Client ID** i **Client secret** u Netlify (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, označi kao tajne) i u `.env.local`.
5. U `ADMIN_EMAILS` upiši svoju Google adresu. Pokreni novi deploy.

Provjera: na stranici klikni **Prijava**, prijavi se i otvori **Moj račun**. Uz ime mora pisati „Administrator”.

### Tri vrste računa

| Račun | Tko | Što smije |
|---|---|---|
| **Korisnik** | svatko tko se prijavi | Moj kalendar: prati zajednice, sprema događaje, osobna pretplata (ICS) |
| **Organizacija** | Google adresa koju administrator doda kao upravitelja zajednice | uz to: opis zajednice, tko smije objavljivati, odluka o zadržanim mailovima, sakrivanje objava (`/organizacija`) |
| **Administrator** | adrese iz `ADMIN_EMAILS` | sve: potvrda zajednica, upravitelji, stroga ili blaža provjera pošiljatelja, testni mail (`/admin`) |

Upravitelja dodaješ u `/admin` → zajednica → *Upravitelji*. Ovlasti se provjeravaju u bazi pri svakoj radnji, pa uklanjanje upravitelja ili administratora vrijedi odmah. Lozinka (`ADMIN_PASSWORD`) ostaje kao rezervni ulaz u administraciju.

## 8. Promjena imena: Rokovnik → Visenda

Kôd je već preimenovan. Vanjske usluge treba uskladiti ručno, ovim redom, jer Netlify staru adresu ne preusmjerava na novu:

1. **Netlify**: *Project configuration → General → Project details → Change project name* → `visenda`. Nova adresa je `https://visenda.netlify.app`.
2. **Odmah zatim Resend**: *Webhooks* → postojeći webhook → promijeni URL u `https://visenda.netlify.app/api/inbound/resend`. Dok to ne napraviš, mailovi stižu na staru adresu i ništa se ne objavljuje. Signing secret ostaje isti.
3. **Netlify varijable**: `APP_URL` → `https://visenda.netlify.app` (ako je postavljena). `NEXT_PUBLIC_APP_NAME` se više ne koristi i možeš je obrisati. `RESEND_FROM` ne treba mijenjati: ime pošiljatelja sada uvijek dolazi iz koda. Zatim *Deploys → Trigger deploy*.
4. **Google Cloud** (kad postavljaš prijavu, korak 7): naziv aplikacije „Visenda” i redirect URI s novom adresom.
5. **GitHub**: *Settings → General → Repository name* → `Visenda`. GitHub stare adrese preusmjerava, ali u Netlifyju provjeri da se sljedeći deploy pokrene. Varijablu `SITE_URL` (keepalive) promijeni na novu adresu.
6. **Provjera**: `https://visenda.netlify.app/api/health` vraća `"ok": true`, a probni mail se objavi.

Kolačići prijave imaju nova imena, pa se svi (i administrator) jednom moraju ponovno prijaviti.

## Krediti na Netlifyju

Besplatni plan ima 300 kredita mjesečno, a svaka objava nove verzije stranice troši 15 (oko 20 objava mjesečno). Objave događaja mailom nisu objave stranice: to su podaci u bazi i troše tek djeliće kredita.

- **Dokumentacija i testovi ne objavljuju stranicu.** `netlify.toml` → `ignore` pokreće `scripts/netlify-ignore.sh`: ako commit mijenja samo `.md` datoteke, `tocnost/`, `e2e/`, `tests/`, `.github/` ili skripte za testiranje, build se preskače (u popisu objava piše *Canceled*) i ne troši kredite.
- **Nakon promjene varijabli** pokreni **Deploys → Trigger deploy → Clear cache and deploy project**. Takav build se uvijek radi, i kad je zadnji commit bio samo dokumentacija. Više promjena varijabli skupi u jednu objavu.
- **Potrošnja:** Netlify → tim → *Usage*. Kad krediti potroše, stranica se pauzira do novog ciklusa; tada pomaže plan Personal (9 $ mjesečno, 1.000 kredita).

## 9. Plakati i izgled feeda

Ništa se ne postavlja: migracija baze izvršava se sama pri deployu (nove tablice za plakate i mjerenje, teme i formati umjesto starih oznaka).

- **Plakati** se spremaju u bazu, smanjeni na najviše 1000 × 1500 px (WebP, obično 50–200 KB). Besplatnih 500 MB Supabase baze dovoljno je za nekoliko tisuća plakata; kad ih bude više, prebacuju se u Supabase Storage (roadmap).
- **Provjera nakon deploya:** u `/admin` → *Testni mail* pošalji mail s plakatom (polje *Plakat*), pa na naslovnici prebaci na *Objave*. Kartica mora pokazati plakat, datum, vrijeme, mjesto i prijavu.
- **Mjerenje:** `/admin` → *Izgled feeda*. Prvi brojevi pojave se čim netko otvori naslovnicu.

## Brzina

Aplikacija javne upite drži u predmemoriji i poništava je pri svakoj objavi, pa većina otvaranja stranice ne ide do baze. Tri postavke izvan koda još utječu na brzinu:

1. **Regija funkcija.** Netlify funkcije se zadano izvršavaju u SAD-u (Ohio), a baza je u Frankfurtu, pa svaki upit koji ipak ide do baze prelazi ocean. Promjena: *Project configuration → Build & deploy → Continuous deployment → Functions region → Configure → EU (Frankfurt)*, zatim novi deploy. Ako tvoj plan ne nudi izbor regije, alternativa je Supabase projekt u regiji bližoj funkcijama ili hosting koji dopušta izbor regije.
2. **Provjera:** `pnpm smoke https://tvoja-adresa`. Red „zdravlje” ispisuje koliko traje jedan upit (`bazaMs`). Ista regija daje nekoliko milisekundi; preko oceana oko 100 ms.
3. **Topli poslužitelj.** `.github/workflows/keepalive.yml` svakih 10 minuta otvara stranicu, pa posjetitelji rjeđe čekaju hladni start (oko 2 s), a besplatna Supabase baza se ne pauzira. Uključuje se varijablom u GitHubu: *Settings → Secrets and variables → Actions → Variables → New variable*, ime `SITE_URL`, vrijednost adresa stranice bez kose crte na kraju.

## Automatsko prosljeđivanje okružnica

U Gmailu: *Postavke → Prosljeđivanje* (ili filtar za pošiljatelja okružnica) na `INBOUND_ADDRESS`. Gmail prvo šalje potvrdni kôd na tu adresu; naći ćeš ga u Resendu pod **Emails → Receiving**. Kod automatskog prosljeđivanja pošiljatelj ostaje izvorni (npr. fakultet), pa svrstavanje radi i bez prepoznavanja proslijeđene poruke.

## Što treba znati prije javne objave

- **Trajanje obrade.** Mail se obrađuje unutar webhook zahtjeva (AI poziv traje nekoliko sekundi, s PDF privitkom dulje). Ako hosting prekine zahtjev, Resend ponavlja isporuku, a aplikacija tada dovršava prekinutu obradu; poruku možeš i ručno pokrenuti u `/admin` → *Obradi ponovno*. Provjeri ograničenje trajanja funkcija na svom planu.
- **Provjera pošiljatelja.** Automatski se objavljuje samo mail čija je domena dokazana DMARC provjerom (rezultat računa Resend pri primitku, ne može se podmetnuti u poruci). Mail koji izričito padne provjeru odbija se, a mail bez dokaza (domena bez DMARC zapisa) čeka ručnu odluku u `/admin` ili `/organizacija`. Za domenu koja nema DMARC administrator može za tu zajednicu uključiti blažu provjeru (SPF + DKIM), uz manju zaštitu. Zajednica može dopustiti objavu samo s popisa adresa. Prije potvrde nove zajednice provjeri upozorenje „Pošiljatelj nije dokazan”.
- **Povratne poruke objaviteljima.** Nakon obrade pošiljatelj dobiva mail s ishodom i poveznicom na zajednicu (samo dokazanim pošiljateljima, nikad na automatske odgovore, najviše 20 dnevno po adresi). **Bez vlastite domene u Resendu poruke stižu samo na adresu vlasnika Resend računa**, pa organizacije povratnu poruku dobivaju tek nakon što dodaš domenu i postaviš `RESEND_FROM`. Isključivanje: `FEEDBACK_EMAILS=off`.
- **Ograničenja učestalosti.** Najviše 60 mailova dnevno po pošiljatelju, ograničeni pokušaji prijave lozinkom i putem Googlea. Brojači su u bazi, pa vrijede za sve instance poslužitelja.
- **Dnevnik radnji.** Potvrde zajednica, sakrivanja, promjene postavki, upravitelji i prijave bilježe se u tablicu `audit_log`.
- **Dopuštenje za objavu.** Okružnice mogu biti interne. Prije javnog dijeljenja FSB zajednice dogovori s fakultetom što se smije objaviti.
- **Vlastita domena.** Za adresu poput `objavi@tvoja-domena.hr` i slanje obavijesti drugim adresama dodaj domenu u Resendu (MX i DKIM zapisi) te postavi `RESEND_FROM`. Za primanje koristi poddomenu, jer MX zapis preusmjerava svu poštu te domene.
- **Lozinka administratora** je rezervni ulaz u `/admin`: neka bude duga i jedinstvena. Kad Google prijava radi, možeš je isključiti brisanjem `ADMIN_PASSWORD` (tada je administracija dostupna samo računima iz `ADMIN_EMAILS`).
