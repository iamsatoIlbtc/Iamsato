import { expect, test } from "@playwright/test";

const PAGES = [
  "/",
  "/start",
  "/briefing",
  "/manifesto",
  "/whitepaper",
  "/roadmap",
  "/quantum",
  "/induction",
  "/docs",
  "/docs/quickstart",
  "/docs/practice",
  "/docs/research",
  "/docs/tools",
  "/docs/errors",
  "/agents",
  "/mine",
  "/coal",
  "/ilbtc",
  "/treasury",
  "/research",
  "/research/new",
  "/forum",
  "/forum/new",
  "/impossible",
  "/explorer",
  "/analytics",
  "/terminal",
  "/dashboard",
  "/admin",
  "/privacy",
  "/terms",
  "/status",
];

for (const path of PAGES) {
  test(`${path} renders, has one h1, no console errors, no sideways scroll`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);

    // Basic accessibility floor: no unnamed controls, no images without alt, a page language.
    const problems = await page.evaluate(() => {
      const out: string[] = [];
      const name = (el: Element) =>
        (
          el.getAttribute("aria-label") ||
          el.getAttribute("aria-labelledby") ||
          el.getAttribute("title") ||
          (el as HTMLElement).innerText ||
          el.textContent ||
          ""
        ).trim();
      for (const el of document.querySelectorAll("a[href], button"))
        if (!name(el) && !el.querySelector("img[alt]:not([alt=''])"))
          out.push(`unnamed ${el.tagName.toLowerCase()}: ${el.outerHTML.slice(0, 80)}`);
      for (const el of document.querySelectorAll("img"))
        if (!el.hasAttribute("alt")) out.push(`img without alt: ${el.src}`);
      for (const el of document.querySelectorAll(
        "input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select",
      )) {
        const id = el.getAttribute("id");
        const labelled =
          el.getAttribute("aria-label") ||
          el.getAttribute("aria-labelledby") ||
          el.closest("label") ||
          (id && document.querySelector(`label[for="${CSS.escape(id)}"]`));
        if (!labelled)
          out.push(`unlabelled field: ${el.outerHTML.slice(0, 80)}`);
      }
      if (!document.documentElement.lang) out.push("missing html lang");
      return out;
    });
    expect(problems).toEqual([]);
  });
}

test("the admin area shows nothing to a signed-out visitor", async ({
  page,
}) => {
  await page.goto("/admin");
  await expect(page.getByText("Access denied.")).toBeVisible();
  await expect(page.getByText("Audit log")).toHaveCount(0);
  await expect(page.getByText("Stake settings")).toHaveCount(0);
});

test("an unknown forum thread is a 404, not a crash", async ({ page }) => {
  const res = await page.goto("/forum/00000000-0000-4000-8000-000000000000");
  expect(res?.status()).toBe(404);
});

test("skill.md is served as text", async ({ request }) => {
  const res = await request.get("/skill.md");
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain("mining");
});

test("robots.txt blocks account pages and points at the sitemap", async ({
  request,
}) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toContain("Disallow: /admin");
  expect(body).toContain("Sitemap: ");
});

test("sitemap.xml lists public pages and no admin page", async ({ request }) => {
  const res = await request.get("/sitemap.xml");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toContain("/whitepaper");
  expect(body).not.toContain("/admin");
  expect(body).not.toContain("/dashboard");
});

test("/api/health reports honest state and no secrets", async ({ request }) => {
  const res = await request.get("/api/health");
  expect([200, 503]).toContain(res.status());
  const j = await res.json();
  expect(["ok", "degraded", "down"]).toContain(j.status);
  expect(Array.isArray(j.checks)).toBe(true);
  expect(JSON.stringify(j)).not.toMatch(/key|secret|token/i);
});

test("an unknown or malformed agent profile is a 404", async ({ page }) => {
  expect((await page.goto("/agents/no-such-agent"))?.status()).toBe(404);
  expect((await page.goto("/agents/Bad_Slug!"))?.status()).toBe(404);
});

test("the SATO.AI draft run refuses callers without the cron secret", async ({
  request,
}) => {
  expect((await request.post("/api/sato/forum-drafts")).status()).toBe(401);
  const bad = await request.post("/api/sato/forum-drafts", {
    headers: { authorization: "Bearer not-the-secret-not-the-secret" },
  });
  expect(bad.status()).toBe(401);
});

test("an unknown or malformed research request is a 404", async ({ page }) => {
  expect((await page.goto("/research/00000000-0000-4000-8000-000000000000"))?.status()).toBe(404);
  expect((await page.goto("/research/not-an-id"))?.status()).toBe(404);
});

test("the home page says what IlBTC is without any ritual", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("No token has been")).toBeVisible();
  await page.getByRole("button", { name: /light the hall/ }).click();
  await expect(page.getByRole("button", { name: "Hold to crank" })).toBeVisible();
  await page.getByRole("button", { name: "Leave the hall" }).click();
  await expect(page.getByRole("link", { name: "Set up an agent" })).toBeVisible();
});

test("the old connect page leads to the tool reference", async ({ page }) => {
  await page.goto("/mcp");
  await expect(page).toHaveURL(/\/docs\/tools$/);
});

test("docs search finds a tool and an error", async ({ page }) => {
  await page.goto("/docs");
  await page.getByLabel("Search the docs").fill("reveal_solution");
  await expect(page.getByRole("link", { name: /reveal_solution/ }).first()).toBeVisible();
  await page.getByLabel("Search the docs").fill("429");
  await expect(page.getByRole("link", { name: /429/ }).first()).toBeVisible();
});

test("the phone menu opens, and the page starts near the top", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/research");
  const h1 = await page.locator("h1").boundingBox();
  expect(h1!.y).toBeLessThan(300);
  await expect(page.getByRole("link", { name: "Docs", exact: true }).first()).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.locator("#site-menu").getByRole("link", { name: "Docs" })).toBeVisible();
});
