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
  "/mcp",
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
