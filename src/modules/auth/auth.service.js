import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { authRepository } from './auth.repository.js';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
};

function hashOpaqueToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function generateAccessToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role },
    env.JWT_ACCESS_SECRET,
    { algorithm: 'HS256', expiresIn: env.JWT_ACCESS_EXPIRES_IN }
  );
}

function getRefreshExpiryDate() {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone ?? null,
    role: user.role
  };
}

export const authService = {
  async hashPassword(password) {
    return argon2.hash(password, ARGON2_OPTIONS);
  },

  async register(dto, meta = {}) {
    const existing = await authRepository.findUserByEmail(dto.email);
    if (existing) {
      throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists.');
    }

    const passwordHash = await this.hashPassword(dto.password);
    const user = await authRepository.createCustomer({
      email: dto.email,
      passwordHash,
      fullName: dto.fullName,
      phone: dto.phone
    });

    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const familyId = crypto.randomUUID();

    await authRepository.createRefreshToken({
      userId: user.id,
      tokenHash: hashOpaqueToken(rawRefreshToken),
      familyId,
      expiresAt: getRefreshExpiryDate(),
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null
    });

    const accessToken = generateAccessToken(user);
    return {
      user: sanitizeUser(user),
      accessToken,
      refreshToken: rawRefreshToken
    };
  },

  async login(dto, meta = {}) {
    const user = await authRepository.findUserByEmail(dto.email);
    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const validPassword = await argon2.verify(user.passwordHash, dto.password);
    if (!validPassword) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (!user.isActive) {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been deactivated.');
    }

    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const familyId = crypto.randomUUID();

    await authRepository.createRefreshToken({
      userId: user.id,
      tokenHash: hashOpaqueToken(rawRefreshToken),
      familyId,
      expiresAt: getRefreshExpiryDate(),
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null
    });

    const accessToken = generateAccessToken(user);
    return {
      user: sanitizeUser(user),
      accessToken,
      refreshToken: rawRefreshToken
    };
  },

  async refresh(rawRefreshToken, meta = {}) {
    if (!rawRefreshToken) {
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token cookie is missing.');
    }

    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const existing = await authRepository.findRefreshTokenByHash(tokenHash);

    if (!existing) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid.');
    }

    if (existing.revokedAt !== null) {
      await authRepository.revokeTokenFamily(existing.familyId);
      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected. Session family has been revoked.'
      );
    }

    if (existing.expiresAt <= new Date()) {
      throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token has expired. Please log in again.');
    }

    if (!existing.user.isActive) {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been deactivated.');
    }

    const newRawRefreshToken = crypto.randomBytes(32).toString('hex');
    await authRepository.rotateRefreshToken({
      oldTokenId: existing.id,
      userId: existing.user.id,
      familyId: existing.familyId,
      newTokenHash: hashOpaqueToken(newRawRefreshToken),
      expiresAt: getRefreshExpiryDate(),
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null
    });

    const accessToken = generateAccessToken(existing.user);
    return {
      accessToken,
      refreshToken: newRawRefreshToken
    };
  },

  async logout(rawRefreshToken) {
    if (!rawRefreshToken) return;
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const existing = await authRepository.findRefreshTokenByHash(tokenHash);
    if (existing) {
      await authRepository.revokeTokenFamily(existing.familyId);
    }
  },

  async getMe(userId) {
    const user = await authRepository.findSafeUserById(userId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    return sanitizeUser(user);
  }
};
