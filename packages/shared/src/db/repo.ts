export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  bannedAt: number | null;
  createdAt: number;
}

export interface SessionRotationResult {
  status: "rotated" | "grace_ok" | "reuse_detected" | "invalid";
  user?: UserRecord;
  sessionId?: string;
  familyId?: string;
  newRefreshTokenHash?: string;
}

export interface PasskeyCredentialRecord {
  credentialId: string;
  userId: string;
  publicKeyJwk: string;
  signCount: number;
  transportsJson: string | null;
  createdAt: number;
}

export interface RankedScoreEntry {
  lessonNumber: number;
  userId: string;
  displayName: string;
  score: number;
  accuracyBp: number;
  maxCombo: number;
  suspiciousFlags: number;
  updatedAt: number;
}

export interface AuthRepo {
  upsertGoogleUser(params: {
    googleSub: string;
    email: string;
    emailVerified: boolean;
    displayName: string;
    avatarUrl: string | null;
    nowSec: number;
  }): Promise<UserRecord>;

  getUserById(userId: string): Promise<UserRecord | null>;

  createSessionFamily(params: {
    sessionId: string;
    familyId: string;
    userId: string;
    tokenHash: string;
    expiresAt: number;
    nowSec: number;
  }): Promise<void>;

  rotateRefreshToken(params: {
    presentedHash: string;
    newHash: string;
    newExpiresAt: number;
    graceWindowSec: number;
    nowSec: number;
  }): Promise<SessionRotationResult>;

  revokeSessionFamily(familyId: string, nowSec: number): Promise<void>;
  revokeByTokenHash(tokenHash: string, nowSec: number): Promise<void>;

  saveWebAuthnChallenge(params: {
    challenge: string;
    userId: string | null;
    kind: "register" | "login";
    expiresAt: number;
  }): Promise<void>;

  consumeWebAuthnChallenge(
    challenge: string,
    kind: "register" | "login",
    nowSec: number,
  ): Promise<{ userId: string | null } | null>;

  savePasskeyCredential(cred: PasskeyCredentialRecord): Promise<void>;
  getPasskeyById(credentialId: string): Promise<PasskeyCredentialRecord | null>;
  updatePasskeySignCount(credentialId: string, newCount: number): Promise<void>;
}

export interface RankedRepo {
  issueTicket(params: {
    nonce: string;
    userId: string;
    lessonNumber: number;
    chartSha256: string;
    issuedAt: number;
    expiresAt: number;
  }): Promise<void>;

  consumeTicketAndSaveScore(params: {
    nonce: string;
    userId: string;
    lessonNumber: number;
    score: number;
    accuracyBp: number;
    maxCombo: number;
    suspiciousFlags: number;
    nowSec: number;
  }): Promise<{ accepted: boolean; reason?: string; personalBest: boolean }>;
}

export interface LeaderboardRepo {
  getTopScores(lessonNumber: number, limit: number): Promise<RankedScoreEntry[]>;
  getGlobalTopSnapshot(limitPerLesson: number): Promise<Record<number, RankedScoreEntry[]>>;
}
