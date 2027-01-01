import { describe, expect, it } from "vitest";
import {
  hashConnectCode,
  hashKey,
  newCanvasId,
  newCanvasKey,
  newConnectCode,
  newNonce,
  parseConnectCode,
  shareTokenCanvasId,
  signShareToken,
  timingSafeEqual,
  verifyShareToken,
} from "./tokens";

const SECRET = "test-secret";

describe("tokens", () => {
  it("mints ids and keys with the expected prefixes and enough entropy", () => {
    expect(newCanvasId()).toMatch(/^c_[A-Za-z0-9_-]{20,}$/);
    expect(newCanvasKey()).toMatch(/^k_[A-Za-z0-9_-]{40,}$/);
    expect(newCanvasId()).not.toBe(newCanvasId());
    expect(newNonce()).not.toBe(newNonce());
  });

  it("hashes keys and compares in constant time", async () => {
    const hash = await hashKey("k_secret");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashKey("k_secret")).toBe(hash);
    expect(await hashKey("k_other")).not.toBe(hash);
    expect(timingSafeEqual(hash, hash)).toBe(true);
    expect(timingSafeEqual(hash, hash.slice(0, -1) + "0")).toBe(false);
    expect(timingSafeEqual("short", "longer")).toBe(false);
  });

  it("signs a share token that verifies only with the same secret", async () => {
    const token = await signShareToken(SECRET, "c_abc", "n1");
    expect(token.startsWith("s1.c_abc.n1.")).toBe(true);
    expect(await verifyShareToken(SECRET, token)).toEqual({ canvasId: "c_abc", nonce: "n1" });
    expect(await verifyShareToken("other-secret", token)).toBeNull();
  });

  it("mints connect codes that name their canvas and rejects malformed ones", async () => {
    const canvasId = newCanvasId();
    const code = newConnectCode(canvasId);
    const secret = code.slice(`cp.${canvasId}.`.length);
    expect(code.startsWith(`cp.${canvasId}.`)).toBe(true);
    expect(parseConnectCode(code)).toEqual({ canvasId, secret });
    expect(newConnectCode(canvasId)).not.toBe(code);
    expect(parseConnectCode(`cp.${canvasId}.short`)).toBeNull();
    expect(parseConnectCode(`cp.${canvasId}`)).toBeNull();
    expect(parseConnectCode(`cp.not-a-canvas.${"x".repeat(32)}`)).toBeNull();
    expect(parseConnectCode(`k_${"x".repeat(32)}`)).toBeNull();
    const hash = await hashConnectCode(code);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashConnectCode(code)).toBe(hash);
    expect(await hashConnectCode(newConnectCode(canvasId))).not.toBe(hash);
  });

  it("rejects tampered tokens", async () => {
    const token = await signShareToken(SECRET, "c_abc", "n1");
    const [version, , nonce, signature] = token.split(".") as [string, string, string, string];

    // Same signature reused for another canvas.
    expect(await verifyShareToken(SECRET, [version, "c_other", nonce, signature].join("."))).toBeNull();
    // Signature swapped out.
    expect(await verifyShareToken(SECRET, [version, "c_abc", nonce, signature.slice(0, -2) + "aa"].join("."))).toBeNull();
    // Wrong shape.
    expect(await verifyShareToken(SECRET, "s1.c_abc.n1")).toBeNull();
    expect(await verifyShareToken(SECRET, "s2.c_abc.n1." + signature)).toBeNull();
    expect(await verifyShareToken(SECRET, "")).toBeNull();
    // Non-canvas id.
    expect(await verifyShareToken(SECRET, [version, "x_abc", nonce, signature].join("."))).toBeNull();
  });

  it("reads the canvas id from a share token without the secret", async () => {
    const token = await signShareToken(SECRET, "c_abc", "n1");
    expect(shareTokenCanvasId(token)).toBe("c_abc");
    expect(shareTokenCanvasId("s1.not-a-canvas.n1.sig")).toBeNull();
    expect(shareTokenCanvasId("garbage")).toBeNull();
  });
});
