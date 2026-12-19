import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/** Unique IP + coordinates per test so parallel runs never rate-limit or merge into each other. */
function uniqueSpot(): { ip: string; lat: number; lng: number } {
  const n = Math.floor(Math.random() * 250);
  return {
    ip: `198.18.${Math.floor(Math.random() * 250)}.${n + 1}`,
    // Within ~1.5 km of Cubbon Park, always inside Central corporation.
    lat: 12.9716 + (Math.random() - 0.5) * 0.02,
    lng: 77.5946 + (Math.random() - 0.5) * 0.02,
  };
}

async function fileReport(
  page: Page,
  context: BrowserContext,
  spot: { ip: string; lat: number; lng: number },
  description: string,
) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": spot.ip });
  await page.route("https://api.cloudinary.com/**", (route) =>
    route.fulfill({
      json: {
        public_id: `p2a/reports/2026-12/${randomUUID()}`,
        secure_url: "https://res.cloudinary.com/demo/image/upload/sample.png",
        bytes: 300,
      },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: spot.lat, longitude: spot.lng, accuracy: 10 });

  await page.goto("/");
  await page.getByRole("button", { name: /use my current location/i }).click();
  await expect(page.getByTestId("located-card")).toBeVisible({ timeout: 20_000 });

  await page.getByTestId("gallery-input").setInputFiles("tests/fixtures/tiny.png");
  const list = page.getByRole("list", { name: /selected evidence/i });
  await expect(list.getByRole("status")).toHaveCount(0, { timeout: 15_000 });

  await page.getByLabel(/what.s wrong/i).fill(description);
  await page.getByRole("button", { name: /submit report/i }).click();
  return page.getByTestId("report-result");
}

test.describe("report submission (fake AI, real wards + geocoding)", () => {
  test("happy path: queued → public report page", async ({ page, context }) => {
    const result = await fileReport(page, context, uniqueSpot(), "Deep pothole in the left lane, bikes swerving");
    await expect(result).toContainText(/your report is queued/i, { timeout: 20_000 });
    await expect(result).toContainText("@BCCCofficial");

    await page.getByRole("link", { name: /track this report/i }).click();
    const report = page.getByTestId("report-page");
    await expect(report).toBeVisible({ timeout: 20_000 });
    await expect(report).toContainText("Queued for posting");
    await expect(report).toContainText("Deep pothole in the left lane");
    await expect(page.getByTestId("confirmation-count")).toHaveText("1");
  });

  test("duplicate path: a second person at the same spot boosts the first report", async ({ browser }) => {
    const spot = uniqueSpot();
    const first = await browser.newContext();
    const firstPage = await first.newPage();
    await expect(await fileReport(firstPage, first, spot, "Pothole outside the bakery, water filled")).toContainText(
      /queued/i,
      { timeout: 20_000 },
    );
    await first.close();

    const second = await browser.newContext();
    const page = await second.newPage();
    const result = await fileReport(page, second, { ...spot, ip: uniqueSpot().ip }, "Same pothole is still there");
    await expect(result).toContainText(/already reported nearby/i, { timeout: 20_000 });
    await expect(result).toContainText(/2 people have now reported/i);

    await page.getByRole("link", { name: /see the report/i }).click();
    await expect(page.getByTestId("confirmation-count")).toHaveText("2", { timeout: 20_000 });
    await second.close();
  });

  test("rejection path explains why and lets the citizen edit", async ({ page, context }) => {
    const result = await fileReport(page, context, uniqueSpot(), "Just a selfie with my friends");
    await expect(result).toContainText(/couldn.t verify this report/i, { timeout: 20_000 });
    await page.getByRole("button", { name: /edit and try again/i }).click();
    await expect(page.getByLabel(/what.s wrong/i)).toHaveValue("Just a selfie with my friends");
  });

  test("unknown report id shows not found (streamed, so the status is already sent)", async ({ page }) => {
    await page.goto("/report/000000000000000000000000");
    await expect(page.getByText(/could not be found/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  });
});

test("My Reports asks signed-out visitors to sign in", async ({ page }) => {
  await page.goto("/my-reports");
  await expect(page.getByRole("heading", { name: "My Reports" })).toBeVisible();
  await expect(page.getByText(/sign in to see the reports/i)).toBeVisible({ timeout: 20_000 });
});
