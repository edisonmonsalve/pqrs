import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../../infra/db/client.js';
import { refreshTokens } from '../../infra/db/schema.js';
import type {
  CreateRefreshTokenData,
  RefreshTokenRecord,
  RefreshTokenRepository,
} from './auth.types.js';

type RefreshTokenRow = typeof refreshTokens.$inferSelect;

function mapRefreshToken(row: RefreshTokenRow): RefreshTokenRecord {
  return {
    id: row.id,
    userId: row.userId,
    tokenHash: row.tokenHash,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    replacedByTokenHash: row.replacedByTokenHash,
    createdAt: row.createdAt,
  };
}

export class DrizzleRefreshTokenRepository implements RefreshTokenRepository {
  constructor(private readonly db: Database) {}

  async create(data: CreateRefreshTokenData): Promise<void> {
    await this.db.insert(refreshTokens).values({
      id: randomUUID(),
      tokenHash: data.tokenHash,
      userId: data.userId,
      expiresAt: data.expiresAt,
      userAgent: data.userAgent,
      ip: data.ip,
    });
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const rows = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    const row = rows[0];
    return row ? mapRefreshToken(row) : null;
  }

  async rotate(currentHash: string, next: CreateRefreshTokenData, now: Date): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const result = await tx
        .update(refreshTokens)
        .set({
          revokedAt: now,
          replacedByTokenHash: next.tokenHash,
        })
        .where(and(eq(refreshTokens.tokenHash, currentHash), isNull(refreshTokens.revokedAt)));

      const affectedRows = Array.isArray(result)
        ? (result[0] as { affectedRows?: number } | undefined)?.affectedRows
        : undefined;

      if (affectedRows !== 1) {
        return false;
      }

      await tx.insert(refreshTokens).values({
        id: randomUUID(),
        tokenHash: next.tokenHash,
        userId: next.userId,
        expiresAt: next.expiresAt,
        userAgent: next.userAgent,
        ip: next.ip,
      });

      return true;
    });
  }

  async revoke(tokenHash: string, now: Date): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)));
  }

  async revokeAllForUser(userId: string, now: Date): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  }
}
