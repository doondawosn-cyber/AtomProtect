// tests/unit/discord-and-ip.test.ts
// The Discord identity cookie must not expose the Discord access token, and private / malformed
// IPs must never be sent to the IP lookup provider.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { signIdentity, readIdentity, checkMembership, markVerified, membershipFor } from "@/lib/discord-oauth";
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

describe("Discord membership check", () => {
  const VERIFIED = "1552656349240758302";
  const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

  beforeEach(() => {
    vi.stubEnv("DISCORD_GUILD_ID", "1534602413850230864");
    vi.stubEnv("DISCORD_VERIFIED_ROLE_ID", VERIFIED);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("maps Discord's answers to statuses", async () => {
    const cases: Array<[Response, string]> = [
      [respond(200, { roles: [VERIFIED] }), "verified"],
      [respond(200, { roles: ["1552654629345427598"] }), "not_verified"],
      [respond(200, { roles: [VERIFIED], pending: true }), "not_verified"],
      [respond(404, { code: 10004 }), "not_member"],
      [respond(401, { code: 0 }), "reauth"],
    ];
    for (const [res, expected] of cases) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res));
      expect(await checkMembership("tok")).toBe(expected);
    }
  });

  it("gives up with error after repeated server failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => respond(500, {})));
    expect(await checkMembership("tok")).toBe("error");
  });

  it("treats any member as verified when no verified role is configured", async () => {
    vi.stubEnv("DISCORD_VERIFIED_ROLE_ID", "");
    for (const [res, expected] of [[respond(200, { roles: [] }), "verified"]] as Array<[Response, string]>) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res));
      expect(await checkMembership("tok")).toBe(expected);
    }
  });

  it("sends a DiscordBot User-Agent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(200, { roles: [VERIFIED] }));
    vi.stubGlobal("fetch", fetchMock);
    await checkMembership("tok");
    expect(fetchMock.mock.calls[0][1].headers["User-Agent"]).toMatch(/^DiscordBot /);
  });

  it("waits out a short rate limit once, then reports the real answer", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respond(429, { retry_after: 0.05 }))
      .mockResolvedValueOnce(respond(200, { roles: [VERIFIED] }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await checkMembership("tok")).toBe("verified");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a one-off Discord refusal (403 / 5xx) instead of failing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respond(403, { message: "internal network error", code: 40333 }))
      .mockResolvedValueOnce(respond(502, {}))
      .mockResolvedValueOnce(respond(200, { roles: [VERIFIED] }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await checkMembership("tok")).toBe("verified");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("falls back to a recent confirmed verification only when Discord can't be reached", async () => {
    const res = { cookies: { set: vi.fn() } } as any;
    const req = { nextUrl: { protocol: "https:" }, headers: { get: () => null } } as any;
    markVerified(res, req, "123456789012345678");
    const cookie = res.cookies.set.mock.calls[0][0].value;
    const reqWithOk = { cookies: { get: (n: string) => (n === "atom_dc_ok" ? { value: cookie } : undefined) } } as any;
    const who = { id: "123456789012345678", accessToken: "tok" };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(429, { retry_after: 30 })));
    expect(await membershipFor(reqWithOk, who)).toBe("verified");
    // someone else's cookie doesn't count
    expect(await membershipFor(reqWithOk, { ...who, id: "999999999999999999" })).toBe("error");
    // a real "not verified" answer always wins over the memory
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { roles: [] })));
    expect(await membershipFor(reqWithOk, who)).toBe("not_verified");
  });

  it("reports error (try again) on a long rate limit instead of waiting", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(429, { retry_after: 30 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await checkMembership("tok")).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
