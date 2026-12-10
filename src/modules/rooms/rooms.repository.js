import { prisma } from '../../config/db.js';
import { getTodayUtcDate } from '../../utils/dates.js';

export const roomsRepository = {
  findHotelById(hotelId) {
    return prisma.hotel.findUnique({
      where: { id: hotelId },
      select: { id: true, managerId: true, status: true }
    });
  },

  listActiveByHotel(hotelId) {
    return prisma.roomType.findMany({
      where: { hotelId, isActive: true },
      orderBy: { basePrice: 'asc' }
    });
  },

  findByIdWithHotel(roomTypeId) {
    return prisma.roomType.findUnique({
      where: { id: roomTypeId },
      include: {
        hotel: {
          select: { id: true, managerId: true, status: true }
        }
      }
    });
  },

  findDuplicateName(hotelId, name, excludeId = null) {
    return prisma.roomType.findFirst({
      where: {
        hotelId,
        name: { equals: name, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {})
      },
      select: { id: true }
    });
  },

  create(data) {
    return prisma.roomType.create({ data });
  },

  updateWithInventoryCheck(roomTypeId, oldTotalRooms, dto) {
    const today = getTodayUtcDate();

    return prisma.$transaction(async (tx) => {
      if (dto.totalRooms !== undefined) {
        const conflict = await tx.dailyRoomInventory.findFirst({
          where: {
            roomTypeId,
            date: { gte: today },
            reservedRooms: { gt: dto.totalRooms }
          },
          orderBy: { date: 'asc' }
        });

        if (conflict) {
          return { conflict };
        }

        // Sync future inventory rows that followed the room type default or exceed new totalRooms
        await tx.dailyRoomInventory.updateMany({
          where: {
            roomTypeId,
            date: { gte: today },
            OR: [
              { totalRooms: oldTotalRooms },
              { totalRooms: { gt: dto.totalRooms } }
            ]
          },
          data: { totalRooms: dto.totalRooms }
        });
      }

      const updated = await tx.roomType.update({
        where: { id: roomTypeId },
        data: dto
      });

      return { updated };
    });
  },

  updateStatus(roomTypeId, isActive) {
    return prisma.roomType.update({
      where: { id: roomTypeId },
      data: { isActive }
    });
  }
};
