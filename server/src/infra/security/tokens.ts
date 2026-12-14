import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isRole, type Role } from '@pqr/shared';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../../config/env.js';

export interface AccessTokenInput {
  id: string;
  role: Role;
  email: string;
  tokenVersion: number;
}

export interface AccessTokenPayload {
  userId: string;
  role: Role;
  email: string;
  tokenVersion: number;
}

export interface TokenService {
  signAccessToken(input: AccessTokenInput): Promise<string>;
  verifyAccessToken(token: string): Promise<AccessTokenPayload>;
  createRefreshToken(): { token: string; hash: string };
  hashRefreshToken(token: string): string;
}

const jwtSecret = new TextEncoder().encode(env.JWT_SECRET);

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export class JwtTokenService implements TokenService {
  async signAccessToken(input: AccessTokenInput): Promise<string> {
    return new SignJWT({
      role: input.role,
      email: input.email,
      ver: input.tokenVersion,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(input.id)
      .setIssuer(env.JWT_ISSUER)
      .setAudience(env.JWT_AUDIENCE)
      .setIssuedAt()
      .setJti(randomUUID())
      .setExpirationTime(env.ACCESS_TOKEN_TTL)
      .sign(jwtSecret);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    const { payload } = await jwtVerify(token, jwtSecret, {
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      algorithms: ['HS256'],
    });

    const role = payload.role;
    const email = payload.email;
    const tokenVersion = payload.ver;

    if (
      typeof payload.sub !== 'string' ||
      typeof role !== 'string' ||
      !isRole(role) ||
      typeof email !== 'string' ||
      typeof tokenVersion !== 'number'
    ) {
      throw new Error('Token de acceso inválido');
    }

    return {
      userId: payload.sub,
      role,
      email,
      tokenVersion,
    };
  }

  createRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: sha256(token) };
  }

  hashRefreshToken(token: string): string {
    return sha256(token);
  }
}
