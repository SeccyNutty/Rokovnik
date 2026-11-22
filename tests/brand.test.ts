import { describe, expect, it } from "vitest";
import { APP, APP_NAME, APP_TAGLINE } from "@/lib/config";
import { buildFeedback } from "@/lib/feedback";
import { fromHeader } from "@/lib/resend";

describe("ime sustava", () => {
  it("ime i slogan", () => {
    expect(APP_NAME).toBe("Visenda");
    expect(APP_TAGLINE).toBe("Ono što vrijedi posjetiti");
    expect(APP).toMatchObject({ gen: "Visende", acc: "Visendu", loc: "Visendi" });
  });

  it("pošiljatelj uvijek nosi ime sustava, adresa ostaje iz postavki", () => {
    expect(fromHeader("Rokovnik <onboarding@resend.dev>")).toBe("Visenda <onboarding@resend.dev>");
    expect(fromHeader("objave@primjer.hr")).toBe("Visenda <objave@primjer.hr>");
    expect(fromHeader(undefined)).toBe("Visenda <onboarding@resend.dev>");
    expect(fromHeader("nije adresa")).toBe("Visenda <onboarding@resend.dev>");
  });

  it("povratna poruka koristi ispravan padež", () => {
    const fb = buildFeedback({
      message: { subject: "Radionica" } as never,
      community: null,
      status: "pending_community",
      items: [],
      baseUrl: "https://visenda.example",
    } as never);
    expect(fb?.text).toContain("zajednicu na Visendi");
    expect(fb?.text).toContain("automatska poruka Visende");
  });
});
