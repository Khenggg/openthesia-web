import { sqliteTable, text, integer, index, primaryKey } from "drizzle-orm/sqlite-core";

export const usersSqlite = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  bannedAt: integer("banned_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const oauthIdentitiesSqlite = sqliteTable(
  "oauth_identities",
  {
    provider: text("provider").notNull(),
    providerUserId: text("provider_user_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => usersSqlite.id, { onDelete: "cascade" }),
    emailVerified: integer("email_verified").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerUserId] })],
);

export const sessionsSqlite = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => usersSqlite.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    prevTokenHash: text("prev_token_hash"),
    rotatedAt: integer("rotated_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (t) => [index("idx_sessions_prev_hash").on(t.prevTokenHash)],
);

export const webauthnCredentialsSqlite = sqliteTable("webauthn_credentials", {
  credentialId: text("credential_id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => usersSqlite.id, { onDelete: "cascade" }),
  publicKeyJwk: text("public_key_jwk").notNull(),
  signCount: integer("sign_count").notNull().default(0),
  transportsJson: text("transports_json"),
  createdAt: integer("created_at").notNull(),
});

export const webauthnChallengesSqlite = sqliteTable("webauthn_challenges", {
  challenge: text("challenge").primaryKey(),
  userId: text("user_id"),
  kind: text("kind").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const runTicketsSqlite = sqliteTable("run_tickets", {
  nonce: text("nonce").primaryKey(),
  userId: text("user_id").notNull(),
  lessonNumber: integer("lesson_number").notNull(),
  chartSha256: text("chart_sha256").notNull(),
  issuedAt: integer("issued_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  consumedAt: integer("consumed_at"),
});

export const rankedScoresSqlite = sqliteTable(
  "ranked_scores",
  {
    lessonNumber: integer("lesson_number").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => usersSqlite.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    accuracyBp: integer("accuracy_bp").notNull(),
    maxCombo: integer("max_combo").notNull(),
    suspiciousFlags: integer("suspicious_flags").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.lessonNumber, t.userId] }),
    index("idx_ranked_board").on(t.lessonNumber, t.score),
  ],
);
