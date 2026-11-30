import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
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
  oauthIdentitiesPg,
  rankedScoresPg,
  runTicketsPg,
  sessionsPg,
  usersPg,
  webauthnChallengesPg,
  webauthnCredentialsPg,
} from "./schema.pg.js";

export function createPgClient(databaseUrl: string) {
  // prepare: false is mandatory for PgBouncer Transaction Mode compatibility (Phase 2/3)
  return postgres(databaseUrl, {
    prepare: false,
    max: 15,
    idle_timeout: 20,
    connect_timeout: 5,
  });
}

export class PgRepositoryBundle implements AuthRepo, RankedRepo, LeaderboardRepo {
  private readonly db;

  constructor(client: ReturnType<typeof createPgClient>) {
    this.db = drizzle(client);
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

    return await this.db.transaction(async (tx) => {
      const existingIdentity = await tx
        .select()
        .from(oauthIdentitiesPg)
        .where(
          and(
            eq(oauthIdentitiesPg.provider, "google"),
            eq(oauthIdentitiesPg.providerUserId, params.googleSub),
          ),
        )
        .limit(1);

      if (existingIdentity[0]) {
        const uid = existingIdentity[0].userId;
        const [u] = await tx
          .update(usersPg)
          .set({
            displayName: params.displayName,
            avatarUrl: params.avatarUrl,
            updatedAt: params.nowSec,
          })
          .where(eq(usersPg.id, uid))
          .returning();
        if (u) {
          return {
            id: u.id,
            email: u.email,
            displayName: u.displayName,
            avatarUrl: u.avatarUrl,
            bannedAt: u.bannedAt,
            createdAt: u.createdAt,
          };
        }
      }

      const byEmail = await tx
        .select()
        .from(usersPg)
        .where(eq(usersPg.email, params.email))
        .limit(1);

      if (byEmail[0]) {
        const uid = byEmail[0].id;
        await tx
          .insert(oauthIdentitiesPg)
          .values({
            provider: "google",
            providerUserId: params.googleSub,
            userId: uid,
            emailVerified: 1,
            createdAt: params.nowSec,
          })
          .onConflictDoNothing();
        const [u] = await tx
          .update(usersPg)
          .set({
            displayName: params.displayName,
            avatarUrl: params.avatarUrl,
            updatedAt: params.nowSec,
          })
          .where(eq(usersPg.id, uid))
          .returning();
        return {
          id: u!.id,
          email: u!.email,
          displayName: u!.displayName,
          avatarUrl: u!.avatarUrl,
          bannedAt: u!.bannedAt,
          createdAt: u!.createdAt,
        };
      }

      const newId = crypto.randomUUID();
      const [inserted] = await tx
        .insert(usersPg)
        .values({
          id: newId,
          email: params.email,
          displayName: params.displayName,
          avatarUrl: params.avatarUrl,
          bannedAt: null,
          createdAt: params.nowSec,
          updatedAt: params.nowSec,
        })
        .returning();

      await tx.insert(oauthIdentitiesPg).values({
        provider: "google",
        providerUserId: params.googleSub,
        userId: newId,
        emailVerified: 1,
        createdAt: params.nowSec,
      });

      return {
        id: inserted!.id,
        email: inserted!.email,
        displayName: inserted!.displayName,
        avatarUrl: inserted!.avatarUrl,
        bannedAt: inserted!.bannedAt,
        createdAt: inserted!.createdAt,
      };
    });
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const rows = await this.db.select().from(usersPg).where(eq(usersPg.id, userId)).limit(1);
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
    await this.db.insert(sessionsPg).values({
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
    return await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(sessionsPg)
        .set({
          prevTokenHash: params.presentedHash,
          tokenHash: params.newHash,
          rotatedAt: params.nowSec,
          expiresAt: params.newExpiresAt,
        })
        .where(
          and(
            eq(sessionsPg.tokenHash, params.presentedHash),
            isNull(sessionsPg.revokedAt),
            gt(sessionsPg.expiresAt, params.nowSec),
          ),
        )
        .returning();

      if (updated[0]) {
        const userRows = await tx
          .select()
          .from(usersPg)
          .where(eq(usersPg.id, updated[0].userId))
          .limit(1);
        const user = userRows[0];
        if (!user || user.bannedAt !== null) {
          await tx
            .update(sessionsPg)
            .set({ revokedAt: params.nowSec })
            .where(eq(sessionsPg.familyId, updated[0].familyId));
          return { status: "invalid" };
        }
        return {
          status: "rotated",
          user: {
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
            bannedAt: user.bannedAt,
            createdAt: user.createdAt,
          },
          sessionId: updated[0].id,
          familyId: updated[0].familyId,
          newRefreshTokenHash: params.newHash,
        };
      }

      const prevRows = await tx
        .select()
        .from(sessionsPg)
        .where(eq(sessionsPg.prevTokenHash, params.presentedHash))
        .limit(1);
      const prev = prevRows[0];
      if (!prev || prev.revokedAt !== null || prev.expiresAt <= params.nowSec) {
        return { status: "invalid" };
      }

      if (params.nowSec - prev.rotatedAt <= params.graceWindowSec) {
        const userRows = await tx
          .select()
          .from(usersPg)
          .where(eq(usersPg.id, prev.userId))
          .limit(1);
        const user = userRows[0];
        if (!user || user.bannedAt !== null) {
          await tx
            .update(sessionsPg)
            .set({ revokedAt: params.nowSec })
            .where(eq(sessionsPg.familyId, prev.familyId));
          return { status: "invalid" };
        }
        await tx
          .update(sessionsPg)
          .set({ prevTokenHash: null })
          .where(eq(sessionsPg.id, prev.id));
        return {
          status: "grace_ok",
          user: {
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
            bannedAt: user.bannedAt,
            createdAt: user.createdAt,
          },
          sessionId: prev.id,
          familyId: prev.familyId,
        };
      }

      await tx
        .update(sessionsPg)
        .set({ revokedAt: params.nowSec })
        .where(eq(sessionsPg.familyId, prev.familyId));
      return { status: "reuse_detected", familyId: prev.familyId };
    });
  }

  async revokeSessionFamily(familyId: string, nowSec: number): Promise<void> {
    await this.db
      .update(sessionsPg)
      .set({ revokedAt: nowSec })
      .where(and(eq(sessionsPg.familyId, familyId), isNull(sessionsPg.revokedAt)));
  }

  async revokeByTokenHash(tokenHash: string, nowSec: number): Promise<void> {
    const rows = await this.db
      .select({ familyId: sessionsPg.familyId })
      .from(sessionsPg)
      .where(eq(sessionsPg.tokenHash, tokenHash))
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
    await this.db.insert(webauthnChallengesPg).values(params);
  }

  async consumeWebAuthnChallenge(
    challenge: string,
    kind: "register" | "login",
    nowSec: number,
  ): Promise<{ userId: string | null } | null> {
    const deleted = await this.db
      .delete(webauthnChallengesPg)
      .where(
        and(
          eq(webauthnChallengesPg.challenge, challenge),
          eq(webauthnChallengesPg.kind, kind),
          gt(webauthnChallengesPg.expiresAt, nowSec),
        ),
      )
      .returning();
    if (!deleted[0]) return null;
    return { userId: deleted[0].userId };
  }

  async savePasskeyCredential(cred: PasskeyCredentialRecord): Promise<void> {
    await this.db.insert(webauthnCredentialsPg).values(cred);
  }

  async getPasskeyById(credentialId: string): Promise<PasskeyCredentialRecord | null> {
    const rows = await this.db
      .select()
      .from(webauthnCredentialsPg)
      .where(eq(webauthnCredentialsPg.credentialId, credentialId))
      .limit(1);
    return rows[0] ?? null;
  }

  async updatePasskeySignCount(credentialId: string, newCount: number): Promise<void> {
    await this.db
      .update(webauthnCredentialsPg)
      .set({ signCount: newCount })
      .where(eq(webauthnCredentialsPg.credentialId, credentialId));
  }

  async issueTicket(params: {
    nonce: string;
    userId: string;
    lessonNumber: number;
    chartSha256: string;
    issuedAt: number;
    expiresAt: number;
  }): Promise<void> {
    await this.db.insert(runTicketsPg).values({ ...params, consumedAt: null });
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
    return await this.db.transaction(async (tx) => {
      const consumed = await tx
        .update(runTicketsPg)
        .set({ consumedAt: params.nowSec })
        .where(
          and(
            eq(runTicketsPg.nonce, params.nonce),
            eq(runTicketsPg.userId, params.userId),
            eq(runTicketsPg.lessonNumber, params.lessonNumber),
            isNull(runTicketsPg.consumedAt),
            gt(runTicketsPg.expiresAt, params.nowSec),
          ),
        )
        .returning();

      if (!consumed[0]) {
        return { accepted: false, reason: "ticket_invalid_or_reused", personalBest: false };
      }

      const [existing] = await tx
        .select({ score: rankedScoresPg.score })
        .from(rankedScoresPg)
        .where(
          and(
            eq(rankedScoresPg.lessonNumber, params.lessonNumber),
            eq(rankedScoresPg.userId, params.userId),
          ),
        )
        .limit(1);

      if (existing && params.score <= existing.score) {
        return { accepted: true, personalBest: false };
      }

      await tx
        .insert(rankedScoresPg)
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
          target: [rankedScoresPg.lessonNumber, rankedScoresPg.userId],
          set: {
            score: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.score ELSE ranked_scores.score END`,
            accuracyBp: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.accuracy_bp ELSE ranked_scores.accuracy_bp END`,
            maxCombo: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.max_combo ELSE ranked_scores.max_combo END`,
            suspiciousFlags: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.suspicious_flags ELSE ranked_scores.suspicious_flags END`,
            updatedAt: sql`CASE WHEN excluded.score > ranked_scores.score THEN excluded.updated_at ELSE ranked_scores.updated_at END`,
          },
        });

      return { accepted: true, personalBest: true };
    });
  }

  async getTopScores(lessonNumber: number, limit: number): Promise<RankedScoreEntry[]> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    return await this.db
      .select({
        lessonNumber: rankedScoresPg.lessonNumber,
        userId: rankedScoresPg.userId,
        displayName: usersPg.displayName,
        score: rankedScoresPg.score,
        accuracyBp: rankedScoresPg.accuracyBp,
        maxCombo: rankedScoresPg.maxCombo,
        suspiciousFlags: rankedScoresPg.suspiciousFlags,
        updatedAt: rankedScoresPg.updatedAt,
      })
      .from(rankedScoresPg)
      .innerJoin(usersPg, eq(rankedScoresPg.userId, usersPg.id))
      .where(and(eq(rankedScoresPg.lessonNumber, lessonNumber), isNull(usersPg.bannedAt)))
      .orderBy(desc(rankedScoresPg.score))
      .limit(safeLimit);
  }

  async getGlobalTopSnapshot(limitPerLesson: number): Promise<Record<number, RankedScoreEntry[]>> {
    const rows = await this.db
      .select({
        lessonNumber: rankedScoresPg.lessonNumber,
        userId: rankedScoresPg.userId,
        displayName: usersPg.displayName,
        score: rankedScoresPg.score,
        accuracyBp: rankedScoresPg.accuracyBp,
        maxCombo: rankedScoresPg.maxCombo,
        suspiciousFlags: rankedScoresPg.suspiciousFlags,
        updatedAt: rankedScoresPg.updatedAt,
      })
      .from(rankedScoresPg)
      .innerJoin(usersPg, eq(rankedScoresPg.userId, usersPg.id))
      .where(isNull(usersPg.bannedAt))
      .orderBy(desc(rankedScoresPg.score))
      .limit(500);

    const out: Record<number, RankedScoreEntry[]> = {};
    for (const r of rows) {
      const list = (out[r.lessonNumber] ??= []);
      if (list.length < limitPerLesson) list.push(r);
    }
    return out;
  }
}
