import { expect, test } from "@playwright/test";

test.describe("location picker (live backend: Atlas wards + Google geocoding)", () => {
  test("GPS pin in central Bengaluru resolves ward + corporation and shows the map", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.9756, longitude: 77.607, accuracy: 20 });
    await page.goto("/");
    await page.getByRole("button", { name: /use my current location/i }).click();

    const card = page.getByTestId("located-card");
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText("Ward: Ashokanagar");
    await expect(card).toContainText("Central City Corporation");
    await expect(page.getByTestId("pin-map").locator("canvas")).toBeVisible({ timeout: 20_000 });
  });

  test("map loads tiles without worker or console errors", async ({ page, context }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    const worker = page.waitForResponse((r) => r.url().includes("/vendor/maplibre/maplibre-gl-worker.mjs"));

    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.9719, longitude: 77.6408 });
    await page.goto("/");
    await page.getByRole("button", { name: /use my current location/i }).click();
    expect((await worker).status()).toBe(200);
    await page.waitForResponse((r) => r.url().includes("tiles.openfreemap.org") && r.status() === 200, {
      timeout: 20_000,
    });
    await expect(page.getByTestId("located-card")).toBeVisible({ timeout: 20_000 });
    expect(errors.filter((e) => !/favicon|Download the React DevTools/i.test(e))).toEqual([]);
  });

  test("GPS outside Bengaluru is rejected with the PRD message", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.2958, longitude: 76.6394 }); // Mysuru
    await page.goto("/");
    await page.getByRole("button", { name: /use my current location/i }).click();
    await expect(page.getByText("Pin2Action is currently live only for Bengaluru")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("located-card")).toHaveCount(0);
  });

  test("pasting a Google Maps link locates it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: /map link/i }).click();
    await page
      .getByLabel("Google Maps link")
      .fill("https://www.google.com/maps/place/Whitefield/@12.9698,77.7499,15z/data=!3d12.9698!4d77.7499");
    await page.getByRole("button", { name: /use link/i }).click();
    await expect(page.getByTestId("located-card")).toContainText("East City Corporation", { timeout: 20_000 });
  });

  test("non-Google links are refused", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: /map link/i }).click();
    await page.getByLabel("Google Maps link").fill("https://example.com/maps/@12.97,77.59");
    await page.getByRole("button", { name: /use link/i }).click();
    await expect(page.getByText(/only google maps links/i)).toBeVisible({ timeout: 20_000 });
  });
});
