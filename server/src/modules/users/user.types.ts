import type { Role } from '@pqr/shared';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  role: Role;
  active: boolean;
  tokenVersion: number;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListUsersParams {
  page: number;
  pageSize: number;
  search?: string;
  sortBy?: 'name' | 'createdAt' | 'lastLoginAt';
  order?: 'asc' | 'desc';
}

export interface ListUsersResult {
  items: UserRecord[];
  total: number;
}

export interface CreateUserData {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  role: Role;
  active: boolean;
}

export interface UpdateUserData {
  fullName?: string;
  role?: Role;
  active?: boolean;
  tokenVersion?: number;
}

export interface UserRepository {
  findById(id: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  list(params: ListUsersParams): Promise<ListUsersResult>;
  create(data: CreateUserData): Promise<UserRecord>;
  update(id: string, data: UpdateUserData): Promise<UserRecord | null>;
  countActiveAdmins(excludeUserId?: string): Promise<number>;
  recordLogin(userId: string, at: Date): Promise<void>;
}
