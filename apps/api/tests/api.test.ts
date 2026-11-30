import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type AuthRepo,
  encodeReplayBinary,
  type LeaderboardRepo,
  MAX_REPLAY_BYTES,
  OFFICIAL_CHARTS,
  type PasskeyCredentialRecord,
  type RankedRepo,
  type RankedScoreEntry,
  type SessionRotationResult,
  type UserRecord,
} from "@openthesia/shared";
import { createApp } from "../src/app.js";

function createTestKeys() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  return {
    priv: Buffer.from(JSON.stringify(privateKey.export({ format: "jwk" }))).toString("base64url"),
    pub: Buffer.from(JSON.stringify(publicKey.export({ format: "jwk" }))).toString("base64url"),
  };
}

class InMemoryTestRepo implements AuthRepo, RankedRepo, LeaderboardRepo {
  users = new Map<string, UserRecord>();
  sessions = new Map<
    string,
    { id: string; familyId: string; userId: string; tokenHash: string; prevTokenHash: string | null; rotatedAt: number; expiresAt: number; revokedAt: number | null }
  >();
  tickets = new Map<string, { nonce: string; userId: string; lessonNumber: number; issuedAt: number; expiresAt: number; consumedAt: number | null }>();
  scores: RankedScoreEntry[] = [];
  challenges = new Map<string, { userId: string | null; kind: "register" | "login"; expiresAt: number }>();
  creds = new Map<string, PasskeyCredentialRecord>();

  async upsertGoogleUser(): Promise<UserRecord> {
    throw new Error("unused");
  }
  async getUserById(userId: string) {
    return this.users.get(userId) ?? null;
  }
  async createSessionFamily(p: { sessionId: string; familyId: string; userId: string; tokenHash: string; expiresAt: number; nowSec: number }) {
    this.sessions.set(p.sessionId, { id: p.sessionId, familyId: p.familyId, userId: p.userId, tokenHash: p.tokenHash, prevTokenHash: null, rotatedAt: p.nowSec, expiresAt: p.expiresAt, revokedAt: null });
  }
  async rotateRefreshToken(p: { presentedHash: string; newHash: string; newExpiresAt: number; graceWindowSec: number; nowSec: number }): Promise<SessionRotationResult> {
    for (const s of this.sessions.values()) {
      if (s.tokenHash === p.presentedHash && !s.revokedAt && s.expiresAt > p.nowSec) {
        s.prevTokenHash = p.presentedHash;
        s.tokenHash = p.newHash;
        s.rotatedAt = p.nowSec;
        s.expiresAt = p.newExpiresAt;
        return { status: "rotated", user: this.users.get(s.userId)!, sessionId: s.id, familyId: s.familyId, newRefreshTokenHash: p.newHash };
      }
    }
    for (const s of this.sessions.values()) {
      if (s.prevTokenHash === p.presentedHash && !s.revokedAt && s.expiresAt > p.nowSec) {
        if (p.nowSec - s.rotatedAt <= p.graceWindowSec) {
          s.prevTokenHash = null;
          return { status: "grace_ok", user: this.users.get(s.userId)!, sessionId: s.id, familyId: s.familyId };
        }
        await this.revokeSessionFamily(s.familyId, p.nowSec);
        return { status: "reuse_detected", familyId: s.familyId };
      }
    }
    return { status: "invalid" };
  }
  async revokeSessionFamily(familyId: string, nowSec: number) {
    for (const s of this.sessions.values()) if (s.familyId === familyId) s.revokedAt = nowSec;
  }
  async revokeByTokenHash(tokenHash: string, nowSec: number) {
    for (const s of this.sessions.values()) if (s.tokenHash === tokenHash) await this.revokeSessionFamily(s.familyId, nowSec);
  }
  async saveWebAuthnChallenge(p: { challenge: string; userId: string | null; kind: "register" | "login"; expiresAt: number }) {
    this.challenges.set(p.challenge, p);
  }
  async consumeWebAuthnChallenge(challenge: string, kind: "register" | "login", nowSec: number) {
    const c = this.challenges.get(challenge);
    if (!c || c.kind !== kind || c.expiresAt <= nowSec) return null;
    this.challenges.delete(challenge);
    return { userId: c.userId };
  }
  async savePasskeyCredential(cred: PasskeyCredentialRecord) {
    this.creds.set(cred.credentialId, cred);
  }
  async getPasskeyById(id: string) {
    return this.creds.get(id) ?? null;
  }
  async updatePasskeySignCount(id: string, cnt: number) {
    const c = this.creds.get(id);
    if (c) c.signCount = cnt;
  }
  async issueTicket(p: { nonce: string; userId: string; lessonNumber: number; chartSha256: string; issuedAt: number; expiresAt: number }) {
    this.tickets.set(p.nonce, { ...p, consumedAt: null });
  }
  async consumeTicketAndSaveScore(p: { nonce: string; userId: string; lessonNumber: number; score: number; accuracyBp: number; maxCombo: number; suspiciousFlags: number; nowSec: number }) {
    const t = this.tickets.get(p.nonce);
    if (!t || t.userId !== p.userId || t.lessonNumber !== p.lessonNumber || t.consumedAt !== null || t.expiresAt <= p.nowSec) {
      return { accepted: false, reason: "ticket_invalid_or_reused", personalBest: false };
    }
    t.consumedAt = p.nowSec;
    const u = this.users.get(p.userId)!;
    this.scores.push({ lessonNumber: p.lessonNumber, userId: p.userId, displayName: u.displayName, score: p.score, accuracyBp: p.accuracyBp, maxCombo: p.maxCombo, suspiciousFlags: p.suspiciousFlags, updatedAt: p.nowSec });
    return { accepted: true, personalBest: true };
  }
  async getTopScores(lessonNumber: number) {
    return this.scores.filter((s) => s.lessonNumber === lessonNumber);
  }
  async getGlobalTopSnapshot() {
    return {};
  }
}

describe("API Security, Auth, Anti-Cheat & Leaderboard Guards", () => {
  it("enforces health, CSRF, __Secure-rt cookie, grace-window rotation, replay body cap & strict query params", async () => {
    const keys = createTestKeys();
    const repo = new InMemoryTestRepo();
    const uid = "user-1";
    const nowSec = Math.floor(Date.now() / 1000);
    repo.users.set(uid, { id: uid, email: "p@example.com", displayName: "Sophia", avatarUrl: null, bannedAt: null, createdAt: nowSec });

    const rawRt = "refresh_secret_1";
    const hashRt = crypto.createHash("sha256").update(rawRt).digest("hex");
    await repo.createSessionFamily({ sessionId: "s1", familyId: "f1", userId: uid, tokenHash: hashRt, expiresAt: nowSec + 3600, nowSec });

    const app = createApp(() => ({
      authRepo: repo,
      rankedRepo: repo,
      leaderboardRepo: repo,
      env: {
        OAUTH_STATE_SECRET: "test-secret",
        JWT_ED25519_PRIVATE_KEY: keys.priv,
        JWT_ED25519_PUBLIC_KEY: keys.pub,
      },
    }));

    // Health
    const hz = await app.request("https://openthesia.app/healthz");
    expect(hz.status).toBe(200);
    expect(hz.headers.get("x-content-type-options")).toBe("nosniff");

    // CSRF rejection without same-origin + application/json
    const csrfFail = await app.request("https://openthesia.app/api/v1/auth/refresh", { method: "POST" });
    expect(csrfFail.status).toBe(403);

    // Valid refresh rotates __Secure-rt cookie with Path=/api/v1/auth; HttpOnly; Secure; SameSite=Lax
    const refOk = await app.request("https://openthesia.app/api/v1/auth/refresh", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Sec-Fetch-Site": "same-origin",
        Cookie: `__Secure-rt=${rawRt}`,
      },
    });
    expect(refOk.status).toBe(200);
    const setCookie = refOk.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("__Secure-rt=");
    expect(setCookie).toContain("Path=/api/v1/auth");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    const { accessToken } = (await refOk.json()) as { accessToken: string };
    expect(accessToken.split(".").length).toBe(3);

    // Grace-window re-use of rawRt returns Access Token WITHOUT setting a new Set-Cookie branch
    const graceRes = await app.request("https://openthesia.app/api/v1/auth/refresh", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "same-origin",
        Cookie: `__Secure-rt=${rawRt}`,
      },
    });
    expect(graceRes.status).toBe(200);
    expect(graceRes.headers.get("set-cookie")).toBeNull();

    // Leaderboard rejects arbitrary cache-busting query params
    const badQuery = await app.request("https://openthesia.app/api/v1/leaderboard?lesson=1&cb=123");
    expect(badQuery.status).toBe(400);

    // Ticket + Oversized body cap (> 80 KiB) -> 413
    const ticketRes = await app.request("https://openthesia.app/api/v1/ranked/ticket", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "same-origin",
      },
      body: JSON.stringify({ lessonNumber: 1, mode: 1 }),
    });
    expect(ticketRes.status).toBe(200);
    const { ticket } = (await ticketRes.json()) as { ticket: string };

    const tooBig = new Uint8Array(MAX_REPLAY_BYTES + 100);
    const bigRes = await app.request("https://openthesia.app/api/v1/ranked/submit", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/octet-stream",
        "Sec-Fetch-Site": "same-origin",
        "x-run-ticket": ticket,
      },
      body: tooBig.slice().buffer,
    });
    expect(bigRes.status).toBe(413);

    // Wall-clock lower bound check blocks instant replay submission
    const chart1 = OFFICIAL_CHARTS[1]!;
    const validReplay = encodeReplayBinary({
      lessonNumber: 1,
      mode: 1,
      flags: 0,
      durationMs: chart1.durationMs,
      chartSha256: chart1.chartSha256,
      events: chart1.notes.map(([t, p, v], i) => ({ timeMs: t + 10 + (i % 4) * 5, pitch: p, velocity: v, isNoteOn: true })),
    });
    const instantRes = await app.request("https://openthesia.app/api/v1/ranked/submit", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/octet-stream",
        "Sec-Fetch-Site": "same-origin",
        "x-run-ticket": ticket,
      },
      body: validReplay.slice().buffer,
    });
    expect(instantRes.status).toBe(403);
    expect(((await instantRes.json()) as { error: string }).error).toBe("wall_clock_out_of_bounds");
  });
});
