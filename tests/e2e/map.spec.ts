import { expect, test } from "@playwright/test";

test.describe("public map", () => {
  test("loads clustered pins and the leaderboard without errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    const pins = page.waitForResponse((r) => r.url().includes("/api/map/reports") && r.status() === 200);

    await page.goto("/map");
    await expect(page.getByRole("heading", { name: /bengaluru issue map/i })).toBeVisible();
    const body = await (await pins).json();
    expect(body.features.length).toBeGreaterThanOrEqual(3);
    await expect(page.getByTestId("reports-map").locator("canvas")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("pin-count")).toHaveText(/[1-9]\d* reports? in view/, { timeout: 20_000 });

    const wards = page.getByRole("region", { name: /wards with the most open issues/i });
    await expect(wards.getByRole("row", { name: /whitefield/i })).toBeVisible();
    expect(errors.filter((e) => !/favicon|Download the React DevTools/i.test(e))).toEqual([]);
  });

  test("status filter narrows the pins", async ({ page }) => {
    await page.goto("/map");
    await expect(page.getByTestId("pin-count")).toHaveText(/in view/, { timeout: 20_000 });
    const filtered = page.waitForResponse((r) => r.url().includes("/api/map/reports") && !r.url().includes("resolved"));
    await page
      .getByLabel("Status")
      .getByRole("button", { name: /resolved/i })
      .click();
    const body = await (await filtered).json();
    expect(body.features.every((f: { properties: { status: string } }) => f.properties.status !== "resolved")).toBe(
      true,
    );
  });
});
