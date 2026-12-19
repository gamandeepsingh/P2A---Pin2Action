import { expect, test } from "@playwright/test";

test("home page renders brand and tagline", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Pin2Action/);
  await expect(page.getByRole("heading", { name: /pin it\. tag them\. get it fixed\./i })).toBeVisible();
});

test("no link anywhere points to the admin console", async ({ page }) => {
  await page.goto("/");
  const hrefs = await page.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  expect(hrefs.filter((h) => /ops|admin|console/i.test(h))).toEqual([]);
});
