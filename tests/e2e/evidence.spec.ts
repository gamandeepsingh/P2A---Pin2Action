import { expect, test } from "@playwright/test";

test.describe("evidence upload", () => {
  test("photo → server signature → direct Cloudinary upload (intercepted)", async ({ page }) => {
    let uploadBody = "";
    await page.route("https://api.cloudinary.com/**", async (route) => {
      uploadBody = route.request().postData() ?? "";
      await route.fulfill({
        json: { public_id: "p2a/reports/2026-12/x", secure_url: "https://res.cloudinary.com/x.png", bytes: 300 },
        headers: { "access-control-allow-origin": "*" },
      });
    });

    await page.goto("/");
    const sign = page.waitForResponse((r) => r.url().endsWith("/api/upload-signature"));
    await page.getByTestId("gallery-input").setInputFiles("tests/fixtures/tiny.png");
    expect((await sign).status()).toBe(200);

    const list = page.getByRole("list", { name: /selected evidence/i });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list.getByRole("status")).toHaveCount(0, { timeout: 15_000 }); // upload finished
    await expect(list.getByRole("alert")).toHaveCount(0);
    expect(uploadBody).toContain('name="signature"');
    expect(uploadBody).toContain("p2a/reports/");
    expect(uploadBody).not.toMatch(/api_secret/);
  });

  test("unsupported file is refused in the browser", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("gallery-input").setInputFiles({
      name: "notes.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });
    const list = page.getByRole("list", { name: /selected evidence/i });
    await expect(list.getByRole("alert")).toContainText(/only jpeg, png or webp/i);
  });
});
