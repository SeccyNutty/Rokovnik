import sharp from "sharp";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, future, LECTURE, loginAdmin, ORG, sendMail, WORKSHOP } from "./helpers";

/** Dva izgleda feeda (popis i objave), plakati iz privitka i mjerenje izgleda. */

const POSTER_EVENT = "Smotra plakata";

test.describe("novi posjetitelj", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("dobiva jedan od dva izgleda, koji se pamti; prekidač ga mijenja", async ({ page, context }) => {
    await page.goto(`/z/${ORG.slug}`);
    const feed = page.locator("[data-izgled]");
    await expect(feed).toBeVisible();
    const first = await feed.getAttribute("data-izgled");
    expect(["popis", "objave"]).toContain(first);
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "visenda_izgled")?.value).toBe(first);

    // Ponovni posjet: isti izgled.
    await page.reload();
    await expect(page.locator("[data-izgled]")).toHaveAttribute("data-izgled", first!);

    const other = first === "popis" ? "objave" : "popis";
    await page.getByRole("group", { name: "Izgled" }).getByRole("link", { name: other === "popis" ? "Popis" : "Objave" }).click();
    await expect(page.locator("[data-izgled]")).toHaveAttribute("data-izgled", other);
    // Izbor se pamti, a parametar nestaje iz adrese (podijeljena poveznica ne nameće izgled).
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "visenda_izgled")?.value).toBe(other);
    await expect(page).not.toHaveURL(/izgled=/);
  });
});

test("izgled Objave: kartica ima datum, vrijeme, mjesto, prijavu i logo kad nema plakata", async ({ page }) => {
  await page.goto(`/z/${ORG.slug}?izgled=objave`);
  const lecture = page.locator(".post", { hasText: LECTURE });
  await expect(lecture).toBeVisible();
  for (const label of ["Datum", "Vrijeme", "Mjesto", "Prijava"]) await expect(lecture.getByText(label, { exact: true })).toBeVisible();
  await expect(lecture.locator(".post__facts")).toContainText("Prijave do");
  await expect(lecture.locator(".post__facts")).toContainText(/dvoran/i);
  await expect(lecture.locator(".post__logo")).toBeVisible();

  const workshop = page.locator(".post", { hasText: WORKSHOP });
  await expect(workshop.locator(".post__facts")).toContainText("Nema prijave");

  // Klik na naslov otvara opis.
  await lecture.getByRole("button", { name: LECTURE }).click();
  await expect(page.getByRole("dialog")).toContainText("Prijava");
  await expectNoHorizontalScroll(page);
});

test("plakat iz privitka maila prikazuje se na kartici objave", async ({ request, page }) => {
  const png = await sharp({ create: { width: 740, height: 1046, channels: 3, background: "#2343d3" } }).png().toBuffer();
  const res = await sendMail(request, {
    from: `Referada <referada@${ORG.domain}>`,
    subject: POSTER_EVENT,
    text: `${POSTER_EVENT} odrzat ce se ${future(40).hr} u 11:00 u auli. Prijave do ${future(35).hr} na https://example.org/prijava-smotra`,
    attachments: [{ filename: "plakat.png", contentType: "image/png", data: png.toString("base64") }],
  });
  expect(await res.json()).toMatchObject({ status: "published" });

  await page.goto(`/z/${ORG.slug}?izgled=objave`);
  const card = page.locator(".post", { hasText: POSTER_EVENT });
  const img = card.locator("img.post__poster");
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute("src", /^\/plakat\/[0-9a-f-]{36}$/);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(card.getByRole("link", { name: "Prijavi se" })).toHaveAttribute("href", "https://example.org/prijava-smotra");
});

test("administracija prikazuje usporedbu izgleda", async ({ page }) => {
  // Prikaz i otvaranje objave u izgledu Objave.
  await page.goto(`/z/${ORG.slug}?izgled=objave`);
  await page.locator(".post", { hasText: LECTURE }).getByRole("button", { name: "Detalji" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  await loginAdmin(page);
  await expect(async () => {
    await page.goto("/admin#izgled");
    const row = page.locator("tr", { hasText: "Otvaranja objava" }).first();
    await expect(row.locator("td").nth(1)).not.toHaveText("0", { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.locator("tr", { hasText: "Prikazi feeda" }).first()).toBeVisible();
});
