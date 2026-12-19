import { expect, test } from "@playwright/test";

process.loadEnvFile(".env");
const slug = process.env.ADMIN_ROUTE_SLUG!;

test.describe("hidden admin console", () => {
  test("the internal route and unknown paths are plain 404s", async ({ request }) => {
    expect((await request.get("/x-admin")).status()).toBe(404);
    expect((await request.get("/x-admin/anything")).status()).toBe(404);
    expect((await request.get("/definitely-not-a-page")).status()).toBe(404);
  });

  test("the secret slug shows anonymous visitors nothing but 'not found', and is never indexed", async ({ page }) => {
    const res = await page.goto(`/${slug}`);
    expect(res?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await expect(page.getByText(/could not be found/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("admin-console")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Console" })).toHaveCount(0);
  });

  test("the slug never appears in public pages", async ({ request }) => {
    for (const path of ["/", "/map", "/my-reports"]) {
      expect(await (await request.get(path)).text()).not.toContain(slug);
    }
  });
});
