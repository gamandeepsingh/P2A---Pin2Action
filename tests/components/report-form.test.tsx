import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ReportForm } from "@/components/report/report-form";
import type { SubmitReportBody } from "@/lib/report-api";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// The real pickers are covered by their own tests; here they just report a value.
vi.mock("@/components/report/location-picker", () => ({
  LocationPicker: ({ onChange }: { onChange: (v: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          in_bounds: true,
          point: { type: "Point", coordinates: [77.6065, 12.9755] },
          ward: { ward_id: "CENTRAL-025", ward_name: "Ashokanagar", corporation: "Central", match: "exact" },
          formatted_address: "MG Road",
        })
      }
    >
      pick location
    </button>
  ),
}));
vi.mock("@/components/report/evidence-uploader", () => ({
  EvidenceUploader: ({ onChange }: { onChange: (m: unknown[], busy: boolean) => void }) => (
    <>
      <button type="button" onClick={() => onChange([], true)}>
        start upload
      </button>
      <button
        type="button"
        onClick={() =>
          onChange([{ public_id: "p2a/reports/2026-12/abc", kind: "image", secure_url: "https://x", bytes: 1 }], false)
        }
      >
        finish upload
      </button>
    </>
  ),
}));

const bodies: SubmitReportBody[] = [];
let reply: () => Response = () =>
  HttpResponse.json({ outcome: "queued", report_id: "a".repeat(24), handles: ["@A", "@B"] });
const server = setupServer(
  http.post("*/api/reports", async ({ request }) => {
    bodies.push((await request.json()) as SubmitReportBody);
    return reply();
  }),
);
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  bodies.length = 0;
});
afterAll(() => server.close());

async function fillAll(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "pick location" }));
  await user.click(screen.getByRole("button", { name: "finish upload" }));
  await user.type(screen.getByLabelText(/what.s wrong/i), "Deep pothole near the metro pillar");
}

describe("ReportForm", () => {
  it("guides the user and only enables submit when every step is done", async () => {
    const user = userEvent.setup();
    render(<ReportForm />);
    const submit = screen.getByRole("button", { name: /submit report/i });
    expect(submit).toBeDisabled();
    expect(screen.getByText("Pin the location first.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "pick location" }));
    expect(screen.getByText("Add at least one photo or video.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "start upload" }));
    expect(screen.getByText(/waiting for your upload/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "finish upload" }));
    expect(screen.getByText(/at least 10 characters/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/what.s wrong/i), "Deep pothole near the metro pillar");
    expect(submit).toBeEnabled();
  });

  it("submits the right body and shows the queued screen with a tracking link", async () => {
    const user = userEvent.setup();
    render(<ReportForm />);
    await fillAll(user);
    await user.click(screen.getByRole("button", { name: /submit report/i }));

    expect(await screen.findByText(/your report is queued/i)).toBeInTheDocument();
    expect(screen.getByText("@A, @B")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /track this report/i })).toHaveAttribute(
      "href",
      `/report/${"a".repeat(24)}`,
    );
    expect(bodies[0]).toMatchObject({
      lng: 77.6065,
      lat: 12.9755,
      media: [{ public_id: "p2a/reports/2026-12/abc", kind: "image" }],
      description: "Deep pothole near the metro pillar",
    });
    expect(bodies[0].idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("on a 503 keeps the same idempotency key for the retry", async () => {
    const user = userEvent.setup();
    reply = () =>
      HttpResponse.json(
        { error: { code: "ai_unavailable", message: "We couldn't check your report just now." } },
        { status: 503 },
      );
    render(<ReportForm />);
    await fillAll(user);
    await user.click(screen.getByRole("button", { name: /submit report/i }));
    expect(await screen.findByTestId("submit-error")).toHaveTextContent(/couldn't check/i);

    reply = () => HttpResponse.json({ outcome: "duplicate", report_id: "b".repeat(24), confirmation_count: 3 });
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText(/already reported nearby/i)).toBeInTheDocument();
    expect(screen.getByText(/3 people have now reported/i)).toBeInTheDocument();
    expect(bodies).toHaveLength(2);
    expect(bodies[1].idempotency_key).toBe(bodies[0].idempotency_key);
  });

  it("a rejection explains why, keeps the inputs, and the edited retry is a new attempt", async () => {
    const user = userEvent.setup();
    reply = () =>
      HttpResponse.json({
        outcome: "rejected",
        code: "unclear_media",
        message: "Couldn't clearly identify a civic issue.",
      });
    render(<ReportForm />);
    await fillAll(user);
    await user.click(screen.getByRole("button", { name: /submit report/i }));
    expect(await screen.findByText(/couldn't verify this report/i)).toBeInTheDocument();
    expect(screen.getByText("Couldn't clearly identify a civic issue.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /edit and try again/i }));
    expect(screen.getByLabelText(/what.s wrong/i)).toHaveValue("Deep pothole near the metro pillar");
    reply = () => HttpResponse.json({ outcome: "queued", report_id: "c".repeat(24), handles: ["@A", "@B"] });
    await user.type(screen.getByLabelText(/what.s wrong/i), ", water filled");
    await user.click(screen.getByRole("button", { name: /submit report/i }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].idempotency_key).not.toBe(bodies[0].idempotency_key);
  });

  it("'Report another issue' clears the form", async () => {
    const user = userEvent.setup();
    reply = () => HttpResponse.json({ outcome: "queued", report_id: "a".repeat(24), handles: ["@A", "@B"] });
    render(<ReportForm />);
    await fillAll(user);
    await user.click(screen.getByRole("button", { name: /submit report/i }));
    await user.click(await screen.findByRole("button", { name: /report another issue/i }));
    expect(screen.getByLabelText(/what.s wrong/i)).toHaveValue("");
    expect(screen.getByRole("button", { name: /submit report/i })).toBeDisabled();
  });
});
