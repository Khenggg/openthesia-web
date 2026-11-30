import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  AuthRepo,
  LeaderboardRepo,
  PasskeyCredentialRecord,
  RankedRepo,
  RankedScoreEntry,
  SessionRotationResult,
  UserRecord,
} from "./repo.js";
import {
  oauthIdentitiesSqlite,
  rankedScoresSqlite,
  runTicketsSqlite,
  sessionsSqlite,
  usersSqlite,
  webauthnChallengesSqlite,
  webauthnCredentialsSqlite,
} from "./schema.sqlite.js";

export interface D1DatabaseLike {
  prepare(query: string): unknown;
  batch<T = unknown>(statements: unknown[]): Promise<T[]>;
  exec(query: string): Promise<unknown>;
}

export class D1RepositoryBundle implements AuthRepo, RankedRepo, LeaderboardRepo {
  private readonly db;

  constructor(d1: D1DatabaseLike) {
    this.db = drizzle(d1 as Parameters<typeof drizzle>[0]);
  }

  async upsertGoogleUser(params: {
    googleSub: string;
    email: string;
    emailVerified: boolean;
    displayName: string;
    avatarUrl: string | null;
    nowSec: number;
  }): Promise<UserRecord> {
    if (!params.emailVerified) {
      throw new Error("OAuth email is not verified");
    }

    const existingIdentity = await this.db
      .select()
      .from(oauthIdentitiesSqlite)
      .where(
        and(
          eq(oauthIdentitiesSqlite.provider, "google"),
          eq(oauthIdentitiesSqlite.providerUserId, params.googleSub),
        ),
      )
      .limit(1);

    if (existingIdentity[0]) {
      const uid = existingIdentity[0].userId;
      await this.db
        .update(usersSqlite)
        .set({
          displayName: params.displayName,
          avatarUrl: params.avatarUrl,
          updatedAt: params.nowSec,
        })
        .where(eq(usersSqlite.id, uid));
      const user = await this.getUserById(uid);
      if (user) return user;
    }

    // Only auto-link by email when email_verified is true (verified above)
    const byEmail = await this.db
      .select()
      .from(usersSqlite)
      .where(eq(usersSqlite.email, params.email))
      .limit(1);

    if (byEmail[0]) {
      const uid = byEmail[0].id;
      await this.db.batch([
        this.db
          .insert(oauthIdentitiesSqlite)
          .values({
            provider: "google",
            providerUserId: params.googleSub,
            userId: uid,
            emailVerified: 1,
            createdAt: params.nowSec,
          })
          .onConflictDoNothing(),
        this.db
          .update(usersSqlite)
          .set({
            displayName: params.displayName,
            avatarUrl: params.avatarUrl,
            updatedAt: params.nowSec,
          })
          .where(eq(usersSqlite.id, uid)),
      ]);
      return (await this.getUserById(uid))!;
    }

    const newId = crypto.randomUUID();
    // D1 has no db.transaction(); use atomic db.batch()
    await this.db.batch([
      this.db.insert(usersSqlite).values({
        id: newId,
        email: params.email,
        displayName: params.displayName,
        avatarUrl: params.avatarUrl,
        bannedAt: null,
        createdAt: params.nowSec,
        updatedAt: params.nowSec,
      }),
      this.db.insert(oauthIdentitiesSqlite).values({
        provider: "google",
        providerUserId: params.googleSub,
        userId: newId,
        emailVerified: 1,
        createdAt: params.nowSec,
      }),
    ]);

    return {
      id: newId,
      email: params.email,
      displayName: params.displayName,
      avatarUrl: params.avatarUrl,
      bannedAt: null,
      createdAt: params.nowSec,
    };
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const rows = await this.db
      .select()
      .from(usersSqlite)
      .where(eq(usersSqlite.id, userId))
      .limit(1);
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      displayName: r.displayName,
      avatarUrl: r.avatarUrl,
      bannedAt: r.bannedAt,
      createdAt: r.createdAt,
    };
  }

  async createSessionFamily(params: {
    sessionId: string;
    familyId: string;
    userId: string;
    tokenHash: string;
    expiresAt: number;
    nowSec: number;
  }): Promise<void> {
    await this.db.insert(sessionsSqlite).values({
      id: params.sessionId,
      familyId: params.familyId,
      userId: params.userId,
      tokenHash: params.tokenHash,
      prevTokenHash: null,
      rotatedAt: params.nowSec,
      expiresAt: params.expiresAt,
      revokedAt: null,
    });
  }

  async rotateRefreshToken(params: {
    presentedHash: string;
    newHash: string;
    newExpiresAt: number;
    graceWindowSec: number;
    nowSec: number;
  }): Promise<SessionRotationResult> {
    // 1) Try atomic CAS on active token_hash
    const updated = await this.db
      .update(sessionsSqlite)
      .set({
        prevTokenHash: params.presentedHash,
        tokenHash: params.newHash,
        rotatedAt: params.nowSec,
        expiresAt: params.newExpiresAt,
      })
      .where(
        and(
          eq(sessionsSqlite.tokenHash, params.presentedHash),
          isNull(sessionsSqlite.revokedAt),
          gt(sessionsSqlite.expiresAt, params.nowSec),
        ),
      )
      .returning();

    if (updated[0]) {
      const user = await this.getUserById(updated[0].userId);
      if (!user || user.bannedAt !== null) {
        await this.revokeSessionFamily(updated[0].familyId, params.nowSec);
        return { status: "invalid" };
      }
      return {
        status: "rotated",
        user,
        sessionId: updated[0].id,
        familyId: updated[0].familyId,
        newRefreshTokenHash: params.newHash,
      };
    }

    // 2) Check prev_token_hash (grace window vs token reuse attack)
    const prevRows = await this.db
      .select()
      .from(sessionsSqlite)
      .where(eq(sessionsSqlite.prevTokenHash, params.presentedHash))
      .limit(1);
    const prev = prevRows[0];
    if (!prev) return { status: "invalid" };

    if (prev.revokedAt !== null || prev.expiresAt <= params.nowSec) {
      return { status: "invalid" };
    }

    if (params.nowSec - prev.rotatedAt <= params.graceWindowSec) {
      const user = await this.getUserById(prev.userId);
      if (!user || user.bannedAt !== null) {
        await this.revokeSessionFamily(prev.familyId, params.nowSec);
        return { status: "invalid" };
      }
      // Grace window: re-issue Access Token ONLY, never fork a new refresh branch, clear prevTokenHash
      await this.db
        .update(sessionsSqlite)
        .set({ prevTokenHash: null })
        .where(eq(sessionsSqlite.id, prev.id));
      return {
        status: "grace_ok",
        user,
        sessionId: prev.id,
        familyId: prev.familyId,
      };
    }

    // Outside grace window -> reuse detected! Revoke whole family
    await this.revokeSessionFamily(prev.familyId, params.nowSec);
    return { status: "reuse_detected", familyId: prev.familyId };
  }

  async revokeSessionFamily(familyId: string, nowSec: number): Promise<void> {
    await this.db
      .update(sessionsSqlite)
      .set({ revokedAt: nowSec })
      .where(and(eq(sessionsSqlite.familyId, familyId), isNull(sessionsSqlite.revokedAt)));
  }

  async revokeByTokenHash(tokenHash: string, nowSec: number): Promise<void> {
    const rows = await this.db
      .select({ familyId: sessionsSqlite.familyId })
      .from(sessionsSqlite)
      .where(eq(sessionsSqlite.tokenHash, tokenHash))
      .limit(1);
    if (rows[0]) {
      await this.revokeSessionFamily(rows[0].familyId, nowSec);
    }
  }

  async saveWebAuthnChallenge(params: {
    challenge: string;
    userId: string | null;
    kind: "register" | "login";
    expiresAt: number;
  }): Promise<void> {
    await this.db.insert(webauthnChallengesSqlite).values({
      challenge: params.challenge,
      userId: params.userId,
      kind: params.kind,
      expiresAt: params.expiresAt,
    });
  }

  async consumeWebAuthnChallenge(
    challenge: string,
    kind: "register" | "login",
    nowSec: number,
  ): Promise<{ userId: string | null } | null> {
    const deleted = await this.db
      .delete(webauthnChallengesSqlite)
      .where(
        and(
          eq(webauthnChallengesSqlite.challenge, challenge),
          eq(webauthnChallengesSqlite.kind, kind),
          gt(webauthnChallengesSqlite.expiresAt, nowSec),
        ),
      )
      .returning();
    if (!deleted[0]) return null;
    return { userId: deleted[0].userId };
  }

  async savePasskeyCredential(cred: PasskeyCredentialRecord): Promise<void> {
    await this.db.insert(webauthnCredentialsSqlite).values({
      credentialId: cred.credentialId,
      userId: cred.userId,
      publicKeyJwk: cred.publicKeyJwk,
      signCount: cred.signCount,
      transportsJson: cred.transportsJson,
      createdAt: cred.createdAt,
    });
  }

  async getPasskeyById(credentialId: string): Promise<PasskeyCredentialRecord | null> {
    const rows = await this.db
      .select()
      .from(webauthnCredentialsSqlite)
      .where(eq(webauthnCredentialsSqlite.credentialId, credentialId))
      .limit(1);
    return rows[0] ?? null;
  }

  async updatePasskeySignCount(credentialId: string, newCount: number): Promise<void> {
    await this.db
      .update(webauthnCredentialsSqlite)
      .set({ signCount: newCount })
      .where(eq(webauthnCredentialsSqlite.credentialId, credentialId));
  }

  async issueTicket(params: {
    nonce: string;
    userId: string;
    lessonNumber: number;
    chartSha256: string;
    issuedAt: number;
    expiresAt: number;
  }): Promise<void> {
    await this.db.insert(runTicketsSqlite).values({
      nonce: params.nonce,
      userId: params.userId,
      lessonNumber: params.lessonNumber,
      chartSha256: params.chartSha256,
      issuedAt: params.issuedAt,
      expiresAt: params.expiresAt,
      consumedAt: null,
    });
  }

  async consumeTicketAndSaveScore(params: {
    nonce: string;
    userId: string;
    lessonNumber: number;
    score: number;
    accuracyBp: number;
    maxCombo: number;
    suspiciousFlags: number;
    nowSec: number;
  }): Promise<{ accepted: boolean; reason?: string; personalBest: boolean }> {
    const consumed = await this.db
      .update(runTicketsSqlite)
      .set({ consumedAt: params.nowSec })
      .where(
        and(
          eq(runTicketsSqlite.nonce, params.nonce),
          eq(runTicketsSqlite.userId, params.userId),
          eq(runTicketsSqlite.lessonNumber, params.lessonNumber),
          isNull(runTicketsSqlite.consumedAt),
          gt(runTicketsSqlite.expiresAt, params.nowSec),
        ),
      )
      .returning();

    if (!consumed[0]) {
      return { accepted: false, reason: "ticket_invalid_or_reused", personalBest: false };
    }

    const existing = await this.db
      .select({ score: rankedScoresSqlite.score })
      .from(rankedScoresSqlite)
      .where(
        and(
          eq(rankedScoresSqlite.lessonNumber, params.lessonNumber),
          eq(rankedScoresSqlite.userId, params.userId),
        ),
      )
      .limit(1);

    const prevBest = existing[0]?.score ?? -1;
    if (params.score <= prevBest) {
      return { accepted: true, personalBest: false };
    }

    await this.db
      .insert(rankedScoresSqlite)
      .values({
        lessonNumber: params.lessonNumber,
        userId: params.userId,
        score: params.score,
        accuracyBp: params.accuracyBp,
        maxCombo: params.maxCombo,
        suspiciousFlags: params.suspiciousFlags,
        updatedAt: params.nowSec,
      })
      .onConflictDoUpdate({
        target: [rankedScoresSqlite.lessonNumber, rankedScoresSqlite.userId],
        set: {
          score: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.score ELSE ranked_scores.score END`,
          accuracyBp: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.accuracy_bp ELSE ranked_scores.accuracy_bp END`,
          maxCombo: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.max_combo ELSE ranked_scores.max_combo END`,
          suspiciousFlags: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.suspicious_flags ELSE ranked_scores.suspicious_flags END`,
          updatedAt: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.updated_at ELSE ranked_scores.updated_at END`,
        },
      });

    return { accepted: true, personalBest: true };
  }

  async getTopScores(lessonNumber: number, limit: number): Promise<RankedScoreEntry[]> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = await this.db
      .select({
        lessonNumber: rankedScoresSqlite.lessonNumber,
        userId: rankedScoresSqlite.userId,
        displayName: usersSqlite.displayName,
        score: rankedScoresSqlite.score,
        accuracyBp: rankedScoresSqlite.accuracyBp,
        maxCombo: rankedScoresSqlite.maxCombo,
        suspiciousFlags: rankedScoresSqlite.suspiciousFlags,
        updatedAt: rankedScoresSqlite.updatedAt,
      })
      .from(rankedScoresSqlite)
      .innerJoin(usersSqlite, eq(rankedScoresSqlite.userId, usersSqlite.id))
      .where(and(eq(rankedScoresSqlite.lessonNumber, lessonNumber), isNull(usersSqlite.bannedAt)))
      .orderBy(desc(rankedScoresSqlite.score))
      .limit(safeLimit);

    return rows;
  }

  async getGlobalTopSnapshot(limitPerLesson: number): Promise<Record<number, RankedScoreEntry[]>> {
    const safePerLesson = Math.max(1, Math.min(50, limitPerLesson));
    const rows = await this.db.all<RankedScoreEntry>(sql`
      SELECT lessonNumber, userId, displayName, score, accuracyBp, maxCombo, suspiciousFlags, updatedAt
      FROM (
        SELECT
          rs.lesson_number AS lessonNumber,
          rs.user_id AS userId,
          u.display_name AS displayName,
          rs.score AS score,
          rs.accuracy_bp AS accuracyBp,
          rs.max_combo AS maxCombo,
          rs.suspicious_flags AS suspiciousFlags,
          rs.updated_at AS updatedAt,
          ROW_NUMBER() OVER (PARTITION BY rs.lesson_number ORDER BY rs.score DESC) AS rn
        FROM ranked_scores rs
        INNER JOIN users u ON rs.user_id = u.id
        WHERE u.banned_at IS NULL
      ) ranked
      WHERE rn <= ${safePerLesson}
    `);

    const out: Record<number, RankedScoreEntry[]> = {};
    for (const r of rows) {
      const list = (out[r.lessonNumber] ??= []);
      list.push(r);
    }
    return out;
  }
}
