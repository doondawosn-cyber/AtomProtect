// tests/unit/discord-and-ip.test.ts
// The Discord identity cookie must not expose the Discord access token, and private / malformed
// IPs must never be sent to the IP lookup provider.
import { describe, it, expect } from "vitest";
import { signIdentity, readIdentity } from "@/lib/discord-oauth";
import { createSignedToken } from "@/lib/anti-bypass";
import { isPrivateIp, lookupIpIntel } from "@/lib/ip-intel";

const reqWith = (value: string) => ({ cookies: { get: () => ({ value }) } }) as any;

describe("Discord identity cookie", () => {
  const ACCESS = "discord-access-token-abc123";

  it("round-trips the identity", () => {
    const who = readIdentity(reqWith(signIdentity("123456789012345678", "player", ACCESS)));
    expect(who).toEqual({ id: "123456789012345678", tag: "player", accessToken: ACCESS });
  });

  it("does not contain the access token in readable form", () => {
    const cookie = signIdentity("123456789012345678", "player", ACCESS);
    const payload = Buffer.from(cookie.split(".")[0], "base64url").toString("utf8");
    expect(payload).not.toContain(ACCESS);
    expect(cookie).not.toContain(ACCESS);
  });

  it("refuses an old-style cookie carrying a plain-text token", () => {
    const legacy = createSignedToken({ t: "dc", id: "123456789012345678", tag: "p", at: ACCESS, exp: Date.now() + 60_000 });
    expect(readIdentity(reqWith(legacy))).toBeNull();
  });

  it("refuses a tampered encrypted token", () => {
    const cookie = signIdentity("123456789012345678", "player", ACCESS);
    const [b64] = cookie.split(".");
    const payload = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    payload.at = payload.at.slice(0, -2) + (payload.at.endsWith("A") ? "BB" : "AA");
    const forged = createSignedToken(payload);
    expect(readIdentity(reqWith(forged))).toBeNull();
  });
});

describe("IP lookup", () => {
  it("treats private, loopback and CGNAT ranges as private", () => {
    for (const ip of ["127.0.0.1", "::1", "10.1.2.3", "192.168.0.5", "172.16.0.1", "172.31.255.1", "100.64.0.1", "fd00::1", "169.254.1.1"]) {
      expect(isPrivateIp(ip)).toBe(true);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111"]) {
      expect(isPrivateIp(ip)).toBe(false);
    }
  });

  it("never looks up private or malformed values", async () => {
    expect(await lookupIpIntel("10.0.0.1")).toBeNull();
    expect(await lookupIpIntel("1.2.3.4/../../admin")).toBeNull();
    expect(await lookupIpIntel("")).toBeNull();
  });
});
