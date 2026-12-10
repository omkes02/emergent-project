import { beforeAll, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/stayease_test?schema=public';
process.env.JWT_ACCESS_SECRET = 'test_secret_key_that_is_at_least_32_characters_long';

let requireRole;
let assertHotelAccess;
let errorHandler;
let AppError;

beforeAll(async () => {
  ({ requireRole } = await import('../../src/middleware/authorize.js'));
  ({ assertHotelAccess } = await import('../../src/modules/availability/availability.helper.js'));
  ({ errorHandler } = await import('../../src/middleware/errorHandler.js'));
  ({ AppError } = await import('../../src/utils/AppError.js'));
});

describe('RBAC, ownership, and errorHandler unit tests', () => {
  it('allows authorized roles and rejects unauthorized roles with 403', () => {
    const nextAllowed = vi.fn();
    requireRole('ADMIN', 'HOTEL_MANAGER')({ user: { role: 'HOTEL_MANAGER' } }, {}, nextAllowed);
    expect(nextAllowed).toHaveBeenCalledWith();

    const nextDenied = vi.fn();
    requireRole('ADMIN')({ user: { role: 'CUSTOMER' } }, {}, nextDenied);
    const err = nextDenied.mock.calls[0][0];
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(403);
  });

  it('enforces hotel manager ownership and permits ADMIN override', () => {
    expect(() =>
      assertHotelAccess({ managerId: 'm1' }, { id: 'm1', role: 'HOTEL_MANAGER' })
    ).not.toThrow();

    expect(() =>
      assertHotelAccess({ managerId: 'm1' }, { id: 'admin-1', role: 'ADMIN' })
    ).not.toThrow();

    expect(() =>
      assertHotelAccess({ managerId: 'm1' }, { id: 'm2', role: 'HOTEL_MANAGER' })
    ).toThrow(AppError);
  });

  it('formats AppError into standard JSON envelope', () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status, locals: { requestId: 'req_123' } };

    errorHandler(new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.'), { method: 'GET', originalUrl: '/' }, res, () => {});

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      success: false,
      error: { code: 'HOTEL_NOT_FOUND', message: 'Hotel not found.' },
      meta: { requestId: 'req_123' }
    });
  });
});
