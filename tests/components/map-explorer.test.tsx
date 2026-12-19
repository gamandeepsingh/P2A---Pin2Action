import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LeaderboardTable } from "@/components/map/leaderboard";
import { MapExplorer } from "@/components/map/map-explorer";
import type { MapFilters } from "@/lib/api/map-client";

const seen: MapFilters[] = [];
vi.mock("@/components/map/reports-map", () => ({
  default: ({ filters, onPins }: { filters: MapFilters; onPins: (n: number) => void }) => {
    seen.push(filters);
    onPins(3);
    return <div data-testid="reports-map" />;
  },
}));

describe("MapExplorer", () => {
  it("shows the count and passes status filters to the map, never allowing zero statuses", async () => {
    const user = userEvent.setup();
    render(<MapExplorer />);
    await waitFor(() => expect(screen.getByTestId("pin-count")).toHaveTextContent("3 reports in view"));
    expect(seen.at(-1)).toEqual({ type: null, corp: null, statuses: ["open", "escalated", "resolved"] });

    const statusGroup = screen.getByLabelText("Status");
    await user.click(within(statusGroup).getByRole("button", { name: /resolved/i }));
    expect(seen.at(-1)?.statuses).toEqual(["open", "escalated"]);
    expect(within(statusGroup).getByRole("button", { name: /resolved/i })).toHaveAttribute("aria-pressed", "false");

    await user.click(within(statusGroup).getByRole("button", { name: /open/i }));
    await user.click(within(statusGroup).getByRole("button", { name: /escalated/i }));
    expect(seen.at(-1)?.statuses).toEqual(["escalated"]); // the last one can't be switched off
  });
});

describe("LeaderboardTable", () => {
  it("renders rows with resolution rates", () => {
    render(
      <LeaderboardTable
        title="Wards"
        keyLabel="Ward"
        rows={[
          {
            key: "EAST-038",
            label: "Whitefield",
            corporation: "East",
            open: 4,
            resolved: 1,
            total: 5,
            resolution_rate: 0.2,
          },
        ]}
      />,
    );
    const row = screen.getByRole("row", { name: /whitefield/i });
    expect(row).toHaveTextContent("(East)");
    expect(row).toHaveTextContent("20%");
  });

  it("has an empty state", () => {
    render(<LeaderboardTable title="Wards" keyLabel="Ward" rows={[]} />);
    expect(screen.getByText("No reports yet.")).toBeInTheDocument();
  });
});
