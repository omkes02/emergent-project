import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db.js';

function generateSimulatedTxId() {
  return `SIM-TXN-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export const paymentsRepository = {
  findById(paymentId) {
    return prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        booking: {
          select: {
            id: true,
            bookingReference: true,
            status: true,
            hotelId: true,
            checkIn: true,
            checkOut: true
          }
        }
      }
    });
  },

  initiatePaymentTransaction({ userId, bookingId, method, idempotencyKey }) {
    return prisma.$transaction(async (tx) => {
      const existingIdempotent = await tx.payment.findUnique({
        where: { idempotencyKey }
      });

      if (existingIdempotent) {
        if (existingIdempotent.userId !== userId || existingIdempotent.bookingId !== bookingId) {
          return { errorCode: 'IDEMPOTENCY_KEY_REUSE_MISMATCH' };
        }
        return { payment: existingIdempotent, isReplay: true };
      }

      const lockedBookings = await tx.$queryRaw(Prisma.sql`
        SELECT id, user_id AS "userId", status, total_amount AS "totalAmount",
               currency, expires_at AS "expiresAt"
        FROM bookings
        WHERE id = ${bookingId}::uuid
        FOR UPDATE
      `);

      if (lockedBookings.length === 0) {
        return { errorCode: 'BOOKING_NOT_FOUND' };
      }

      const booking = lockedBookings[0];
      if (booking.userId !== userId) {
        return { errorCode: 'NOT_BOOKING_OWNER' };
      }
      if (booking.status === 'CONFIRMED' || booking.status === 'COMPLETED') {
        return { errorCode: 'BOOKING_ALREADY_PAID' };
      }
      if (booking.status !== 'PENDING_PAYMENT') {
        return { errorCode: 'INVALID_BOOKING_STATUS', status: booking.status };
      }
      if (booking.expiresAt && new Date(booking.expiresAt) <= new Date()) {
        return { errorCode: 'BOOKING_EXPIRED' };
      }

      const alreadyPaid = await tx.payment.findFirst({
        where: {
          bookingId,
          status: { in: ['SUCCESS', 'REFUNDED'] }
        }
      });
      if (alreadyPaid) {
        return { errorCode: 'BOOKING_ALREADY_PAID' };
      }

      const payment = await tx.payment.create({
        data: {
          bookingId,
          userId,
          amount: booking.totalAmount,
          currency: booking.currency,
          status: 'PENDING',
          method,
          idempotencyKey
        }
      });

      return { payment, isReplay: false };
    });
  },

  verifyPaymentTransaction({ paymentId, userId, outcome, failureReason }) {
    return prisma.$transaction(async (tx) => {
      const lockedPayments = await tx.$queryRaw(Prisma.sql`
        SELECT id, booking_id AS "bookingId", user_id AS "userId", status,
               amount, currency
        FROM payments
        WHERE id = ${paymentId}::uuid
        FOR UPDATE
      `);

      if (lockedPayments.length === 0) {
        return { errorCode: 'PAYMENT_NOT_FOUND' };
      }

      const payment = lockedPayments[0];
      if (payment.userId !== userId) {
        return { errorCode: 'NOT_BOOKING_OWNER' };
      }
      if (payment.status !== 'PENDING') {
        return { errorCode: 'PAYMENT_ALREADY_PROCESSED', status: payment.status };
      }

      const lockedBookings = await tx.$queryRaw(Prisma.sql`
        SELECT id, booking_reference AS "bookingReference", hotel_id AS "hotelId",
               status, expires_at AS "expiresAt"
        FROM bookings
        WHERE id = ${payment.bookingId}::uuid
        FOR UPDATE
      `);

      const booking = lockedBookings[0];
      if (!booking || booking.status === 'EXPIRED' || (booking.expiresAt && new Date(booking.expiresAt) <= new Date())) {
        return { errorCode: 'BOOKING_EXPIRED' };
      }
      if (booking.status === 'CONFIRMED') {
        return { errorCode: 'BOOKING_ALREADY_PAID' };
      }
      if (booking.status !== 'PENDING_PAYMENT') {
        return { errorCode: 'INVALID_BOOKING_STATUS', status: booking.status };
      }

      const now = new Date();

      if (outcome === 'FAILED') {
        const reason = failureReason || 'Simulated payment gateway declined transaction.';
        const failedPayment = await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: 'FAILED',
            failureReason: reason
          }
        });

        await tx.notification.create({
          data: {
            userId,
            type: 'PAYMENT_FAILED',
            title: 'Payment Failed',
            message: `Payment failed for ${booking.bookingReference}: ${reason}`,
            metadata: { bookingId: booking.id, paymentId }
          }
        });

        return { failed: true, payment: failedPayment, reason };
      }

      const succeededPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: 'SUCCESS',
          providerTxId: generateSimulatedTxId(),
          paidAt: now
        }
      });

      const confirmedBooking = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CONFIRMED',
          confirmedAt: now,
          expiresAt: null
        }
      });

      await tx.notification.createMany({
        data: [
          {
            userId,
            type: 'PAYMENT_SUCCESS',
            title: 'Payment Confirmed',
            message: `Payment ${succeededPayment.providerTxId} succeeded for ${booking.bookingReference}.`,
            metadata: { bookingId: booking.id, paymentId }
          },
          {
            userId,
            type: 'BOOKING_CONFIRMED',
            title: 'Booking Confirmed',
            message: `Your reservation ${booking.bookingReference} is now confirmed!`,
            metadata: { bookingId: booking.id, bookingReference: booking.bookingReference }
          }
        ]
      });

      return { failed: false, payment: succeededPayment, booking: confirmedBooking };
    });
  }
};
