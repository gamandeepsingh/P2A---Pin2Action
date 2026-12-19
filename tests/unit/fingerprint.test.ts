import { describe, expect, it } from "vitest";
import { clientIp, fingerprint, ipHash, newDeviceId, normaliseDeviceId } from "@/server/http/fingerprint";

describe("fingerprint helpers", () => {
  it("reads the first x-forwarded-for hop, then x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBe("0.0.0.0");
  });

  it("only accepts UUID-shaped device ids", () => {
    const id = newDeviceId();
    expect(normaliseDeviceId(id)).toBe(id);
    expect(normaliseDeviceId("'; drop table")).toBeNull();
    expect(normaliseDeviceId(undefined)).toBeNull();
  });

  it("hashes deterministically, never exposing the raw IP", () => {
    const a = fingerprint({ ip: "203.0.113.7", deviceId: "d" }, "salt");
    expect(a).toBe(fingerprint({ ip: "203.0.113.7", deviceId: "d" }, "salt"));
    expect(a).not.toContain("203.0.113.7");
    expect(a).toHaveLength(32);
  });

  it("changes with salt, device and IP", () => {
    const base = fingerprint({ ip: "1.1.1.1", deviceId: "d" }, "s");
    expect(fingerprint({ ip: "1.1.1.1", deviceId: "d" }, "s2")).not.toBe(base);
    expect(fingerprint({ ip: "1.1.1.1", deviceId: "e" }, "s")).not.toBe(base);
    expect(fingerprint({ ip: "1.1.1.2", deviceId: "d" }, "s")).not.toBe(base);
    expect(ipHash("1.1.1.1", "s")).not.toBe(base);
  });
});
