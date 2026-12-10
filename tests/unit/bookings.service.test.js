import { beforeAll, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/stayease_test?schema=public';
process.env.JWT_ACCESS_SECRET = 'test_secret_key_that_is_at_least_32_characters_long';

let bookingsService;
let bookingsRepository;

beforeAll(async () => {
  ({ bookingsService } = await import('../../src/modules/bookings/bookings.service.js'));
  ({ bookingsRepository } = await import('../../src/modules/bookings/bookings.repository.js'));
});

describe('bookingsService unit tests', () => {
  const validDto = {
    hotelId: '11111111-1111-4111-8111-111111111111',
    roomTypeId: '22222222-2222-4222-8222-222222222222',
    checkIn: '2099-12-10',
    checkOut: '2099-12-12',
    quantity: 1,
    guestsCount: 2
  };

  it('throws 409 IDEMPOTENCY_KEY_REUSE_MISMATCH when key is reused with different payload', async () => {
    vi.spyOn(bookingsRepository, 'createBookingWithHold').mockResolvedValue({
      errorCode: 'IDEMPOTENCY_KEY_REUSE_MISMATCH'
    });

    await expect(
      bookingsService.createBooking('user-1', validDto, 'key-1')
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'IDEMPOTENCY_KEY_REUSE_MISMATCH'
    });
  });

  it('throws 409 INSUFFICIENT_INVENTORY when inventory is exhausted', async () => {
    vi.spyOn(bookingsRepository, 'createBookingWithHold').mockResolvedValue({
      errorCode: 'INSUFFICIENT_INVENTORY',
      date: '2099-12-10',
      available: 0
    });

    await expect(
      bookingsService.createBooking('user-1', validDto, 'key-2')
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'INSUFFICIENT_INVENTORY'
    });
  });

  it('throws 400 CAPACITY_EXCEEDED when guests exceed room capacity', async () => {
    vi.spyOn(bookingsRepository, 'createBookingWithHold').mockResolvedValue({
      errorCode: 'CAPACITY_EXCEEDED',
      maxAllowed: 2
    });

    await expect(
      bookingsService.createBooking('user-1', { ...validDto, guestsCount: 5 }, 'key-3')
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'CAPACITY_EXCEEDED'
    });
  });

  it('throws 409 CANCELLATION_WINDOW_EXPIRED when customer cancels past cutoff', async () => {
    vi.spyOn(bookingsRepository, 'cancelBookingTransaction').mockResolvedValue({
      errorCode: 'CANCELLATION_WINDOW_EXPIRED'
    });

    await expect(
      bookingsService.cancelBooking('33333333-3333-4333-8333-333333333333', { id: 'u1', role: 'CUSTOMER' }, 'late')
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CANCELLATION_WINDOW_EXPIRED'
    });
  });
});
