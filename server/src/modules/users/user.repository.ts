import { and, asc, count, desc, eq, like, ne, or, type SQL } from 'drizzle-orm';
import type { Database } from '../../infra/db/client.js';
import { users } from '../../infra/db/schema.js';
import type {
  CreateUserData,
  ListUsersParams,
  ListUsersResult,
  UpdateUserData,
  UserRecord,
  UserRepository,
} from './user.types.js';

type UserRow = typeof users.$inferSelect;

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash,
    fullName: row.fullName,
    role: row.role,
    active: row.active,
    tokenVersion: row.tokenVersion,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: Database) {}

  async findById(id: string): Promise<UserRecord | null> {
    const rows = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    const row = rows[0];
    return row ? mapUser(row) : null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const rows = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    const row = rows[0];
    return row ? mapUser(row) : null;
  }

  async list(params: ListUsersParams): Promise<ListUsersResult> {
    const filters: SQL[] = [];

    if (params.search) {
      const escaped = params.search.replace(/[\\%_]/g, '\\$&');
      const pattern = `%${escaped}%`;
      const searchFilter = or(like(users.email, pattern), like(users.fullName, pattern));
      if (searchFilter) {
        filters.push(searchFilter);
      }
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (params.page - 1) * params.pageSize;

    const sortColumn =
      params.sortBy === 'name'
        ? users.fullName
        : params.sortBy === 'lastLoginAt'
          ? users.lastLoginAt
          : users.createdAt;
    const direction =
      params.order === 'asc' || (params.order === undefined && params.sortBy === 'name')
        ? asc(sortColumn)
        : desc(sortColumn);

    const rows = await this.db
      .select()
      .from(users)
      .where(where)
      .orderBy(direction, desc(users.id))
      .limit(params.pageSize)
      .offset(offset);

    const totalRows = await this.db.select({ value: count() }).from(users).where(where);
    const total = totalRows[0]?.value ?? 0;

    return { items: rows.map(mapUser), total };
  }

  async create(data: CreateUserData): Promise<UserRecord> {
    await this.db.insert(users).values({
      id: data.id,
      email: data.email,
      passwordHash: data.passwordHash,
      fullName: data.fullName,
      role: data.role,
      active: data.active,
    });

    const created = await this.findById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar el usuario recién creado');
    }
    return created;
  }

  async update(id: string, data: UpdateUserData): Promise<UserRecord | null> {
    const patch: Partial<typeof users.$inferInsert> = {};

    if (data.fullName !== undefined) patch.fullName = data.fullName;
    if (data.role !== undefined) patch.role = data.role;
    if (data.active !== undefined) patch.active = data.active;
    if (data.tokenVersion !== undefined) patch.tokenVersion = data.tokenVersion;

    if (Object.keys(patch).length > 0) {
      await this.db.update(users).set(patch).where(eq(users.id, id));
    }

    return this.findById(id);
  }

  async countActiveAdmins(excludeUserId?: string): Promise<number> {
    const filters: SQL[] = [eq(users.role, 'ADMINISTRADOR'), eq(users.active, true)];

    if (excludeUserId) {
      filters.push(ne(users.id, excludeUserId));
    }

    const rows = await this.db
      .select({ value: count() })
      .from(users)
      .where(and(...filters));

    return rows[0]?.value ?? 0;
  }

  async recordLogin(userId: string, at: Date): Promise<void> {
    await this.db.update(users).set({ lastLoginAt: at }).where(eq(users.id, userId));
  }
}
