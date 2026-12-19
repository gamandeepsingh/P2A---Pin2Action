import { describe, expect, it } from "vitest";
import { adminRouting } from "@/lib/admin-route";
import { adminEmailFrom } from "@/server/admin/auth";

describe("adminRouting (proxy)", () => {
  it.each([
    ["/ops-console", { kind: "rewrite", pathname: "/x-admin" }],
    ["/ops-console/", { kind: "rewrite", pathname: "/x-admin/" }],
    ["/ops-console/anything", { kind: "rewrite", pathname: "/x-admin/anything" }],
    ["/x-admin", { kind: "block" }],
    ["/x-admin/foo", { kind: "block" }],
    ["/ops-consolex", null],
    ["/map", null],
    ["/", null],
  ])("%s → %j", (path, want) => {
    expect(adminRouting(path, "ops-console")).toEqual(want);
  });

  it("still blocks the internal path when no slug is configured", () => {
    expect(adminRouting("/x-admin", undefined)).toEqual({ kind: "block" });
    expect(adminRouting("/ops-console", undefined)).toBeNull();
  });
});

describe("adminEmailFrom", () => {
  const v = (emailAddress: string, status = "verified") => ({ emailAddress, verification: { status } });

  it("accepts a verified allowlisted address, case-insensitively", () => {
    expect(adminEmailFrom([v("Admin@Example.com")], ["admin@example.com"])).toBe("admin@example.com");
    expect(adminEmailFrom([v("x@y.z"), v("admin@example.com")], [" ADMIN@example.com "])).toBe("admin@example.com");
  });

  it("rejects unverified, unknown, or missing addresses", () => {
    expect(adminEmailFrom([v("admin@example.com", "unverified")], ["admin@example.com"])).toBeNull();
    expect(
      adminEmailFrom([{ emailAddress: "admin@example.com", verification: null }], ["admin@example.com"]),
    ).toBeNull();
    expect(adminEmailFrom([v("someone@example.com")], ["admin@example.com"])).toBeNull();
    expect(adminEmailFrom([], ["admin@example.com"])).toBeNull();
  });
});
