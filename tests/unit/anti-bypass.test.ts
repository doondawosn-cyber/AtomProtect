// tests/unit/anti-bypass.test.ts
//
// Adversarial ("stress") tests for the checkpoint anti-bypass TOKEN + CRYPTO layer
// (lib/anti-bypass.ts). Each test plays the attacker and tries a concrete, known bypass
// technique; the assertion is that the server rejects it.
//
// Layering note — what this file does and does NOT cover:
//   • lib/anti-bypass.ts (tested here) owns the *cryptographic* guarantees: tokens can't be
//     forged/tampered/replayed/expired, are bound to an IP and a script, dwell time is enforced
//     from a server timestamp, and a proof-of-work must be solved.
//   • Step *ordering* (step N requires step N-1 recorded), Work.ink API verification, the per-IP
//     flow throttle and the 3-strike IP/HWID lockout live in the route + database
//     (app/api/checkpoints/session/route.ts, app/api/claim/route.ts, lib/store.ts). Those are
//     integration concerns and are intentionally out of scope for this pure-unit suite.
import { describe, it, expect } from "vitest";
import crypto from "crypto";
import {
  antiBypassService,
  createSignedToken,
  verifySignedToken,
  verifyPoWSolution,
  POW_DIFFICULTY,
  type ActiveStepTokenPayload,
  type GatewayTokenPayload,
  type ClaimTokenPayload,
} from "@/lib/anti-bypass";

const IP = "203.0.113.7";
const OTHER_IP = "198.51.100.9";
const SCRIPT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

/** Brute-forces a valid proof-of-work solution the same way an honest client would. */
function solvePow(nonce: string, difficulty: number): string {
  const prefix = "0".repeat(difficulty);
  for (let i = 0; i < 50_000_000; i++) {
    const s = i.toString(36);
    if (crypto.createHash("sha256").update(nonce + s).digest("hex").startsWith(prefix)) return s;
  }
  throw new Error("PoW not found (difficulty too high for test)");
}

function activeToken(over: Partial<ActiveStepTokenPayload> = {}): { token: string; nonce: string; payload: ActiveStepTokenPayload } {
  const nonce = crypto.randomBytes(8).toString("hex");
  const payload: ActiveStepTokenPayload = {
    t: "active",
    sid: crypto.randomUUID(),
    step: 0,
    total: 1,
    ip: IP,
    startedAt: Date.now() - 10_000, // 10s ago → dwell satisfied for a 5s step
    duration: 5,
    scriptId: SCRIPT,
    powNonce: nonce,
    powDifficulty: POW_DIFFICULTY,
    exp: Date.now() + 60_000,
    ...over,
  };
  return { token: createSignedToken(payload), nonce: payload.powNonce, payload };
}

describe("anti-bypass: token signature integrity", () => {
  it("rejects a token forged with the wrong HMAC secret", () => {
    const b64 = Buffer.from(JSON.stringify({ t: "claim", sid: "x", scriptId: SCRIPT, ip: IP, completedAt: Date.now(), exp: Date.now() + 60_000 })).toString("base64url");
    const forgedSig = crypto.createHmac("sha256", "attacker-guessed-secret").update(b64).digest("base64url");
    const res = verifySignedToken(`${b64}.${forgedSig}`);
    expect(res.valid).toBe(false);
  });

  it("rejects a tampered payload (signature no longer matches)", () => {
    const { token } = activeToken();
    const [b64, sig] = token.split(".");
    // Flip the last base64url char of the payload — classic "edit the claims, keep the sig" attempt.
    const flipped = b64.slice(0, -1) + (b64.slice(-1) === "A" ? "B" : "A");
    expect(verifySignedToken(`${flipped}.${sig}`).valid).toBe(false);
  });

  it("rejects malformed tokens", () => {
    for (const bad of ["", "nodot", "a.b.c", ".", "..", "onlyb64."]) {
      expect(verifySignedToken(bad).valid).toBe(false);
    }
  });

  it("rejects an expired token even though its signature is valid", () => {
    const token = createSignedToken({ t: "claim", sid: "s", scriptId: SCRIPT, ip: IP, completedAt: Date.now(), exp: Date.now() - 1 } satisfies ClaimTokenPayload);
    const res = verifySignedToken(token);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/expired/i);
  });
});

describe("anti-bypass: gateway step", () => {
  function gatewayToken(over: Partial<GatewayTokenPayload> = {}): string {
    return createSignedToken({
      t: "gw", sid: crypto.randomUUID(), step: 0, total: 1, ip: IP,
      targetUrl: "https://work.ink/abc", duration: 5, scriptId: SCRIPT,
      exp: Date.now() + 60_000, ...over,
    } satisfies GatewayTokenPayload);
  }

  it("resolves a valid gateway token to its signed destination (not an attacker-supplied one)", () => {
    const res = antiBypassService.resolveGateway(gatewayToken({ targetUrl: "https://youtube.com/x" }), IP);
    expect(res.success).toBe(true);
    expect(res.targetUrl).toBe("https://youtube.com/x");
  });

  it("refuses to start a step from a different IP than the one the token is bound to", () => {
    const res = antiBypassService.startStep(gatewayToken(), OTHER_IP);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/network mismatch/i);
  });

  it("refuses to start a step from a non-gateway token type", () => {
    // Feed startStep a *claim* token — type confusion attempt.
    const claim = createSignedToken({ t: "claim", sid: "s", scriptId: SCRIPT, ip: IP, completedAt: Date.now(), exp: Date.now() + 60_000 } satisfies ClaimTokenPayload);
    const res = antiBypassService.startStep(claim, IP);
    expect(res.success).toBe(false);
  });
});

describe("anti-bypass: dwell time + proof of work (verifyStep)", () => {
  it("rejects completion before the server-side dwell timer elapses", () => {
    const { token, nonce } = activeToken({ startedAt: Date.now(), duration: 5 }); // 0s elapsed
    const res = antiBypassService.verifyStep(token, IP, solvePow(nonce, POW_DIFFICULTY));
    expect(res.success).toBe(false);
    expect(res.remainingSeconds).toBeGreaterThan(0);
  });

  it("flags a wrong/empty proof-of-work as a bypass attempt", () => {
    const { token } = activeToken();
    const wrong = antiBypassService.verifyStep(token, IP, "definitely-not-a-valid-pow");
    expect(wrong.success).toBe(false);
    expect(wrong.bypassDetected).toBe(true);
  });

  it("rejects a step verified from a different IP", () => {
    const { token, nonce } = activeToken();
    const res = antiBypassService.verifyStep(token, OTHER_IP, solvePow(nonce, POW_DIFFICULTY));
    expect(res.success).toBe(false);
  });

  it("issues a claim token only after dwell + PoW are both satisfied on the final step", () => {
    const { token, nonce } = activeToken({ step: 0, total: 1 });
    const res = antiBypassService.verifyStep(token, IP, solvePow(nonce, POW_DIFFICULTY));
    expect(res.success).toBe(true);
    expect(res.allCompleted).toBe(true);
    expect(res.claimToken).toBeTruthy();
  });

  it("does not short-circuit to a claim token on a non-final step", () => {
    const { token, nonce } = activeToken({ step: 0, total: 3 });
    const res = antiBypassService.verifyStep(token, IP, solvePow(nonce, POW_DIFFICULTY));
    expect(res.success).toBe(true);
    expect(res.allCompleted).toBe(false);
    expect(res.claimToken).toBeUndefined();
    expect(res.nextStep).toBe(1);
  });
});

describe("anti-bypass: claim token consumption", () => {
  function freshClaim(over: Partial<ClaimTokenPayload> = {}): string {
    return createSignedToken({
      t: "claim", sid: crypto.randomUUID(), scriptId: SCRIPT, ip: IP,
      completedAt: Date.now(), exp: Date.now() + 60_000, ...over,
    } satisfies ClaimTokenPayload);
  }

  it("accepts a valid claim token exactly once (replay is rejected)", () => {
    const token = freshClaim();
    const sid = verifySignedToken<ClaimTokenPayload>(token).payload!.sid;
    const first = antiBypassService.verifyAndConsumeClaimToken(sid, token, IP, SCRIPT);
    expect(first.valid).toBe(true);
    const replay = antiBypassService.verifyAndConsumeClaimToken(sid, token, IP, SCRIPT);
    expect(replay.valid).toBe(false);
    expect(replay.error).toMatch(/consumed/i);
  });

  it("rejects a claim token redeemed from a different IP", () => {
    const token = freshClaim();
    const sid = verifySignedToken<ClaimTokenPayload>(token).payload!.sid;
    const res = antiBypassService.verifyAndConsumeClaimToken(sid, token, OTHER_IP, SCRIPT);
    expect(res.valid).toBe(false);
  });

  it("rejects a claim token minted for one script being redeemed on another", () => {
    const token = freshClaim({ scriptId: SCRIPT });
    const sid = verifySignedToken<ClaimTokenPayload>(token).payload!.sid;
    const res = antiBypassService.verifyAndConsumeClaimToken(sid, token, IP, "ffffffff-1111-2222-3333-444444444444");
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/different script/i);
  });

  it("rejects a non-claim token (type confusion) at the claim step", () => {
    const gw = createSignedToken({ t: "gw", sid: "s", step: 0, total: 1, ip: IP, targetUrl: "https://x", duration: 5, scriptId: SCRIPT, exp: Date.now() + 60_000 } satisfies GatewayTokenPayload);
    const res = antiBypassService.verifyAndConsumeClaimToken("s", gw, IP, SCRIPT);
    expect(res.valid).toBe(false);
  });
});

describe("anti-bypass: proof-of-work difficulty", () => {
  it("uses a difficulty of at least 4 hex nibbles by default", () => {
    expect(POW_DIFFICULTY).toBeGreaterThanOrEqual(4);
  });

  it("verifyPoWSolution accepts a correct solution and rejects a near-miss", () => {
    const nonce = crypto.randomBytes(8).toString("hex");
    const sol = solvePow(nonce, POW_DIFFICULTY);
    expect(verifyPoWSolution(nonce, sol, POW_DIFFICULTY)).toBe(true);
    expect(verifyPoWSolution(nonce, sol + "x", POW_DIFFICULTY)).toBe(false);
    expect(verifyPoWSolution(nonce, "", POW_DIFFICULTY)).toBe(false);
  });
});
