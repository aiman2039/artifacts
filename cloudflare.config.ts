import { bindings, defineConfig, exports } from "cf/config";

/**
 * Secret-like files were detected but not read or migrated: .dev.vars. Only `secrets.required` entries are migrated.
 * @see https://developers.cloudflare.com/workers/configuration/secrets/
 */

export default defineConfig({
	worker: {
		name: "canvas",
		compatibilityDate: "2025-11-01",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "worker/index.ts",
		observability: {
			enabled: true,
		},
		assets: {
			notFoundHandling: "single-page-application",
			runWorkerFirst: true,
		},
		env: {
			CANVAS: bindings.durableObject({
				/**
				 * cf migrate: `CANVAS` binds to `CanvasRoom`, which this Worker exports. Use `exports.CanvasRoom` from `cloudflare:workers` (or `ctx.exports.CanvasRoom`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `CANVAS` from `worker.env`. `exports` needs a `compatibilityDate` of `2025-11-17` or later, or the `enable_ctx_exports` compatibility flag.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "canvas",
				exportName: "CanvasRoom",
			}),
			LIMITER: bindings.durableObject({
				/**
				 * cf migrate: `LIMITER` binds to `RateLimiter`, which this Worker exports. Use `exports.RateLimiter` from `cloudflare:workers` (or `ctx.exports.RateLimiter`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `LIMITER` from `worker.env`. `exports` needs a `compatibilityDate` of `2025-11-17` or later, or the `enable_ctx_exports` compatibility flag.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "canvas",
				exportName: "RateLimiter",
			}),
			ACCOUNTS: bindings.durableObject({
				/**
				 * cf migrate: `ACCOUNTS` binds to `AccountRoom`, which this Worker exports. Use `exports.AccountRoom` from `cloudflare:workers` (or `ctx.exports.AccountRoom`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `ACCOUNTS` from `worker.env`. `exports` needs a `compatibilityDate` of `2025-11-17` or later, or the `enable_ctx_exports` compatibility flag.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "canvas",
				exportName: "AccountRoom",
			}),
			ASSETS: bindings.assets(),
			/** Signs share links and access tokens. Set it with `cf secret put SIGNING_SECRET` before connecting or sharing anything. */
			SIGNING_SECRET: bindings.secret(),
			/** Sends the one-time connect code by email. Required in production; empty on localhost, where the code comes back in the response. */
			RESEND_API_KEY: bindings.secret(),
			/** From address for those emails. Edit it to a domain you verified with Resend. */
			EMAIL_FROM: bindings.text("Artifacts <onboarding@resend.dev>"),
		},
		exports: {
			CanvasRoom: exports.durableObject({
				storage: "sqlite",
			}),
			RateLimiter: exports.durableObject({
				storage: "sqlite",
			}),
			AccountRoom: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
