import { D1RepositoryBundle, type D1DatabaseLike } from "@openthesia/shared/server";
import type { ExportedHandlerScheduledHandler } from "@cloudflare/workers-types";
import { createApp, type KvLike, type RateLimiterLike } from "./app.js";

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  DB: D1DatabaseLike;
  LEADERBOARD_KV: KvLike;
  AUTH_LIMITER?: RateLimiterLike;
  RANKED_LIMITER?: RateLimiterLike;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  OAUTH_STATE_SECRET: string;
  JWT_ED25519_PRIVATE_KEY: string;
  JWT_ED25519_PUBLIC_KEY: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  PASSKEY_RP_ID?: string;
}

const app = createApp((c) => {
  const env = c.env as unknown as Env;
  const repo = new D1RepositoryBundle(env.DB);
  return {
    authRepo: repo,
    rankedRepo: repo,
    leaderboardRepo: repo,
    kv: env.LEADERBOARD_KV,
    authLimiter: env.AUTH_LIMITER,
    rankedLimiter: env.RANKED_LIMITER,
    checkReady: async () => {
      await env.DB.exec("SELECT 1;");
      return true;
    },
    env,
  };
});

// Fallback non-API routes to Workers Static Assets binding
app.all("*", (c) => {
  const env = c.env as unknown as Env;
  return env.ASSETS.fetch(c.req.raw);
});

const scheduled: ExportedHandlerScheduledHandler<Env> = async (_controller, env) => {
  const repo = new D1RepositoryBundle(env.DB);
  const snapshot = await repo.getGlobalTopSnapshot(25);
  await env.LEADERBOARD_KV.put("leaderboard:snapshot:v1", JSON.stringify(snapshot), {
    expirationTtl: 600,
  });
};

export default {
  fetch: app.fetch,
  scheduled,
};
