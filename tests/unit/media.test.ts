import { describe, expect, it } from "vitest";
import { checkMedia, kindForMime } from "@/lib/media";

const MB = 1024 * 1024;

describe("checkMedia (PRD FR-2)", () => {
  it.each([
    ["image/jpeg", 2 * MB, undefined, true],
    ["image/png", 10 * MB, undefined, true],
    ["image/webp", 10 * MB + 1, undefined, false],
    ["image/gif", 1 * MB, undefined, false],
    ["image/heic", 1 * MB, undefined, false],
    ["video/mp4", 40 * MB, 29.9, true],
    ["video/quicktime", 50 * MB, 30, true],
    ["video/mp4", 50 * MB + 1, 10, false],
    ["video/mp4", 10 * MB, 31, false],
    ["video/mp4", 10 * MB, null, false],
    ["video/webm", 10 * MB, 10, false],
    ["application/pdf", 1 * MB, undefined, false],
    ["image/jpeg", 0, undefined, false],
  ])("%s %d bytes %s s → %s", (mime, bytes, durationSec, ok) => {
    expect(checkMedia({ mime, bytes, durationSec }).ok).toBe(ok);
  });

  it("explains why", () => {
    const r = checkMedia({ mime: "video/mp4", bytes: MB, durationSec: 45 });
    expect(r.ok === false && r.message).toMatch(/30 seconds/);
  });

  it("maps mimes to kinds", () => {
    expect(kindForMime("image/png")).toBe("image");
    expect(kindForMime("video/quicktime")).toBe("video");
    expect(kindForMime("text/html")).toBeNull();
  });
});
