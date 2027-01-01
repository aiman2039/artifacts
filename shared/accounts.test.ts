import { describe, expect, it } from "vitest";
import {
  ACCESS_TOKEN_TTL_MS,
  hashEmailCode,
  hashRefreshKey,
  isAccessToken,
  isValidEmail,
  newEmailCode,
  newRefreshKey,
  normalizeEmail,
  parseRefreshKey,
  signAccessToken,
  userIdForEmail,
  verifyAccessToken,
} from "./accounts";

const SECRET = "test-secret";

describe("accounts", () => {
  it("normalizes and validates email addresses", async () => {
    expect(normalizeEmail("  Me@Example.COM ")).toBe("me@example.com");
    expect(isValidEmail("me@example.com")).toBe(true);
    expect(isValidEmail(" Me@Example.COM ")).toBe(true);
    expect(isValidEmail("nope")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
    expect(isValidEmail("")).toBe(false);
    expect(await userIdForEmail("Me@Example.com")).toBe(await userIdForEmail("me@example.com"));
    expect(await userIdForEmail("me@example.com")).toMatch(/^u_[0-9a-f]{20}$/);
    expect(await userIdForEmail("me@example.com")).not.toBe(await userIdForEmail("you@example.com"));
  });

  it("mints refresh keys that name their user", async () => {
    const userId = await userIdForEmail("me@example.com");
    const key = newRefreshKey(userId);
    expect(key.startsWith(`rt.${userId}.`)).toBe(true);
    expect(parseRefreshKey(key)).toEqual({ userId });
    expect(newRefreshKey(userId)).not.toBe(key);
    expect(parseRefreshKey(newRefreshKey(userId))).toEqual({ userId });
    expect(parseRefreshKey(`rt.${userId}.short`)).toBeNull();
    expect(parseRefreshKey(`rt.not-a-user.${"x".repeat(40)}`)).toBeNull();
    expect(parseRefreshKey(`k_${"x".repeat(40)}`)).toBeNull();
    const hash = await hashRefreshKey(key);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashRefreshKey(key)).toBe(hash);
    expect(await hashRefreshKey(newRefreshKey(userId))).not.toBe(hash);
  });

  it("mints six-digit email codes that hash", async () => {
    const code = newEmailCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(new Set(Array.from({ length: 20 }, newEmailCode)).size).toBeGreaterThan(10);
    const hash = await hashEmailCode(code);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashEmailCode(` ${code} `)).toBe(hash);
    expect(await hashEmailCode("000000")).not.toBe(hash);
  });

  it("signs access tokens that expire and verify only with the same secret", async () => {
    const userId = await userIdForEmail("me@example.com");
    const now = 1_700_000_000_000;
    const { token, expiresAt } = await signAccessToken(SECRET, userId, now);
    expect(expiresAt).toBe(now + ACCESS_TOKEN_TTL_MS);
    expect(isAccessToken(token)).toBe(true);
    expect(token.startsWith(`at1.${userId}.`)).toBe(true);
    expect(await verifyAccessToken(SECRET, token, now)).toEqual({ userId, expiresAt });
    expect(await verifyAccessToken("other-secret", token, now)).toBeNull();
    expect(await verifyAccessToken(SECRET, token, expiresAt)).toBeNull();
    expect(await verifyAccessToken(SECRET, "at1." + userId + "." + expiresAt + ".tampered", now)).toBeNull();
    expect(await verifyAccessToken(SECRET, "at1.nope.123.sig", now)).toBeNull();
    expect(await verifyAccessToken(SECRET, "s1.c_abc.n1.sig", now)).toBeNull();
    expect(isAccessToken("k_secret")).toBe(false);
  });
});
