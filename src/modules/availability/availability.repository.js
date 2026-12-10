import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db.js';
import { formatIsoDateOnly } from '../../utils/dates.js';

export const availabilityRepository = {
  findRoomTypeWithHotel(roomTypeId) {
    return prisma.roomType.findUnique({
      where: { id: roomTypeId },
      include: {
        hotel: {
          select: { id: true, managerId: true, status: true, name: true }
        }
      }
    });
  },

  findInventoryRange(roomTypeId, startDate, endDateExclusive) {
    return prisma.dailyRoomInventory.findMany({
      where: {
        roomTypeId,
        date: {
          gte: startDate,
          lt: endDateExclusive
        }
      },
      orderBy: { date: 'asc' }
    });
  },

  /**
   * Ensure inventory rows exist for [startDate, endDateInclusive] and update them atomically
   * under row-level FOR UPDATE locks ordered by date ASC.
   */
  upsertAndUpdateRange({ roomTypeId, defaultTotalRooms, dates, totalRooms, priceOverride, isClosed }) {
    const startStr = formatIsoDateOnly(dates[0]);
    const endStr = formatIsoDateOnly(dates[dates.length - 1]);

    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO daily_room_inventory (id, room_type_id, date, total_rooms, reserved_rooms, updated_at)
        SELECT gen_random_uuid(), ${roomTypeId}::uuid, d::date, ${defaultTotalRooms}, 0, NOW()
        FROM generate_series(${startStr}::date, ${endStr}::date, INTERVAL '1 day') AS d
        ON CONFLICT (room_type_id, date) DO NOTHING
      `);

      const lockedRows = await tx.$queryRaw(Prisma.sql`
        SELECT id, date, total_rooms AS "totalRooms", reserved_rooms AS "reservedRooms"
        FROM daily_room_inventory
        WHERE room_type_id = ${roomTypeId}::uuid
          AND date >= ${startStr}::date
          AND date <= ${endStr}::date
        ORDER BY date ASC
        FOR UPDATE
      `);

      if (totalRooms !== undefined) {
        const conflict = lockedRows.find((row) => row.reservedRooms > totalRooms);
        if (conflict) {
          return { conflict };
        }
      }

      const updateData = {};
      if (totalRooms !== undefined) updateData.totalRooms = totalRooms;
      if (priceOverride !== undefined) updateData.priceOverride = priceOverride;
      if (isClosed !== undefined) updateData.isClosed = isClosed;

      await tx.dailyRoomInventory.updateMany({
        where: {
          roomTypeId,
          date: {
            gte: dates[0],
            lte: dates[dates.length - 1]
          }
        },
        data: updateData
      });

      const updatedRows = await tx.dailyRoomInventory.findMany({
        where: {
          roomTypeId,
          date: {
            gte: dates[0],
            lte: dates[dates.length - 1]
          }
        },
        orderBy: { date: 'asc' }
      });

      return { updatedRows };
    });
  }
};
