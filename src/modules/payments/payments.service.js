import { AppError } from '../../utils/AppError.js';
import { paymentsRepository } from './payments.repository.js';

function formatPayment(p) {
  return {
    id: p.id,
    bookingId: p.bookingId,
    userId: p.userId,
    amount: p.amount.toString(),
    currency: p.currency,
    status: p.status,
    method: p.method,
    providerTxId: p.providerTxId,
    failureReason: p.failureReason,
    refundedAmount: p.refundedAmount.toString(),
    paidAt: p.paidAt,
    refundedAt: p.refundedAt,
    createdAt: p.createdAt
  };
}

export const paymentsService = {
  async initiatePayment(userId, dto, rawIdempotencyKey) {
    const idempotencyKey = rawIdempotencyKey?.trim();
    if (!idempotencyKey || idempotencyKey.length > 128) {
      throw new AppError(400, 'MISSING_IDEMPOTENCY_KEY', 'A valid Idempotency-Key header is required.');
    }

    const result = await paymentsRepository.initiatePaymentTransaction({
      userId,
      bookingId: dto.bookingId,
      method: dto.method,
      idempotencyKey
    });

    if (result.errorCode === 'IDEMPOTENCY_KEY_REUSE_MISMATCH') {
      throw new AppError(409, 'IDEMPOTENCY_KEY_REUSE_MISMATCH', 'Idempotency-Key belongs to another booking.');
    }
    if (result.errorCode === 'BOOKING_NOT_FOUND') {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }
    if (result.errorCode === 'NOT_BOOKING_OWNER') {
      throw new AppError(403, 'NOT_BOOKING_OWNER', 'You cannot pay for another user’s booking.');
    }
    if (result.errorCode === 'BOOKING_ALREADY_PAID') {
      throw new AppError(409, 'BOOKING_ALREADY_PAID', 'This booking has already been paid.');
    }
    if (result.errorCode === 'BOOKING_EXPIRED') {
      throw new AppError(409, 'BOOKING_EXPIRED', 'Booking hold has expired. Please create a new reservation.');
    }
    if (result.errorCode === 'INVALID_BOOKING_STATUS') {
      throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Cannot pay for booking in ${result.status} state.`);
    }

    return {
      payment: formatPayment(result.payment),
      isReplay: result.isReplay
    };
  },

  async verifyPayment(paymentId, userId, dto) {
    const result = await paymentsRepository.verifyPaymentTransaction({
      paymentId,
      userId,
      outcome: dto.outcome,
      failureReason: dto.failureReason
    });

    if (result.errorCode === 'PAYMENT_NOT_FOUND') {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found.');
    }
    if (result.errorCode === 'NOT_BOOKING_OWNER') {
      throw new AppError(403, 'NOT_BOOKING_OWNER', 'You cannot verify another user’s payment.');
    }
    if (result.errorCode === 'PAYMENT_ALREADY_PROCESSED') {
      throw new AppError(409, 'PAYMENT_ALREADY_PROCESSED', `Payment already in ${result.status} state.`);
    }
    if (result.errorCode === 'BOOKING_EXPIRED') {
      throw new AppError(409, 'BOOKING_EXPIRED', 'Booking hold expired before payment verification.');
    }
    if (result.errorCode === 'BOOKING_ALREADY_PAID') {
      throw new AppError(409, 'BOOKING_ALREADY_PAID', 'Booking is already confirmed.');
    }
    if (result.errorCode === 'INVALID_BOOKING_STATUS') {
      throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Booking status is ${result.status}.`);
    }

    if (result.failed) {
      throw new AppError(402, 'PAYMENT_FAILED', result.reason);
    }

    return {
      payment: formatPayment(result.payment),
      booking: {
        id: result.booking.id,
        bookingReference: result.booking.bookingReference,
        status: result.booking.status,
        confirmedAt: result.booking.confirmedAt
      }
    };
  },

  async getPaymentById(paymentId, actor) {
    const payment = await paymentsRepository.findById(paymentId);
    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
    }
    if (actor.role !== 'ADMIN' && payment.userId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this payment.');
    }
    return formatPayment(payment);
  }
};
