import { createPgClient, PgRepositoryBundle } from "@openthesia/shared/server";
import { createApp } from "./app.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("Missing DATABASE_URL environment variable");
  process.exit(1);
}

const pgClient = createPgClient(databaseUrl);
const pgRepo = new PgRepositoryBundle(pgClient);

const app = createApp(() => ({
  authRepo: pgRepo,
  rankedRepo: pgRepo,
  leaderboardRepo: pgRepo,
  checkReady: async () => {
    await pgClient`SELECT 1`;
    return true;
  },
  env: {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    OAUTH_STATE_SECRET: process.env.OAUTH_STATE_SECRET ?? "dev-oauth-secret-change-me",
    JWT_ED25519_PRIVATE_KEY: process.env.JWT_ED25519_PRIVATE_KEY ?? "",
    JWT_ED25519_PUBLIC_KEY: process.env.JWT_ED25519_PUBLIC_KEY ?? "",
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    PASSKEY_RP_ID: process.env.PASSKEY_RP_ID,
  },
}));

const port = Number.parseInt(process.env.PORT ?? "8787", 10);

// Compatible with Bun runtime (used in Distroless Docker container)
const server = (globalThis as unknown as { Bun?: { serve: Function } }).Bun?.serve({
  port,
  fetch: app.fetch,
});

if (server) {
  console.log(JSON.stringify({ event: "server_started", port }));
}

const shutdown = async (signal: string) => {
  console.log(JSON.stringify({ event: "shutdown_signal", signal }));
  try {
    server?.stop?.();
    await pgClient.end({ timeout: 5 });
  } finally {
    process.exit(0);
  }
};

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
