/**
 * Accounts. A person connects once with their email: the server sends a
 * six-digit code, verifies it, and hands back a long-lived key that lives in
 * the user's home dir (~/.artifacts/credentials.json). That key is the refresh
 * token; short-lived access tokens signed with SIGNING_SECRET are what agents
 * and the API actually send.
 *
 * Nothing here touches storage: the account room keeps only the hashes.
 */

import { randomToken, sha256Hex, signHmac, timingSafeEqual } from "./tokens";

export const ACCESS_TOKEN_PREFIX = "at1.";
export const REFRESH_KEY_PREFIX = "rt.";

/** How long an emailed code is valid, and how long an access token lives. */
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;
export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const value = normalizeEmail(email);
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * `u_<hex>` — derived from the email, so the account room can be addressed
 * without a lookup table (same trick as the canvas id in a share token).
 */
export async function userIdForEmail(email: string): Promise<string> {
  const digest = await sha256Hex(`artifacts-user:${normalizeEmail(email)}`);
  return `u_${digest.slice(0, 20)}`;
}

/** `rt.<userId>.<secret>` — the key saved in the user's home dir. */
export function newRefreshKey(userId: string): string {
  return `${REFRESH_KEY_PREFIX}${userId}.${randomToken(32)}`;
}

export type ParsedRefreshKey = { userId: string };

export function parseRefreshKey(key: string): ParsedRefreshKey | null {
  if (!key.startsWith(REFRESH_KEY_PREFIX)) return null;
  const parts = key.slice(REFRESH_KEY_PREFIX.length).split(".");
  if (parts.length !== 2) return null;
  const [userId, secret] = parts as [string, string];
  if (!userId.startsWith("u_") || secret.length < 32) return null;
  return { userId };
}

/** What the account room stores for a key: the hash, never the key itself. */
export function hashRefreshKey(key: string): Promise<string> {
  return sha256Hex(key);
}

/** Six digits; the code is short-lived and compared only as a hash. */
export function newEmailCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const n = (((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0) % 1_000_000;
  return String(n).padStart(6, "0");
}

export function hashEmailCode(code: string): Promise<string> {
  return sha256Hex(`artifacts-code:${code.trim()}`);
}

function accessMessage(userId: string, expiresAt: number): string {
  return `artifacts-access:${userId}:${expiresAt}`;
}

export type SignedAccessToken = { token: string; expiresAt: number };

/** `at1.<userId>.<expiresAt>.<signature>` — short-lived, no storage lookup. */
export async function signAccessToken(secret: string, userId: string, now = Date.now()): Promise<SignedAccessToken> {
  const expiresAt = now + ACCESS_TOKEN_TTL_MS;
  const signature = await signHmac(secret, accessMessage(userId, expiresAt));
  return { token: `${ACCESS_TOKEN_PREFIX}${userId}.${expiresAt}.${signature}`, expiresAt };
}

export type VerifiedAccessToken = { userId: string; expiresAt: number };

export async function verifyAccessToken(secret: string, token: string, now = Date.now()): Promise<VerifiedAccessToken | null> {
  if (!token.startsWith(ACCESS_TOKEN_PREFIX)) return null;
  const parts = token.slice(ACCESS_TOKEN_PREFIX.length).split(".");
  if (parts.length !== 3) return null;
  const [userId, rawExpiresAt, signature] = parts as [string, string, string];
  const expiresAt = Number(rawExpiresAt);
  if (!userId.startsWith("u_") || !Number.isFinite(expiresAt) || expiresAt <= now || !signature) return null;
  const expected = await signHmac(secret, accessMessage(userId, expiresAt));
  return timingSafeEqual(expected, signature) ? { userId, expiresAt } : null;
}

export function isAccessToken(value: string): boolean {
  return value.startsWith(ACCESS_TOKEN_PREFIX);
}
