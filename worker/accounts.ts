import {
  CODE_TTL_MS,
  MAX_CODE_ATTEMPTS,
  hashEmailCode,
  hashRefreshKey,
  newEmailCode,
  newRefreshKey,
  normalizeEmail,
} from "../shared/accounts";
import { timingSafeEqual } from "../shared/tokens";
import type { Env } from "./env";
import { json } from "./http";
import type { RoomResult } from "./rooms";

/**
 * One account per email, addressed by the user id derived from that email. It
 * keeps only hashes: the pending email code and the refresh key that lives in
 * the user's home dir. The email address itself is kept so `me` can show it.
 *
 * The same class also holds the deployment owner (`idFromName("owner")`): the
 * first email to connect owns this deployment, so a public URL cannot be
 * claimed by whoever finds it first.
 */

const ACCOUNT_KEY = "account";
const PENDING_KEY = "pending";
const OWNER_KEY = "owner";

export type AccountRecord = {
  id: string;
  email: string;
  createdAt: number;
  refreshHash: string;
};

type PendingCode = {
  userId: string;
  email: string;
  hash: string;
  expiresAt: number;
  attempts: number;
};

type OwnerRecord = { userId: string; email: string; createdAt: number };

export class AccountRoom implements DurableObject {
  private ctx: DurableObjectState;

  constructor(ctx: DurableObjectState, _env: Env) {
    this.ctx = ctx;
  }

  async fetch(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as { action?: string; [k: string]: unknown } | null;
    if (!body?.action) return json({ error: "bad_request", message: "Send { action: string }." }, 400);

    try {
      switch (body.action) {
        case "code.create":
          return await this.createCode(String(body.userId ?? ""), String(body.email ?? ""));
        case "code.verify":
          return await this.verifyCode(String(body.email ?? ""), String(body.code ?? ""));
        case "refresh.verify":
          return await this.verifyRefresh(String(body.key ?? ""));
        case "get":
          return await this.getAccount();
        case "owner.get":
          return await this.getOwner();
        case "owner.claim":
          return await this.claimOwner(String(body.userId ?? ""), String(body.email ?? ""));
        default:
          return json({ error: "bad_request", message: `Unknown action “${body.action}”.` }, 400);
      }
    } catch (error) {
      console.error("account error", error);
      return json({ error: "internal", message: error instanceof Error ? error.message : "Unknown error" }, 500);
    }
  }

  private async createCode(userId: string, rawEmail: string): Promise<Response> {
    const email = normalizeEmail(rawEmail);
    if (!userId || !email) return json({ error: "bad_request", message: "Send { userId, email }." }, 400);
    const code = newEmailCode();
    const now = Date.now();
    const pending: PendingCode = {
      userId,
      email,
      hash: await hashEmailCode(code),
      expiresAt: now + CODE_TTL_MS,
      attempts: 0,
    };
    await this.ctx.storage.put(PENDING_KEY, pending);
    await this.ctx.storage.setAlarm(pending.expiresAt);
    return json({ ok: true, userId, email, code, expiresAt: pending.expiresAt });
  }

  private async verifyCode(rawEmail: string, rawCode: string): Promise<Response> {
    const email = normalizeEmail(rawEmail);
    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) {
      return json({ error: "bad_request", message: "Send the six-digit code from the email." }, 400);
    }

    const pending = await this.ctx.storage.get<PendingCode>(PENDING_KEY);
    const now = Date.now();
    if (!pending || pending.expiresAt <= now || pending.email !== email) {
      return json(
        { error: "forbidden", message: "That code expired or was never requested. Run the connect command again for a new one." },
        403,
      );
    }
    if (pending.attempts >= MAX_CODE_ATTEMPTS) {
      await this.ctx.storage.delete(PENDING_KEY);
      return json(
        { error: "forbidden", message: "Too many wrong guesses for this code. Run the connect command again for a new one." },
        403,
      );
    }

    const hash = await hashEmailCode(code);
    if (!timingSafeEqual(hash, pending.hash)) {
      await this.ctx.storage.put(PENDING_KEY, { ...pending, attempts: pending.attempts + 1 } satisfies PendingCode);
      const left = MAX_CODE_ATTEMPTS - pending.attempts - 1;
      return json({ error: "forbidden", message: `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` }, 403);
    }

    await this.ctx.storage.delete(PENDING_KEY);

    const existing = await this.ctx.storage.get<AccountRecord>(ACCOUNT_KEY);
    const account: AccountRecord = existing ?? { id: pending.userId, email, createdAt: now, refreshHash: "" };
    const key = newRefreshKey(account.id);
    account.refreshHash = await hashRefreshKey(key);
    account.email = email;
    await this.ctx.storage.put(ACCOUNT_KEY, account);
    return json({ ok: true, userId: account.id, email: account.email, key, createdAt: account.createdAt });
  }

  private async verifyRefresh(rawKey: string): Promise<Response> {
    const account = await this.ctx.storage.get<AccountRecord>(ACCOUNT_KEY);
    if (!account?.refreshHash) {
      return json({ error: "forbidden", message: "Unknown key. Run the connect command to connect this machine." }, 403);
    }
    const hash = await hashRefreshKey(rawKey);
    if (!timingSafeEqual(hash, account.refreshHash)) {
      return json(
        { error: "forbidden", message: "That key was replaced by a newer connect. Run the connect command again." },
        403,
      );
    }
    return json({ ok: true, userId: account.id, email: account.email });
  }

  private async getAccount(): Promise<Response> {
    const account = await this.ctx.storage.get<AccountRecord>(ACCOUNT_KEY);
    if (!account) return json({ error: "not_found", message: "No account for that email yet." }, 404);
    return json({ ok: true, userId: account.id, email: account.email, createdAt: account.createdAt });
  }

  private async getOwner(): Promise<Response> {
    const owner = (await this.ctx.storage.get<OwnerRecord>(OWNER_KEY)) ?? null;
    return json({ ok: true, owner });
  }

  private async claimOwner(userId: string, rawEmail: string): Promise<Response> {
    const email = normalizeEmail(rawEmail);
    const owner = await this.ctx.storage.get<OwnerRecord>(OWNER_KEY);
    if (owner && owner.userId !== userId) {
      return json(
        {
          error: "forbidden",
          message: "This Artifacts deployment is already registered to a different email. Connect with that email instead.",
        },
        403,
      );
    }
    if (!owner) {
      await this.ctx.storage.put(OWNER_KEY, { userId, email, createdAt: Date.now() } satisfies OwnerRecord);
    }
    return json({ ok: true, owner: { userId, email } });
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.delete(PENDING_KEY);
  }
}

export function accountStub(env: Env, name: string): DurableObjectStub {
  return env.ACCOUNTS.get(env.ACCOUNTS.idFromName(name));
}

/** Call an action on an account room. Never throws — errors come back as values. */
export async function callAccount<T>(env: Env, name: string, body: { action: string; [k: string]: unknown }): Promise<RoomResult<T>> {
  const response = await accountStub(env, name).fetch("https://account.internal/a", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !payload) {
    return {
      ok: false,
      status: response.status,
      error: typeof payload?.error === "string" ? payload.error : "internal",
      message: typeof payload?.message === "string" ? payload.message : undefined,
    };
  }
  return { ok: true, status: response.status, data: payload as T };
}
