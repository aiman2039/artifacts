/**
 * Capability tokens. No accounts: whoever holds the key owns the canvas,
 * whoever holds a share token can look at it. Both are verified here, and the
 * share token is signed so the API can find the canvas without a database.
 */

const encoder = new TextEncoder();

export const SHARE_TOKEN_VERSION = "s1";
const SIG_BYTES = 16;

export function base64url(bytes: Uint8Array): string {
  let raw = "";
  for (let i = 0; i < bytes.length; i++) raw += String.fromCharCode(bytes[i] as number);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(bytes = 24): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return base64url(buf);
}

/** `c_...` — public, unguessable, and safe to put in a URL path. */
export function newCanvasId(): string {
  return `c_${randomToken(15)}`;
}

/** `k_...` — the secret that can write to, share and delete a canvas. */
export function newCanvasKey(): string {
  return `k_${randomToken(32)}`;
}

export function newNonce(): string {
  return randomToken(9);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What we store for a canvas key: the hash, never the key itself. */
export function hashKey(key: string): Promise<string> {
  return sha256Hex(key);
}

/** Length-independent-ish comparison, constant time per byte. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const { subtle } = crypto;
  const key = await subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await subtle.sign("HMAC", key, encoder.encode(message));
  return new Uint8Array(sig).slice(0, SIG_BYTES);
}

function shareMessage(canvasId: string, nonce: string): string {
  return `canvas-share:${canvasId}:${nonce}`;
}

/** HMAC-SHA256, truncated to 16 bytes, base64url. Shared by share and access tokens. */
export async function signHmac(secret: string, message: string): Promise<string> {
  return base64url(await hmac(secret, message));
}

/** `s1.<canvasId>.<nonce>.<signature>` — read + interact only, revocable. */
export async function signShareToken(secret: string, canvasId: string, nonce: string): Promise<string> {
  const sig = base64url(await hmac(secret, shareMessage(canvasId, nonce)));
  return [SHARE_TOKEN_VERSION, canvasId, nonce, sig].join(".");
}

export type ParsedShareToken = { canvasId: string; nonce: string };

export async function verifyShareToken(secret: string, token: string): Promise<ParsedShareToken | null> {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [version, canvasId, nonce, sig] = parts as [string, string, string, string];
  if (version !== SHARE_TOKEN_VERSION || !canvasId.startsWith("c_") || !nonce || !sig) return null;
  const expected = base64url(await hmac(secret, shareMessage(canvasId, nonce)));
  return timingSafeEqual(expected, sig) ? { canvasId, nonce } : null;
}

/** Only for the browser: pull the canvas id out of a share token path. */
export function shareTokenCanvasId(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== SHARE_TOKEN_VERSION) return null;
  const canvasId = parts[1] as string;
  return canvasId.startsWith("c_") ? canvasId : null;
}

/**
 * Connect codes let an agent in without ever holding the canvas key: they
 * expire, they are scoped (edit or read-only), and they can be revoked. The
 * canvas id rides in the code so the worker can route to the right room without
 * a lookup table — the id is already public in every URL.
 *
 * Format: `cp.<canvasId>.<secret>`
 */
export const CONNECT_CODE_PREFIX = "cp.";

export function newConnectCode(canvasId: string): string {
  return `${CONNECT_CODE_PREFIX}${canvasId}.${randomToken(24)}`;
}

export type ParsedConnectCode = { canvasId: string; secret: string };

export function parseConnectCode(code: string): ParsedConnectCode | null {
  if (!code.startsWith(CONNECT_CODE_PREFIX)) return null;
  const parts = code.slice(CONNECT_CODE_PREFIX.length).split(".");
  if (parts.length !== 2) return null;
  const [canvasId, secret] = parts as [string, string];
  if (!canvasId.startsWith("c_") || !secret || secret.length < 16) return null;
  return { canvasId, secret };
}

/** What the room stores for a connect code: the hash, never the code itself. */
export function hashConnectCode(code: string): Promise<string> {
  return sha256Hex(code);
}
