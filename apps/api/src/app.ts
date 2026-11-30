import {
  type AuthRepo,
  type LeaderboardRepo,
  MAX_REPLAY_BYTES,
  OFFICIAL_CHARTS,
  type RankedRepo,
  REPLAY_FLAG_MIC_MODE,
  verifyAndScoreReplay,
} from "@openthesia/shared";
import { Hono, type Context } from "hono";
import {
  fromBase64Url,
  randomTokenBase64Url,
  sha256Base64Url,
  sha256Hex,
  signEd25519Token,
  signHmacPayload,
  verifyEd25519Token,
  verifyEs256Signature,
  verifyHmacPayload,
} from "./crypto.js";

export interface RateLimiterLike {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export interface ApiDeps {
  authRepo: AuthRepo;
  rankedRepo: RankedRepo;
  leaderboardRepo: LeaderboardRepo;
  kv?: KvLike;
  authLimiter?: RateLimiterLike;
  rankedLimiter?: RateLimiterLike;
  checkReady?: () => Promise<boolean>;
  env: {
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    OAUTH_STATE_SECRET: string;
    JWT_ED25519_PRIVATE_KEY: string;
    JWT_ED25519_PUBLIC_KEY: string;
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET_KEY?: string;
    PASSKEY_RP_ID?: string;
    ALLOWED_ORIGINS?: string;
  };
}

interface AccessJwtPayload {
  sub: string;
  name: string;
  email: string;
  exp: number;
  iat: number;
}

interface RunTicketPayload {
  nonce: string;
  sub: string;
  lesson: number;
  chartSha256: string;
  mode: number;
  issuedAtMs: number;
  exp: number;
}

interface OAuthStatePayload {
  state: string;
  codeVerifier: string;
  nonce: string;
  redirectOrigin: string;
  exp: number;
}

const REFRESH_COOKIE_NAME_HTTPS = "__Secure-rt";
const REFRESH_COOKIE_NAME_HTTP = "ot_rt_dev";
const OAUTH_COOKIE_HTTPS = "__Host-oauth_tx";
const OAUTH_COOKIE_HTTP = "ot_oauth_tx";

const REFRESH_TTL_SEC = 30 * 24 * 60 * 60;
const ACCESS_TTL_SEC = 5 * 60; // 5-minute Ed25519 Access Token
const GRACE_WINDOW_SEC = 4;

const metrics = {
  requestsTotal: 0,
  authLoginsTotal: 0,
  rankedSubmitsTotal: 0,
  rankedRejectedTotal: 0,
};

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      map[k] = decodeURIComponent(v);
    } catch {
      map[k] = v;
    }
  }
  return map;
}

async function readJsonBody<T>(c: Context): Promise<T | null> {
  try {
    return (await c.req.json()) as T;
  } catch {
    return null;
  }
}

function buildSessionHintCookie(c: Context, active: boolean, maxAgeSec = REFRESH_TTL_SEC): string {
  const https = isHttpsRequest(c);
  const secureFlag = https ? " Secure;" : "";
  return `ot_has_session=${active ? "1" : ""}; Path=/;${secureFlag} SameSite=Lax; Max-Age=${active ? maxAgeSec : 0}`;
}

function getClientIp(c: Context): string {
  return (
    c.req.header("cf-connecting-ip") ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "127.0.0.1"
  );
}

function getRequestOrigin(c: Context): string {
  const url = new URL(c.req.url);
  const proto = c.req.header("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = c.req.header("host") || url.host;
  return `${proto}://${host}`;
}

function isHttpsRequest(c: Context): boolean {
  return getRequestOrigin(c).startsWith("https://");
}

function buildRefreshCookie(c: Context, rawToken: string, maxAgeSec: number): string {
  const https = isHttpsRequest(c);
  const name = https ? REFRESH_COOKIE_NAME_HTTPS : REFRESH_COOKIE_NAME_HTTP;
  const secureFlag = https ? " Secure;" : "";
  return `${name}=${encodeURIComponent(rawToken)}; Path=/api/v1/auth; HttpOnly;${secureFlag} SameSite=Lax; Max-Age=${maxAgeSec}`;
}

function readRefreshCookie(c: Context): string | null {
  const cookies = parseCookies(c.req.header("cookie"));
  const https = isHttpsRequest(c);
  return cookies[https ? REFRESH_COOKIE_NAME_HTTPS : REFRESH_COOKIE_NAME_HTTP] ?? null;
}

function validateCsrfPost(c: Context): boolean {
  const ct = (c.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (ct !== "application/json" && ct !== "application/octet-stream") {
    return false;
  }
  const sfs = c.req.header("sec-fetch-site");
  if (sfs) return sfs === "same-origin";
  const origin = c.req.header("origin");
  return origin === getRequestOrigin(c);
}

async function verifyTurnstileIfConfigured(
  c: Context,
  token: string | undefined,
  expectedAction: string,
  secret: string | undefined,
): Promise<boolean> {
  if (!secret) return true;
  if (!token) return false;
  const host = new URL(getRequestOrigin(c)).hostname;
  const body = new URLSearchParams({
    secret,
    response: token,
    remoteip: getClientIp(c),
  });
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body,
  });
  if (!res.ok) return false;
  const data = (await res.json()) as {
    success?: boolean;
    hostname?: string;
    action?: string;
  };
  return Boolean(data.success && data.hostname === host && data.action === expectedAction);
}

async function readStreamWithHardCap(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const ch of chunks) {
    out.set(ch, off);
    off += ch.byteLength;
  }
  return out;
}

export function createApp(getDeps: (c: Context) => ApiDeps): Hono {
  const app = new Hono();

  app.use("*", async (c, next) => {
    metrics.requestsTotal++;
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    if (c.req.path.startsWith("/api/v1/auth") || c.req.path.startsWith("/api/v1/ranked")) {
      c.header("Cache-Control", "no-store");
    }
  });

  app.get("/healthz", (c) => c.json({ ok: true, ts: Date.now() }));

  app.get("/readyz", async (c) => {
    const deps = getDeps(c);
    try {
      const ok = deps.checkReady ? await deps.checkReady() : true;
      return c.json({ ready: ok }, ok ? 200 : 503);
    } catch {
      return c.json({ ready: false }, 503);
    }
  });

  app.get("/metrics", (c) => {
    const body = [
      `openthesia_requests_total ${metrics.requestsTotal}`,
      `openthesia_auth_logins_total ${metrics.authLoginsTotal}`,
      `openthesia_ranked_submits_total ${metrics.rankedSubmitsTotal}`,
      `openthesia_ranked_rejected_total ${metrics.rankedRejectedTotal}`,
    ].join("\n");
    return c.text(body, 200, { "Content-Type": "text/plain; version=0.0.4" });
  });

  app.get("/api/v1/config", (c) => {
    const deps = getDeps(c);
    const reqHost = new URL(getRequestOrigin(c)).hostname;
    return c.json({
      googleEnabled: Boolean(deps.env.GOOGLE_CLIENT_ID && deps.env.GOOGLE_CLIENT_SECRET),
      turnstileSiteKey: deps.env.TURNSTILE_SITE_KEY ?? null,
      passkeyRpId: deps.env.PASSKEY_RP_ID ?? reqHost,
    });
  });

  // ── Google OAuth 2.0 Authorization Code + PKCE ─────────────────────────────
  app.get("/api/v1/auth/google/start", async (c) => {
    const deps = getDeps(c);
    if (!deps.env.GOOGLE_CLIENT_ID || !deps.env.GOOGLE_CLIENT_SECRET) {
      return c.json({ error: "google_oauth_not_configured" }, 503);
    }
    if (deps.authLimiter) {
      const rl = await deps.authLimiter.limit({ key: `auth:${getClientIp(c)}` });
      if (!rl.success) return c.json({ error: "rate_limited" }, 429);
    }

    const origin = getRequestOrigin(c);
    const https = origin.startsWith("https://");
    const state = randomTokenBase64Url(24);
    const codeVerifier = randomTokenBase64Url(32);
    const nonce = randomTokenBase64Url(16);
    const codeChallenge = await sha256Base64Url(codeVerifier);
    const nowSec = Math.floor(Date.now() / 1000);

    const txCookieVal = await signHmacPayload(
      {
        state,
        codeVerifier,
        nonce,
        redirectOrigin: origin,
        exp: nowSec + 600,
      } satisfies OAuthStatePayload,
      deps.env.OAUTH_STATE_SECRET,
    );

    const cookieName = https ? OAUTH_COOKIE_HTTPS : OAUTH_COOKIE_HTTP;
    const secureFlag = https ? " Secure;" : "";
    c.header(
      "Set-Cookie",
      `${cookieName}=${encodeURIComponent(txCookieVal)}; Path=/; HttpOnly;${secureFlag} SameSite=Lax; Max-Age=600`,
    );

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", deps.env.GOOGLE_CLIENT_ID);
    authUrl.searchParams.set("redirect_uri", `${origin}/api/v1/auth/google/callback`);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("nonce", nonce);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("prompt", "select_account");

    return c.redirect(authUrl.toString(), 302);
  });

  app.get("/api/v1/auth/google/callback", async (c) => {
    const deps = getDeps(c);
    if (!deps.env.GOOGLE_CLIENT_ID || !deps.env.GOOGLE_CLIENT_SECRET) {
      return c.redirect("/?auth_error=oauth_unconfigured", 302);
    }

    const code = c.req.query("code");
    const state = c.req.query("state");
    const https = isHttpsRequest(c);
    const txCookieName = https ? OAUTH_COOKIE_HTTPS : OAUTH_COOKIE_HTTP;
    const cookies = parseCookies(c.req.header("cookie"));
    const rawTx = cookies[txCookieName];

    // Always expire temp OAuth transaction cookie immediately
    const clearTxCookie = `${txCookieName}=; Path=/; HttpOnly;${https ? " Secure;" : ""} SameSite=Lax; Max-Age=0`;

    if (!code || !state || !rawTx) {
      c.header("Set-Cookie", clearTxCookie);
      return c.redirect("/?auth_error=invalid_state", 302);
    }

    const tx = await verifyHmacPayload<OAuthStatePayload>(rawTx, deps.env.OAUTH_STATE_SECRET);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!tx || tx.state !== state || tx.exp <= nowSec) {
      c.header("Set-Cookie", clearTxCookie);
      return c.redirect("/?auth_error=expired_state", 302);
    }

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: deps.env.GOOGLE_CLIENT_ID,
        client_secret: deps.env.GOOGLE_CLIENT_SECRET,
        code,
        code_verifier: tx.codeVerifier,
        grant_type: "authorization_code",
        redirect_uri: `${tx.redirectOrigin}/api/v1/auth/google/callback`,
      }),
    });

    if (!tokenRes.ok) {
      c.header("Set-Cookie", clearTxCookie);
      return c.redirect("/?auth_error=token_exchange_failed", 302);
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string; id_token?: string };
    if (!tokenJson.access_token) {
      c.header("Set-Cookie", clearTxCookie);
      return c.redirect("/?auth_error=missing_access_token", 302);
    }

    const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!userRes.ok) {
      c.header("Set-Cookie", clearTxCookie);
      return c.redirect("/?auth_error=userinfo_failed", 302);
    }

    const profile = (await userRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.sub || !profile.email || profile.email_verified !== true) {
      c.header("Set-Cookie", clearTxCookie);
      return c.redirect("/?auth_error=email_unverified", 302);
    }

    const user = await deps.authRepo.upsertGoogleUser({
      googleSub: profile.sub,
      email: profile.email,
      emailVerified: true,
      displayName: profile.name || profile.email.split("@")[0] || "Pianist",
      avatarUrl: profile.picture ?? null,
      nowSec,
    });

    if (user.bannedAt !== null) {
      c.header("Set-Cookie", clearTxCookie);
      return c.redirect("/?auth_error=account_banned", 302);
    }

    const rawRefresh = randomTokenBase64Url(32);
    const tokenHash = await sha256Hex(rawRefresh);
    await deps.authRepo.createSessionFamily({
      sessionId: crypto.randomUUID(),
      familyId: crypto.randomUUID(),
      userId: user.id,
      tokenHash,
      expiresAt: nowSec + REFRESH_TTL_SEC,
      nowSec,
    });

    metrics.authLoginsTotal++;
    c.header("Set-Cookie", clearTxCookie);
    c.header("Set-Cookie", buildRefreshCookie(c, rawRefresh, REFRESH_TTL_SEC), { append: true });
    c.header("Set-Cookie", buildSessionHintCookie(c, true, REFRESH_TTL_SEC), { append: true });
    return c.redirect("/?auth=ok", 302);
  });

  // ── Session Refresh (Rotating + Grace Window) & Logout ─────────────────────
  app.post("/api/v1/auth/refresh", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);

    // Check refresh cookie BEFORE burning AUTH_LIMITER quota; anonymous visits return 200 cleanly
    const rawRefresh = readRefreshCookie(c);
    if (!rawRefresh) {
      return c.json({ authenticated: false, accessToken: null, expiresInSec: 0, user: null }, 200);
    }

    if (deps.authLimiter) {
      const rl = await deps.authLimiter.limit({ key: `refresh:${getClientIp(c)}` });
      if (!rl.success) return c.json({ error: "rate_limited" }, 429);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const presentedHash = await sha256Hex(rawRefresh);
    const nextRaw = randomTokenBase64Url(32);
    const nextHash = await sha256Hex(nextRaw);

    const rot = await deps.authRepo.rotateRefreshToken({
      presentedHash,
      newHash: nextHash,
      newExpiresAt: nowSec + REFRESH_TTL_SEC,
      graceWindowSec: GRACE_WINDOW_SEC,
      nowSec,
    });

    if (rot.status === "invalid" || rot.status === "reuse_detected" || !rot.user) {
      c.header("Set-Cookie", buildRefreshCookie(c, "", 0));
      c.header("Set-Cookie", buildSessionHintCookie(c, false, 0), { append: true });
      return c.json({ error: rot.status === "reuse_detected" ? "session_revoked" : "unauthorized" }, 401);
    }

    if (rot.status === "rotated") {
      c.header("Set-Cookie", buildRefreshCookie(c, nextRaw, REFRESH_TTL_SEC));
      c.header("Set-Cookie", buildSessionHintCookie(c, true, REFRESH_TTL_SEC), { append: true });
    }

    const accessToken = await signEd25519Token(
      {
        sub: rot.user.id,
        name: rot.user.displayName,
        email: rot.user.email,
        iat: nowSec,
        exp: nowSec + ACCESS_TTL_SEC,
      } satisfies AccessJwtPayload,
      deps.env.JWT_ED25519_PRIVATE_KEY,
    );

    return c.json({
      accessToken,
      expiresInSec: ACCESS_TTL_SEC,
      user: {
        id: rot.user.id,
        displayName: rot.user.displayName,
        avatarUrl: rot.user.avatarUrl,
      },
    });
  });

  app.post("/api/v1/auth/logout", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);
    const rawRefresh = readRefreshCookie(c);
    if (rawRefresh) {
      const nowSec = Math.floor(Date.now() / 1000);
      await deps.authRepo.revokeByTokenHash(await sha256Hex(rawRefresh), nowSec);
    }
    c.header("Set-Cookie", buildRefreshCookie(c, "", 0));
    c.header("Set-Cookie", buildSessionHintCookie(c, false, 0), { append: true });
    return c.json({ ok: true });
  });

  app.get("/api/v1/auth/me", async (c) => {
    const deps = getDeps(c);
    const user = await requireAccessUser(c, deps);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    return c.json({
      user: { id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl },
    });
  });

  // ── WebAuthn Passkeys (ES256 -7, attestation: none, UV required) ───────────
  app.post("/api/v1/auth/passkey/register/options", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);
    const user = await requireAccessUser(c, deps);
    if (!user) return c.json({ error: "unauthorized" }, 401);

    const challenge = randomTokenBase64Url(32);
    const nowSec = Math.floor(Date.now() / 1000);
    await deps.authRepo.saveWebAuthnChallenge({
      challenge,
      userId: user.id,
      kind: "register",
      expiresAt: nowSec + 180,
    });

    const rpId = deps.env.PASSKEY_RP_ID ?? new URL(getRequestOrigin(c)).hostname;
    return c.json({
      challenge,
      rp: { name: "Openthesia Web", id: rpId },
      user: { id: user.id, name: user.email, displayName: user.displayName },
      pubKeyCredParams: [{ alg: -7, type: "public-key" }],
      attestation: "none",
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "required",
      },
      timeout: 120_000,
    });
  });

  app.post("/api/v1/auth/passkey/register/verify", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);
    const user = await requireAccessUser(c, deps);
    if (!user) return c.json({ error: "unauthorized" }, 401);

    const body = (await c.req.json()) as {
      credentialId?: string;
      publicKeyJwk?: JsonWebKey;
      clientDataJSON?: string;
      transports?: string[];
    };
    if (!body.credentialId || !body.publicKeyJwk || !body.clientDataJSON) {
      return c.json({ error: "invalid_webauthn_payload" }, 400);
    }

    const clientData = JSON.parse(new TextDecoder().decode(fromBase64Url(body.clientDataJSON))) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      clientData.type !== "webauthn.create" ||
      clientData.origin !== getRequestOrigin(c) ||
      !clientData.challenge
    ) {
      return c.json({ error: "invalid_client_data" }, 400);
    }

    const consumed = await deps.authRepo.consumeWebAuthnChallenge(clientData.challenge, "register", nowSec);
    if (!consumed || consumed.userId !== user.id) {
      return c.json({ error: "challenge_invalid_or_expired" }, 403);
    }

    if (body.publicKeyJwk.kty !== "EC" || body.publicKeyJwk.crv !== "P-256") {
      return c.json({ error: "only_es256_p256_supported" }, 400);
    }

    await deps.authRepo.savePasskeyCredential({
      credentialId: body.credentialId,
      userId: user.id,
      publicKeyJwk: JSON.stringify(body.publicKeyJwk),
      signCount: 0,
      transportsJson: body.transports ? JSON.stringify(body.transports) : null,
      createdAt: nowSec,
    });

    return c.json({ ok: true });
  });

  app.post("/api/v1/auth/passkey/login/options", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);
    const challenge = randomTokenBase64Url(32);
    const nowSec = Math.floor(Date.now() / 1000);
    await deps.authRepo.saveWebAuthnChallenge({
      challenge,
      userId: null,
      kind: "login",
      expiresAt: nowSec + 180,
    });
    const rpId = deps.env.PASSKEY_RP_ID ?? new URL(getRequestOrigin(c)).hostname;
    return c.json({
      challenge,
      rpId,
      userVerification: "required",
      timeout: 120_000,
    });
  });

  app.post("/api/v1/auth/passkey/login/verify", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);
    const body = (await c.req.json()) as {
      credentialId?: string;
      authenticatorData?: string;
      clientDataJSON?: string;
      signature?: string;
    };
    if (!body.credentialId || !body.authenticatorData || !body.clientDataJSON || !body.signature) {
      return c.json({ error: "invalid_assertion" }, 400);
    }

    const clientDataBytes = fromBase64Url(body.clientDataJSON);
    const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes)) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      clientData.type !== "webauthn.get" ||
      clientData.origin !== getRequestOrigin(c) ||
      !clientData.challenge
    ) {
      return c.json({ error: "invalid_client_data" }, 400);
    }

    const consumed = await deps.authRepo.consumeWebAuthnChallenge(clientData.challenge, "login", nowSec);
    if (!consumed) return c.json({ error: "challenge_invalid" }, 403);

    const cred = await deps.authRepo.getPasskeyById(body.credentialId);
    if (!cred) return c.json({ error: "unknown_credential" }, 401);

    const authData = fromBase64Url(body.authenticatorData);
    const rpId = deps.env.PASSKEY_RP_ID ?? new URL(getRequestOrigin(c)).hostname;
    const expectedRpHash = await sha256Hex(rpId);
    const actualRpHash = Array.from(authData.slice(0, 32))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    if (actualRpHash !== expectedRpHash || authData.length < 37) {
      return c.json({ error: "rpid_mismatch" }, 403);
    }

    const flags = authData[32]!;
    const up = (flags & 0x01) !== 0;
    const uv = (flags & 0x04) !== 0;
    if (!up || !uv) return c.json({ error: "user_verification_required" }, 403);

    const dv = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
    const newCount = dv.getUint32(33, false);
    if (cred.signCount > 0 && newCount <= cred.signCount) {
      return c.json({ error: "sign_count_rollback_detected" }, 403);
    }

    const validSig = await verifyEs256Signature(
      cred.publicKeyJwk,
      authData,
      clientDataBytes,
      fromBase64Url(body.signature),
    );
    if (!validSig) return c.json({ error: "invalid_passkey_signature" }, 401);

    const user = await deps.authRepo.getUserById(cred.userId);
    if (!user || user.bannedAt !== null) return c.json({ error: "unauthorized" }, 401);

    if (newCount > cred.signCount) {
      await deps.authRepo.updatePasskeySignCount(cred.credentialId, newCount);
    }

    const rawRefresh = randomTokenBase64Url(32);
    await deps.authRepo.createSessionFamily({
      sessionId: crypto.randomUUID(),
      familyId: crypto.randomUUID(),
      userId: user.id,
      tokenHash: await sha256Hex(rawRefresh),
      expiresAt: nowSec + REFRESH_TTL_SEC,
      nowSec,
    });

    const accessToken = await signEd25519Token(
      {
        sub: user.id,
        name: user.displayName,
        email: user.email,
        iat: nowSec,
        exp: nowSec + ACCESS_TTL_SEC,
      } satisfies AccessJwtPayload,
      deps.env.JWT_ED25519_PRIVATE_KEY,
    );

    metrics.authLoginsTotal++;
    c.header("Set-Cookie", buildRefreshCookie(c, rawRefresh, REFRESH_TTL_SEC));
    return c.json({
      accessToken,
      expiresInSec: ACCESS_TTL_SEC,
      user: { id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl },
    });
  });

  // ── Ranked Mode: Ticket & Server-Authoritative Binary Replay Submit ────────
  app.post("/api/v1/ranked/ticket", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);
    if (deps.rankedLimiter) {
      const rl = await deps.rankedLimiter.limit({ key: `ticket:${getClientIp(c)}` });
      if (!rl.success) return c.json({ error: "rate_limited" }, 429);
    }

    const user = await requireAccessUser(c, deps);
    if (!user) return c.json({ error: "unauthorized" }, 401);

    const body = await readJsonBody<{ lessonNumber?: number; mode?: number }>(c);
    if (!body) return c.json({ error: "invalid_json" }, 400);
    const lessonNumber = Number(body.lessonNumber);
    const mode = Number(body.mode ?? 1);
    if (mode !== 0 && mode !== 1) return c.json({ error: "invalid_mode" }, 400);
    const chart = OFFICIAL_CHARTS[lessonNumber];
    if (!chart) return c.json({ error: "official_chart_not_found" }, 404);

    const nowSec = Math.floor(Date.now() / 1000);
    const issuedAtMs = Date.now();
    const maxRunSec = Math.ceil((chart.durationMs * 3) / 1000) + 120;
    const expiresAt = nowSec + maxRunSec;
    const nonce = randomTokenBase64Url(20);

    await deps.rankedRepo.issueTicket({
      nonce,
      userId: user.id,
      lessonNumber,
      chartSha256: chart.chartSha256,
      issuedAt: nowSec,
      expiresAt,
    });

    const ticket = await signEd25519Token(
      {
        nonce,
        sub: user.id,
        lesson: lessonNumber,
        chartSha256: chart.chartSha256,
        mode: Number(body.mode ?? 1),
        issuedAtMs,
        exp: expiresAt,
      } satisfies RunTicketPayload,
      deps.env.JWT_ED25519_PRIVATE_KEY,
    );

    return c.json({ ticket, chartSha256: chart.chartSha256, expiresAt });
  });

  app.post("/api/v1/ranked/submit", async (c) => {
    if (!validateCsrfPost(c)) return c.json({ error: "csrf_rejected" }, 403);
    const deps = getDeps(c);
    if (deps.rankedLimiter) {
      const rl = await deps.rankedLimiter.limit({ key: `submit:${getClientIp(c)}` });
      if (!rl.success) return c.json({ error: "rate_limited" }, 429);
    }

    const user = await requireAccessUser(c, deps);
    if (!user) return c.json({ error: "unauthorized" }, 401);

    const ticketHeader = c.req.header("x-run-ticket");
    if (!ticketHeader) return c.json({ error: "missing_run_ticket" }, 400);

    const nowSec = Math.floor(Date.now() / 1000);
    const ticket = await verifyEd25519Token<RunTicketPayload>(
      ticketHeader,
      deps.env.JWT_ED25519_PUBLIC_KEY,
      nowSec,
    );
    if (!ticket || ticket.sub !== user.id) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: "invalid_run_ticket" }, 403);
    }

    const turnstileOk = await verifyTurnstileIfConfigured(
      c,
      c.req.header("x-turnstile-token"),
      "ranked_submit",
      deps.env.TURNSTILE_SECRET_KEY,
    );
    if (!turnstileOk) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: "turnstile_failed" }, 403);
    }

    // Stream-cap request body <= 80 KiB (81,920 bytes) BEFORE buffering into RAM
    const replayBytes = await readStreamWithHardCap(c.req.raw, MAX_REPLAY_BYTES);
    if (!replayBytes) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: "payload_too_large" }, 413);
    }

    const chart = OFFICIAL_CHARTS[ticket.lesson];
    if (!chart || chart.chartSha256 !== ticket.chartSha256) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: "chart_mismatch" }, 400);
    }

    // Wall-clock lower & upper check against real elapsed time (anti speed-hack / pre-recorded replay)
    const elapsedMs = Date.now() - ticket.issuedAtMs;
    const minWallMs = Math.max(1500, Math.floor(chart.durationMs * 0.72));
    const maxWallMs = Math.ceil(chart.durationMs * 3.5) + 120_000;
    if (elapsedMs < minWallMs || elapsedMs > maxWallMs) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: "wall_clock_out_of_bounds", elapsedMs, minWallMs }, 403);
    }

    const result = verifyAndScoreReplay(replayBytes, ticket.lesson, chart);
    if (!result.ok) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: result.reason ?? "invalid_replay" }, 400);
    }
    if (result.header.mode !== ticket.mode) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: "mode_mismatch" }, 400);
    }

    const saved = await deps.rankedRepo.consumeTicketAndSaveScore({
      nonce: ticket.nonce,
      userId: user.id,
      lessonNumber: ticket.lesson,
      score: result.score,
      accuracyBp: result.accuracyBp,
      maxCombo: result.maxCombo,
      suspiciousFlags: result.suspiciousFlags,
      nowSec,
    });

    if (!saved.accepted) {
      metrics.rankedRejectedTotal++;
      return c.json({ error: saved.reason ?? "ticket_reused" }, 409);
    }

    if (saved.personalBest && deps.kv) {
      try {
        const freshLesson = await deps.leaderboardRepo.getTopScores(ticket.lesson, 50);
        const snapStr = await deps.kv.get("leaderboard:snapshot:v1");
        const snap = snapStr ? (JSON.parse(snapStr) as Record<string, unknown[]>) : {};
        snap[String(ticket.lesson)] = freshLesson;
        await deps.kv.put("leaderboard:snapshot:v1", JSON.stringify(snap), { expirationTtl: 600 });
      } catch {
        // Non-fatal KV refresh
      }
    }

    metrics.rankedSubmitsTotal++;
    return c.json({
      ok: true,
      personalBest: saved.personalBest,
      score: result.score,
      accuracyBp: result.accuracyBp,
      maxCombo: result.maxCombo,
      perfectCount: result.perfectCount,
      greatCount: result.greatCount,
      goodCount: result.goodCount,
      missCount: result.missCount,
      suspiciousFlags: result.suspiciousFlags,
    });
  });

  // ── Leaderboard Read (Strict query params + KV snapshot + Edge Cache) ─────
  app.get("/api/v1/leaderboard", async (c) => {
    const queryKeys = Object.keys(c.req.query());
    for (const k of queryKeys) {
      if (k !== "lesson") {
        return c.json({ error: "unexpected_query_param" }, 400);
      }
    }

    const lessonRaw = c.req.query("lesson") ?? "1";
    const lesson = Number.parseInt(lessonRaw, 10);
    if (!Number.isFinite(lesson) || !OFFICIAL_CHARTS[lesson]) {
      return c.json({ error: "invalid_lesson" }, 400);
    }

    const deps = getDeps(c);
    const cacheKey = `leaderboard:snapshot:v1`;
    const sanitize = (rows: Array<{ displayName: string; score: number; accuracyBp: number; maxCombo: number; updatedAt?: number }>) =>
      rows.map((r) => ({
        displayName: r.displayName,
        score: r.score,
        accuracyBp: r.accuracyBp,
        maxCombo: r.maxCombo,
        updatedAt: r.updatedAt ?? 0,
      }));

    if (deps.kv) {
      const snapStr = await deps.kv.get(cacheKey);
      if (snapStr) {
        try {
          const snap = JSON.parse(snapStr) as Record<string, Array<{ displayName: string; score: number; accuracyBp: number; maxCombo: number; updatedAt?: number }>>;
          c.header("Cache-Control", "public, s-maxage=30, max-age=15");
          return c.json({ lessonNumber: lesson, entries: sanitize(snap[String(lesson)] ?? []) });
        } catch {
          // Fall through to DB
        }
      }
    }

    const entries = await deps.leaderboardRepo.getTopScores(lesson, 50);
    c.header("Cache-Control", "public, s-maxage=30, max-age=15");
    return c.json({ lessonNumber: lesson, entries: sanitize(entries) });
  });

  return app;
}

async function requireAccessUser(c: Context, deps: ApiDeps) {
  const auth = c.req.header("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const jwt = auth.slice(7).trim();
  const payload = await verifyEd25519Token<AccessJwtPayload>(jwt, deps.env.JWT_ED25519_PUBLIC_KEY);
  if (!payload) return null;
  const user = await deps.authRepo.getUserById(payload.sub);
  if (!user || user.bannedAt !== null) return null;
  return user;
}
