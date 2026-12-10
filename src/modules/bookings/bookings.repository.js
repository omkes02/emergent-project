import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db.js';
import { formatIsoDateOnly } from '../../utils/dates.js';
import { centsToDecimalString, toCents } from '../../utils/money.js';

function generateBookingReference() {
  const year = new Date().getUTCFullYear();
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `STY-${year}-${code}`;
}

export const bookingsRepository = {
  findByIdDetailed(bookingId) {
    return prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        hotel: {
          select: { id: true, name: true, city: true, country: true, managerId: true }
        },
        items: {
          include: {
            roomType: {
              select: { id: true, name: true, bedType: true }
            }
          }
        },
        payments: {
          orderBy: { createdAt: 'desc' }
        }
      }
    });
  },

  findManyForUser(userId, { status, skip, limit }) {
    const where = { userId, ...(status ? { status } : {}) };
    return prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        include: {
          hotel: { select: { id: true, name: true, city: true, country: true } },
          items: { include: { roomType: { select: { id: true, name: true } } } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);
  },

  findByUserIdempotencyKey(userId, idempotencyKey) {
    return prisma.booking.findFirst({
      where: { userId, idempotencyKey },
      include: {
        hotel: { select: { id: true, name: true, city: true, country: true } },
        items: { include: { roomType: { select: { id: true, name: true } } } }
      }
    });
  },

  /**
   * Atomically creates a PENDING_PAYMENT booking and increments daily_room_inventory.reserved_rooms
   * using pessimistic row locking ordered by date ASC.
   */
  createBookingWithHold({
    userId,
    hotelId,
    roomTypeId,
    checkInDate,
    checkOutDate,
    nights,
    quantity,
    guestsCount,
    specialRequests,
    currency,
    idempotencyKey,
    requestHash,
    expiresAt
  }) {
    const checkInStr = formatIsoDateOnly(checkInDate);
    const checkOutStr = formatIsoDateOnly(checkOutDate);

    return prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.booking.findFirst({
          where: { userId, idempotencyKey },
          include: {
            hotel: { select: { id: true, name: true, city: true, country: true } },
            items: { include: { roomType: { select: { id: true, name: true } } } }
          }
        });

        if (existing) {
          if (existing.requestHash !== requestHash) {
            return { errorCode: 'IDEMPOTENCY_KEY_REUSE_MISMATCH' };
          }
          return { booking: existing, isReplay: true };
        }
      }

      const roomType = await tx.roomType.findUnique({
        where: { id: roomTypeId },
        include: { hotel: { select: { id: true, status: true, name: true } } }
      });

      if (!roomType || roomType.hotelId !== hotelId || !roomType.isActive || roomType.hotel.status !== 'ACTIVE') {
        return { errorCode: 'HOTEL_OR_ROOM_NOT_FOUND' };
      }

      if (roomType.maxGuests * quantity < guestsCount) {
        return {
          errorCode: 'CAPACITY_EXCEEDED',
          maxAllowed: roomType.maxGuests * quantity
        };
      }

      // Lazy-initialize missing daily_room_inventory rows for [checkIn, checkOut)
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO daily_room_inventory (id, room_type_id, date, total_rooms, reserved_rooms, updated_at)
        SELECT gen_random_uuid(), ${roomTypeId}::uuid, d::date, ${roomType.totalRooms}, 0, NOW()
        FROM generate_series(
          ${checkInStr}::date,
          (${checkOutStr}::date - INTERVAL '1 day')::date,
          INTERVAL '1 day'
        ) AS d
        ON CONFLICT (room_type_id, date) DO NOTHING
      `);

      // Acquire exclusive row locks in deterministic ascending date order
      const lockedNights = await tx.$queryRaw(Prisma.sql`
        SELECT id, date, total_rooms AS "totalRooms", reserved_rooms AS "reservedRooms",
               price_override AS "priceOverride", is_closed AS "isClosed"
        FROM daily_room_inventory
        WHERE room_type_id = ${roomTypeId}::uuid
          AND date >= ${checkInStr}::date
          AND date < ${checkOutStr}::date
        ORDER BY date ASC
        FOR UPDATE
      `);

      if (lockedNights.length !== nights) {
        return { errorCode: 'INVENTORY_INITIALIZATION_FAILED' };
      }

      let singleRoomStayCents = 0;
      const nightlyBreakdown = [];

      for (const night of lockedNights) {
        const available = night.isClosed ? 0 : night.totalRooms - night.reservedRooms;
        if (night.isClosed || available < quantity) {
          return {
            errorCode: 'INSUFFICIENT_INVENTORY',
            date: formatIsoDateOnly(new Date(night.date)),
            available: Math.max(0, available)
          };
        }

        const effectiveRate = night.priceOverride ?? roomType.basePrice;
        const rateCents = toCents(effectiveRate);
        singleRoomStayCents += rateCents;
        nightlyBreakdown.push({
          date: formatIsoDateOnly(new Date(night.date)),
          rate: centsToDecimalString(rateCents)
        });
      }

      const subtotalCents = singleRoomStayCents * quantity;
      const unitPriceAvgCents = Math.round(singleRoomStayCents / nights);

      await tx.$executeRaw(Prisma.sql`
        UPDATE daily_room_inventory
        SET reserved_rooms = reserved_rooms + ${quantity},
            updated_at = NOW()
        WHERE room_type_id = ${roomTypeId}::uuid
          AND date >= ${checkInStr}::date
          AND date < ${checkOutStr}::date
      `);

      const booking = await tx.booking.create({
        data: {
          bookingReference: generateBookingReference(),
          userId,
          hotelId,
          checkIn: checkInDate,
          checkOut: checkOutDate,
          nights,
          guestsCount,
          status: 'PENDING_PAYMENT',
          totalAmount: centsToDecimalString(subtotalCents),
          currency,
          idempotencyKey: idempotencyKey ?? null,
          requestHash: idempotencyKey ? requestHash : null,
          specialRequests: specialRequests ?? null,
          expiresAt,
          items: {
            create: {
              roomTypeId,
              quantity,
              unitPriceAvg: centsToDecimalString(unitPriceAvgCents),
              subtotal: centsToDecimalString(subtotalCents),
              nightlyBreakdown
            }
          }
        },
        include: {
          hotel: { select: { id: true, name: true, city: true, country: true } },
          items: { include: { roomType: { select: { id: true, name: true } } } }
        }
      });

      await tx.notification.create({
        data: {
          userId,
          type: 'BOOKING_CREATED',
          title: 'Reservation Hold Created',
          message: `Your booking ${booking.bookingReference} at ${roomType.hotel.name} is held for payment.`,
          metadata: { bookingId: booking.id, bookingReference: booking.bookingReference }
        }
      });

      return { booking, isReplay: false };
    });
  },

  /**
   * Cancels a booking inside an ACID transaction, restores inventory, and marks any
   * successful payment as REFUNDED.
   */
  cancelBookingTransaction({ bookingId, actor, reason, cutoffHours, todayUtc }) {
    return prisma.$transaction(async (tx) => {
      const lockedBookings = await tx.$queryRaw(Prisma.sql`
        SELECT id, user_id AS "userId", hotel_id AS "hotelId",
               check_in AS "checkIn", check_out AS "checkOut",
               status, booking_reference AS "bookingReference"
        FROM bookings
        WHERE id = ${bookingId}::uuid
        FOR UPDATE
      `);

      if (lockedBookings.length === 0) {
        return { errorCode: 'BOOKING_NOT_FOUND' };
      }

      const locked = lockedBookings[0];
      const hotel = await tx.hotel.findUnique({
        where: { id: locked.hotelId },
        select: { id: true, managerId: true, name: true }
      });

      const isOwner = locked.userId === actor.id;
      const isManager = actor.role === 'HOTEL_MANAGER' && hotel?.managerId === actor.id;
      const isAdmin = actor.role === 'ADMIN';

      if (!isOwner && !isManager && !isAdmin) {
        return { errorCode: 'FORBIDDEN' };
      }

      if (locked.status !== 'PENDING_PAYMENT' && locked.status !== 'CONFIRMED') {
        return {
          errorCode: 'INVALID_STATUS_TRANSITION',
          currentStatus: locked.status
        };
      }

      const checkInDate = new Date(locked.checkIn);
      const checkOutDate = new Date(locked.checkOut);

      if (isOwner && !isAdmin && !isManager && locked.status === 'CONFIRMED') {
        const cutoffTime = checkInDate.getTime() - cutoffHours * 60 * 60 * 1000;
        if (Date.now() > cutoffTime) {
          return { errorCode: 'CANCELLATION_WINDOW_EXPIRED' };
        }
      }

      const items = await tx.bookingItem.findMany({
        where: { bookingId },
        orderBy: { roomTypeId: 'asc' }
      });

      // Restore all nights for unpaid holds, or nights >= today for confirmed bookings
      const restoreStart =
        locked.status === 'CONFIRMED' && checkInDate < todayUtc ? todayUtc : checkInDate;
      const restoreStartStr = formatIsoDateOnly(restoreStart);
      const checkOutStr = formatIsoDateOnly(checkOutDate);

      if (restoreStart < checkOutDate) {
        for (const item of items) {
          await tx.$queryRaw(Prisma.sql`
            SELECT id
            FROM daily_room_inventory
            WHERE room_type_id = ${item.roomTypeId}::uuid
              AND date >= ${restoreStartStr}::date
              AND date < ${checkOutStr}::date
            ORDER BY date ASC
            FOR UPDATE
          `);

          await tx.$executeRaw(Prisma.sql`
            UPDATE daily_room_inventory
            SET reserved_rooms = GREATEST(0, reserved_rooms - ${item.quantity}),
                updated_at = NOW()
            WHERE room_type_id = ${item.roomTypeId}::uuid
              AND date >= ${restoreStartStr}::date
              AND date < ${checkOutStr}::date
          `);
        }
      }

      const now = new Date();
      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancellationReason: reason ?? null
        },
        include: {
          hotel: { select: { id: true, name: true, city: true, country: true } },
          items: { include: { roomType: { select: { id: true, name: true } } } }
        }
      });

      const paidPayment = await tx.payment.findFirst({
        where: { bookingId, status: 'SUCCESS' }
      });

      let refundedPayment = null;
      if (paidPayment) {
        refundedPayment = await tx.payment.update({
          where: { id: paidPayment.id },
          data: {
            status: 'REFUNDED',
            refundedAmount: paidPayment.amount,
            refundedAt: now
          }
        });

        await tx.notification.create({
          data: {
            userId: locked.userId,
            type: 'REFUND_PROCESSED',
            title: 'Simulated Refund Processed',
            message: `Refund of ${paidPayment.currency} ${paidPayment.amount.toString()} initiated for ${locked.bookingReference}.`,
            metadata: { bookingId, paymentId: paidPayment.id }
          }
        });
      }

      await tx.notification.create({
        data: {
          userId: locked.userId,
          type: 'BOOKING_CANCELLED',
          title: 'Booking Cancelled',
          message: `Booking ${locked.bookingReference} at ${hotel?.name ?? 'hotel'} has been cancelled.`,
          metadata: { bookingId, bookingReference: locked.bookingReference }
        }
      });

      return { booking: updatedBooking, refundedPayment };
    });
  }
};
