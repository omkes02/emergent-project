import { beforeAll, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/stayease_test?schema=public';
process.env.JWT_ACCESS_SECRET = 'test_secret_key_that_is_at_least_32_characters_long';

let paymentsService;
let paymentsRepository;

beforeAll(async () => {
  ({ paymentsService } = await import('../../src/modules/payments/payments.service.js'));
  ({ paymentsRepository } = await import('../../src/modules/payments/payments.repository.js'));
});

describe('paymentsService unit tests', () => {
  it('rejects payment initiation without Idempotency-Key header', async () => {
    await expect(
      paymentsService.initiatePayment(
        'u1',
        { bookingId: '11111111-1111-4111-8111-111111111111', method: 'SIMULATED_CARD' },
        null
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'MISSING_IDEMPOTENCY_KEY'
    });
  });

  it('throws 409 BOOKING_EXPIRED if hold expired before verification', async () => {
    vi.spyOn(paymentsRepository, 'verifyPaymentTransaction').mockResolvedValue({
      errorCode: 'BOOKING_EXPIRED'
    });

    await expect(
      paymentsService.verifyPayment('p1', 'u1', { outcome: 'SUCCESS' })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'BOOKING_EXPIRED'
    });
  });

  it('throws 402 PAYMENT_FAILED when simulated gateway declines', async () => {
    vi.spyOn(paymentsRepository, 'verifyPaymentTransaction').mockResolvedValue({
      failed: true,
      reason: 'Card declined'
    });

    await expect(
      paymentsService.verifyPayment('p1', 'u1', { outcome: 'FAILED' })
    ).rejects.toMatchObject({
      statusCode: 402,
      code: 'PAYMENT_FAILED'
    });
  });
});
