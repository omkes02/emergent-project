import { beforeAll, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/stayease_test?schema=public';
process.env.JWT_ACCESS_SECRET = 'test_secret_key_that_is_at_least_32_characters_long';

let authService;
let authRepository;
let AppError;

beforeAll(async () => {
  ({ authService } = await import('../../src/modules/auth/auth.service.js'));
  ({ authRepository } = await import('../../src/modules/auth/auth.repository.js'));
  ({ AppError } = await import('../../src/utils/AppError.js'));
});

describe('authService unit tests', () => {
  it('registers a customer, hashes password with Argon2id, and returns tokens', async () => {
    vi.spyOn(authRepository, 'findUserByEmail').mockResolvedValue(null);
    vi.spyOn(authRepository, 'createCustomer').mockImplementation(async (data) => {
      expect(data.passwordHash.startsWith('$argon2id$')).toBe(true);
      return {
        id: '11111111-1111-4111-8111-111111111111',
        email: data.email,
        fullName: data.fullName,
        phone: data.phone ?? null,
        role: 'CUSTOMER'
      };
    });
    vi.spyOn(authRepository, 'createRefreshToken').mockResolvedValue({ id: 'rt-1' });

    const res = await authService.register({
      email: 'test@example.com',
      password: 'Password!123',
      fullName: 'Test User'
    });

    expect(res.user.role).toBe('CUSTOMER');
    expect(res.accessToken).toBeTypeOf('string');
    expect(res.refreshToken).toHaveLength(64);
  });

  it('rejects duplicate email registration with 409 EMAIL_ALREADY_EXISTS', async () => {
    vi.spyOn(authRepository, 'findUserByEmail').mockResolvedValue({ id: 'existing' });

    await expect(
      authService.register({
        email: 'dup@example.com',
        password: 'Password!123',
        fullName: 'Dup User'
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_ALREADY_EXISTS'
    });
  });

  it('revokes entire token family when a revoked refresh token is replayed', async () => {
    const revokeSpy = vi.spyOn(authRepository, 'revokeTokenFamily').mockResolvedValue({ count: 2 });
    vi.spyOn(authRepository, 'findRefreshTokenByHash').mockResolvedValue({
      id: 'rt-1',
      familyId: 'fam-999',
      revokedAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2099-01-01T00:00:00Z'),
      user: { id: 'u-1', role: 'CUSTOMER', isActive: true }
    });

    await expect(authService.refresh('some-raw-token')).rejects.toBeInstanceOf(AppError);
    expect(revokeSpy).toHaveBeenCalledWith('fam-999');
  });
});
