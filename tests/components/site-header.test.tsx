import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "next-themes";
import { describe, expect, it } from "vitest";
import { SiteHeader } from "@/components/layout/site-header";
import { publicNav } from "@/components/layout/site-nav";

function renderHeader() {
  return render(
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <SiteHeader />
    </ThemeProvider>,
  );
}

describe("SiteHeader", () => {
  it("renders brand and public navigation", () => {
    renderHeader();
    expect(screen.getByLabelText("Pin2Action home")).toBeInTheDocument();
    for (const item of publicNav) {
      expect(screen.getAllByRole("link", { name: item.label }).length).toBeGreaterThan(0);
    }
  });

  it("never exposes an admin / ops link", () => {
    renderHeader();
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href") ?? "");
    expect(hrefs.some((h) => /ops|admin|console/i.test(h))).toBe(false);
    expect(screen.queryByText(/admin|login to ops/i)).not.toBeInTheDocument();
  });

  it("toggles the theme class on <html>", async () => {
    renderHeader();
    const btn = screen.getByRole("button", { name: /switch to dark theme/i });
    await userEvent.click(btn);
    expect(document.documentElement).toHaveClass("dark");
    await userEvent.click(screen.getByRole("button", { name: /switch to light theme/i }));
    expect(document.documentElement).not.toHaveClass("dark");
  });
});
