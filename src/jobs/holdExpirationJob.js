import { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { formatIsoDateOnly } from '../utils/dates.js';

/**
 * Expires up to `batchSize` stale PENDING_PAYMENT bookings and restores daily_room_inventory.
 * Safe for concurrent workers via FOR UPDATE SKIP LOCKED.
 * @param {number} batchSize
 * @returns {Promise<number>} Number of expired bookings processed
 */
export async function expirePendingHoldsOnce(batchSize = 50) {
  return prisma.$transaction(async (tx) => {
    const expiredBookings = await tx.$queryRaw(Prisma.sql`
      SELECT id, user_id AS "userId", booking_reference AS "bookingReference",
             check_in AS "checkIn", check_out AS "checkOut"
      FROM bookings
      WHERE status = 'PENDING_PAYMENT'
        AND expires_at IS NOT NULL
        AND expires_at <= NOW()
      ORDER BY expires_at ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    `);

    if (expiredBookings.length === 0) {
      return 0;
    }

    for (const booking of expiredBookings) {
      const items = await tx.bookingItem.findMany({
        where: { bookingId: booking.id },
        orderBy: { roomTypeId: 'asc' }
      });

      const checkInStr = formatIsoDateOnly(new Date(booking.checkIn));
      const checkOutStr = formatIsoDateOnly(new Date(booking.checkOut));

      for (const item of items) {
        await tx.$queryRaw(Prisma.sql`
          SELECT id
          FROM daily_room_inventory
          WHERE room_type_id = ${item.roomTypeId}::uuid
            AND date >= ${checkInStr}::date
            AND date < ${checkOutStr}::date
          ORDER BY date ASC
          FOR UPDATE
        `);

        await tx.$executeRaw(Prisma.sql`
          UPDATE daily_room_inventory
          SET reserved_rooms = GREATEST(0, reserved_rooms - ${item.quantity}),
              updated_at = NOW()
          WHERE room_type_id = ${item.roomTypeId}::uuid
            AND date >= ${checkInStr}::date
            AND date < ${checkOutStr}::date
        `);
      }

      await tx.booking.update({
        where: { id: booking.id },
        data: { status: 'EXPIRED' }
      });

      await tx.notification.create({
        data: {
          userId: booking.userId,
          type: 'BOOKING_EXPIRED',
          title: 'Reservation Hold Expired',
          message: `Your unpaid reservation ${booking.bookingReference} expired and rooms were released.`,
          metadata: { bookingId: booking.id, bookingReference: booking.bookingReference }
        }
      });
    }

    return expiredBookings.length;
  });
}

export function startHoldExpirationJob() {
  let isRunning = false;

  const timer = setInterval(async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const count = await expirePendingHoldsOnce();
      if (count > 0) {
        logger.info({ expiredCount: count }, 'Expired stale booking holds');
      }
    } catch (err) {
      logger.error({ err }, 'Hold expiration sweeper tick failed');
    } finally {
      isRunning = false;
    }
  }, env.HOLD_SWEEPER_INTERVAL_MS);

  timer.unref();
  return () => clearInterval(timer);
}
