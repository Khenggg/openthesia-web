import { pgTable, text, integer, bigint, index, primaryKey } from "drizzle-orm/pg-core";

export const usersPg = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  bannedAt: bigint("banned_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const oauthIdentitiesPg = pgTable(
  "oauth_identities",
  {
    provider: text("provider").notNull(),
    providerUserId: text("provider_user_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => usersPg.id, { onDelete: "cascade" }),
    emailVerified: integer("email_verified").notNull().default(0),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerUserId] })],
);

export const sessionsPg = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => usersPg.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    prevTokenHash: text("prev_token_hash"),
    rotatedAt: bigint("rotated_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
  },
  (t) => [index("idx_pg_sessions_prev_hash").on(t.prevTokenHash)],
);

export const webauthnCredentialsPg = pgTable("webauthn_credentials", {
  credentialId: text("credential_id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => usersPg.id, { onDelete: "cascade" }),
  publicKeyJwk: text("public_key_jwk").notNull(),
  signCount: integer("sign_count").notNull().default(0),
  transportsJson: text("transports_json"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const webauthnChallengesPg = pgTable("webauthn_challenges", {
  challenge: text("challenge").primaryKey(),
  userId: text("user_id"),
  kind: text("kind").notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
});

export const runTicketsPg = pgTable("run_tickets", {
  nonce: text("nonce").primaryKey(),
  userId: text("user_id").notNull(),
  lessonNumber: integer("lesson_number").notNull(),
  chartSha256: text("chart_sha256").notNull(),
  issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  consumedAt: bigint("consumed_at", { mode: "number" }),
});

export const rankedScoresPg = pgTable(
  "ranked_scores",
  {
    lessonNumber: integer("lesson_number").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => usersPg.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    accuracyBp: integer("accuracy_bp").notNull(),
    maxCombo: integer("max_combo").notNull(),
    suspiciousFlags: integer("suspicious_flags").notNull().default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.lessonNumber, t.userId] }),
    index("idx_pg_ranked_board").on(t.lessonNumber, t.score),
  ],
);
