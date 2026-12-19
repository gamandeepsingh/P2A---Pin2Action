import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LocationPicker } from "@/components/report/location-picker";
import type { LocatedValue } from "@/lib/api/location-client";

// WebGL maps can't run in jsdom — stub the map with a button that simulates a pin drag.
vi.mock("@/components/map/pin-map", () => ({
  default: ({ value, onPinMoved }: { value: [number, number]; onPinMoved: (p: [number, number]) => void }) => (
    <div data-testid="pin-map" data-value={value.join(",")}>
      <button type="button" onClick={() => onPinMoved([77.7499, 12.9698])}>
        simulate drag
      </button>
    </div>
  ),
}));

const located = (ward: string, corp: string, address: string, coords: [number, number]) => ({
  in_bounds: true,
  point: { type: "Point", coordinates: coords },
  ward: { ward_id: "X-1", ward_name: ward, corporation: corp, match: "exact" },
  formatted_address: address,
});

const reverseCalls: string[] = [];
const server = setupServer(
  http.get("*/api/location/reverse", ({ request }) => {
    const u = new URL(request.url);
    reverseCalls.push(`${u.searchParams.get("lng")},${u.searchParams.get("lat")}`);
    if (u.searchParams.get("lng") === "76.6394")
      return HttpResponse.json({ in_bounds: false, message: "Pin2Action is currently live only for Bengaluru" });
    if (u.searchParams.get("lng") === "77.7499")
      return HttpResponse.json(located("Whitefield", "East", "Whitefield Main Rd", [77.7499, 12.9698]));
    return HttpResponse.json(located("Ashokanagar", "Central", "MG Road, Bengaluru", [77.607, 12.9756]));
  }),
  http.post("*/api/location/resolve", async ({ request }) => {
    const { url } = (await request.json()) as { url: string };
    if (!/google\.|goo\.gl/.test(url))
      return HttpResponse.json(
        { error: { code: "not_google_maps", message: "Only Google Maps links are supported right now." } },
        { status: 422 },
      );
    return HttpResponse.json(located("Hebbal", "North", "Hebbal Flyover", [77.597, 13.0358]));
  }),
  http.get("*/api/location/search", () =>
    HttpResponse.json({ suggestions: [{ place_id: "p-123456789", primary: "Cubbon Park", secondary: "Bengaluru" }] }),
  ),
  http.get("*/api/location/place", () =>
    HttpResponse.json(located("Sampangiram Nagar", "Central", "Cubbon Park, Bengaluru", [77.5929, 12.9763])),
  ),
);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  reverseCalls.length = 0;
});
afterAll(() => server.close());

function mockGeolocation(impl: (ok: PositionCallback, fail: PositionErrorCallback) => void) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: vi.fn(impl) },
  });
}

let onChange: ReturnType<typeof vi.fn<(v: LocatedValue | null) => void>>;
beforeEach(() => {
  onChange = vi.fn<(v: LocatedValue | null) => void>();
});

describe("LocationPicker", () => {
  it("GPS → locates ward + corporation and reports the value", async () => {
    mockGeolocation((ok) =>
      ok({ coords: { latitude: 12.9756, longitude: 77.607, accuracy: 18 } } as GeolocationPosition),
    );
    render(<LocationPicker onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /use my current location/i }));

    expect(await screen.findByText("MG Road, Bengaluru")).toBeInTheDocument();
    expect(screen.getByText("Ward: Ashokanagar")).toBeInTheDocument();
    expect(screen.getByText("Central City Corporation")).toBeInTheDocument();
    expect(screen.getByText(/GPS accuracy ±18 m/)).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ in_bounds: true }));
  });

  it("GPS permission denied → friendly guidance", async () => {
    mockGeolocation((_ok, fail) => fail({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError));
    render(<LocationPicker onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /use my current location/i }));
    expect(await screen.findByText(/permission was denied/i)).toBeInTheDocument();
  });

  it("out of Bengaluru → shows the PRD message and clears the value", async () => {
    mockGeolocation((ok) =>
      ok({ coords: { latitude: 12.2958, longitude: 76.6394, accuracy: 10 } } as GeolocationPosition),
    );
    render(<LocationPicker onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /use my current location/i }));
    expect(await screen.findByText("Pin2Action is currently live only for Bengaluru")).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.queryByTestId("located-card")).not.toBeInTheDocument();
  });

  it("dragging the pin re-locates", async () => {
    mockGeolocation((ok) =>
      ok({ coords: { latitude: 12.9756, longitude: 77.607, accuracy: 18 } } as GeolocationPosition),
    );
    render(<LocationPicker onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /use my current location/i }));
    await userEvent.click(await screen.findByRole("button", { name: /simulate drag/i }));
    expect(await screen.findByText("Whitefield Main Rd")).toBeInTheDocument();
    expect(reverseCalls).toContain("77.7499,12.9698");
  });

  it("map link → located", async () => {
    render(<LocationPicker onChange={onChange} />);
    await userEvent.click(screen.getByRole("tab", { name: /map link/i }));
    await userEvent.type(screen.getByLabelText(/google maps link/i), "https://maps.app.goo.gl/abc");
    await userEvent.click(screen.getByRole("button", { name: /use link/i }));
    expect(await screen.findByText("Hebbal Flyover")).toBeInTheDocument();
    expect(screen.getByText("North City Corporation")).toBeInTheDocument();
  });

  it("bad link → server message", async () => {
    render(<LocationPicker onChange={onChange} />);
    await userEvent.click(screen.getByRole("tab", { name: /map link/i }));
    await userEvent.type(screen.getByLabelText(/google maps link/i), "https://example.com/x");
    await userEvent.click(screen.getByRole("button", { name: /use link/i }));
    expect(await screen.findByText(/only google maps links/i)).toBeInTheDocument();
  });

  it("search → pick suggestion → located", async () => {
    render(<LocationPicker onChange={onChange} />);
    await userEvent.click(screen.getByRole("tab", { name: /search/i }));
    await userEvent.type(screen.getByRole("combobox"), "cubbon");
    await userEvent.click(await screen.findByRole("button", { name: /cubbon park/i }));
    await waitFor(() => expect(screen.getByText("Cubbon Park, Bengaluru")).toBeInTheDocument());
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ formatted_address: "Cubbon Park, Bengaluru" }));
  });
});
