import { beforeAll, describe, expect, it } from "vitest";
import { collections } from "@/server/db/collections";
import { seedAll } from "@/server/db/seed/seed";
import { routeReport } from "@/server/pipeline/routing";
import { testDb } from "../setup/mongo";

beforeAll(async () => {
  await seedAll(testDb());
});

describe("routeReport (seeded Mongo)", () => {
  it("reads active authorities from the database", async () => {
    const r = await routeReport(testDb(), {
      issue_type: "pothole",
      severity: 4,
      corporation: "North",
      ward_id: "NORTH-001",
    });
    expect(r.handles).toEqual(expect.arrayContaining(["@BNCCofficial", "@GBA_office", "@krishnabgowda"]));
  });

  it("an admin deactivating a handle takes effect immediately", async () => {
    await collections(testDb()).authorities.updateOne({ handle: "@BNCCofficial" }, { $set: { is_active: false } });
    const r = await routeReport(testDb(), {
      issue_type: "pothole",
      severity: 2,
      corporation: "North",
      ward_id: "NORTH-001",
    });
    expect(r.handles).not.toContain("@BNCCofficial");
    expect(r.handles.length).toBeGreaterThanOrEqual(2);
  });
});
