import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { formatIsoDateOnly, getTodayUtcDate, validateStayDates } from '../../utils/dates.js';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination.js';
import { bookingsRepository } from './bookings.repository.js';

function computeRequestHash(dto) {
  const canonical = JSON.stringify({
    hotelId: dto.hotelId,
    roomTypeId: dto.roomTypeId,
    checkIn: dto.checkIn,
    checkOut: dto.checkOut,
    quantity: dto.quantity,
    guestsCount: dto.guestsCount
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function formatBooking(booking) {
  return {
    id: booking.id,
    bookingReference: booking.bookingReference,
    userId: booking.userId,
    hotelId: booking.hotelId,
    hotel: booking.hotel ?? undefined,
    checkIn: formatIsoDateOnly(booking.checkIn),
    checkOut: formatIsoDateOnly(booking.checkOut),
    nights: booking.nights,
    guestsCount: booking.guestsCount,
    status: booking.status,
    totalAmount: booking.totalAmount.toString(),
    currency: booking.currency,
    specialRequests: booking.specialRequests,
    cancellationReason: booking.cancellationReason,
    expiresAt: booking.expiresAt,
    confirmedAt: booking.confirmedAt,
    cancelledAt: booking.cancelledAt,
    createdAt: booking.createdAt,
    items: booking.items?.map((item) => ({
      id: item.id,
      roomTypeId: item.roomTypeId,
      roomTypeName: item.roomType?.name,
      quantity: item.quantity,
      unitPriceAvg: item.unitPriceAvg.toString(),
      subtotal: item.subtotal.toString(),
      nightlyBreakdown: item.nightlyBreakdown
    })),
    payments: booking.payments?.map((p) => ({
      id: p.id,
      amount: p.amount.toString(),
      currency: p.currency,
      status: p.status,
      method: p.method,
      providerTxId: p.providerTxId,
      refundedAmount: p.refundedAmount.toString(),
      paidAt: p.paidAt,
      refundedAt: p.refundedAt
    }))
  };
}

export const bookingsService = {
  async createBooking(userId, dto, rawIdempotencyKey) {
    const idempotencyKey = rawIdempotencyKey?.trim() || null;
    if (idempotencyKey && idempotencyKey.length > 128) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Idempotency-Key cannot exceed 128 characters.');
    }

    const stay = validateStayDates(dto.checkIn, dto.checkOut);
    const requestHash = computeRequestHash(dto);
    const expiresAt = new Date(Date.now() + env.HOLD_EXPIRATION_MINUTES * 60 * 1000);

    let result;
    try {
      result = await bookingsRepository.createBookingWithHold({
        userId,
        hotelId: dto.hotelId,
        roomTypeId: dto.roomTypeId,
        checkInDate: stay.checkInDate,
        checkOutDate: stay.checkOutDate,
        nights: stay.nights,
        quantity: dto.quantity,
        guestsCount: dto.guestsCount,
        specialRequests: dto.specialRequests,
        currency: env.DEFAULT_CURRENCY,
        idempotencyKey,
        requestHash,
        expiresAt
      });
    } catch (err) {
      // Handle rare concurrent identical Idempotency-Key race hitting DB partial unique index
      if (idempotencyKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await bookingsRepository.findByUserIdempotencyKey(userId, idempotencyKey);
        if (existing) {
          if (existing.requestHash !== requestHash) {
            throw new AppError(
              409,
              'IDEMPOTENCY_KEY_REUSE_MISMATCH',
              'Idempotency-Key was already used with different booking parameters.'
            );
          }
          return { booking: formatBooking(existing), isReplay: true };
        }
      }
      throw err;
    }

    if (result.errorCode === 'IDEMPOTENCY_KEY_REUSE_MISMATCH') {
      throw new AppError(
        409,
        'IDEMPOTENCY_KEY_REUSE_MISMATCH',
        'Idempotency-Key was already used with different booking parameters.'
      );
    }
    if (result.errorCode === 'HOTEL_OR_ROOM_NOT_FOUND') {
      throw new AppError(404, 'HOTEL_OR_ROOM_NOT_FOUND', 'Active hotel or room type not found.');
    }
    if (result.errorCode === 'CAPACITY_EXCEEDED') {
      throw new AppError(
        400,
        'CAPACITY_EXCEEDED',
        `Selected rooms accommodate at most ${result.maxAllowed} guests.`
      );
    }
    if (result.errorCode === 'INSUFFICIENT_INVENTORY') {
      throw new AppError(
        409,
        'INSUFFICIENT_INVENTORY',
        `Only ${result.available} room(s) remaining on ${result.date}.`
      );
    }
    if (result.errorCode) {
      throw new AppError(500, 'BOOKING_CREATION_FAILED', 'Unable to reserve inventory.');
    }

    return { booking: formatBooking(result.booking), isReplay: result.isReplay };
  },

  async listMyBookings(userId, query) {
    const { page, limit, skip } = parsePagination(query);
    const [totalItems, rows] = await bookingsRepository.findManyForUser(userId, {
      status: query.status,
      skip,
      limit
    });

    return {
      items: rows.map(formatBooking),
      pagination: buildPaginationMeta({ page, limit, totalItems })
    };
  },

  async getBookingById(bookingId, actor) {
    const booking = await bookingsRepository.findByIdDetailed(bookingId);
    if (!booking) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }

    const isOwner = booking.userId === actor.id;
    const isManager = actor.role === 'HOTEL_MANAGER' && booking.hotel.managerId === actor.id;
    const isAdmin = actor.role === 'ADMIN';

    if (!isOwner && !isManager && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this booking.');
    }

    return formatBooking(booking);
  },

  async cancelBooking(bookingId, actor, reason) {
    const result = await bookingsRepository.cancelBookingTransaction({
      bookingId,
      actor,
      reason,
      cutoffHours: env.CANCELLATION_CUTOFF_HOURS,
      todayUtc: getTodayUtcDate()
    });

    if (result.errorCode === 'BOOKING_NOT_FOUND') {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }
    if (result.errorCode === 'FORBIDDEN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to cancel this booking.');
    }
    if (result.errorCode === 'INVALID_STATUS_TRANSITION') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot cancel a booking with status ${result.currentStatus}.`
      );
    }
    if (result.errorCode === 'CANCELLATION_WINDOW_EXPIRED') {
      throw new AppError(
        409,
        'CANCELLATION_WINDOW_EXPIRED',
        `Free cancellation is closed within ${env.CANCELLATION_CUTOFF_HOURS} hours of check-in.`
      );
    }

    return {
      booking: formatBooking(result.booking),
      refund: result.refundedPayment
        ? {
            paymentId: result.refundedPayment.id,
            status: result.refundedPayment.status,
            refundedAmount: result.refundedPayment.refundedAmount.toString(),
            refundedAt: result.refundedPayment.refundedAt
          }
        : null
    };
  }
};
