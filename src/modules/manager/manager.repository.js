import { prisma } from '../../config/db.js';

export const managerRepository = {
  findHotelsByManager(managerId) {
    return prisma.hotel.findMany({
      where: { managerId },
      include: {
        roomTypes: {
          select: { id: true, name: true, totalRooms: true, basePrice: true, isActive: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  },

  findBookingsForManager(managerId, { hotelId, status, fromDate, toDate, skip, limit }) {
    const where = {
      hotel: { managerId },
      ...(hotelId ? { hotelId } : {}),
      ...(status ? { status } : {}),
      ...(fromDate || toDate
        ? {
            checkIn: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {})
            }
          }
        : {})
    };

    return prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        include: {
          hotel: { select: { id: true, name: true, city: true } },
          user: { select: { id: true, fullName: true, email: true } },
          items: { include: { roomType: { select: { id: true, name: true } } } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);
  },

  findBookingForManagerUpdate(bookingId) {
    return prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        hotel: { select: { id: true, managerId: true, name: true } }
      }
    });
  },

  markBookingCompleted(bookingId) {
    return prisma.booking.update({
      where: { id: bookingId },
      data: { status: 'COMPLETED' }
    });
  },

  async getAnalyticsData(managerId, { hotelId, fromDate, toDate }) {
    const hotelWhere = {
      managerId,
      ...(hotelId ? { id: hotelId } : {})
    };

    const hotels = await prisma.hotel.findMany({
      where: hotelWhere,
      include: {
        roomTypes: { where: { isActive: true }, select: { id: true, totalRooms: true } }
      }
    });

    const hotelIds = hotels.map((h) => h.id);
    if (hotelIds.length === 0) {
      return { hotels: [], bookings: [], inventoryAgg: { totalReserved: 0, totalCapacity: 0 } };
    }

    const bookingWhere = {
      hotelId: { in: hotelIds },
      ...(fromDate || toDate
        ? {
            checkIn: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {})
            }
          }
        : {})
    };

    const bookings = await prisma.booking.groupBy({
      by: ['status'],
      where: bookingWhere,
      _count: { _all: true },
      _sum: { totalAmount: true }
    });

    const roomTypeIds = hotels.flatMap((h) => h.roomTypes.map((r) => r.id));
    const inventoryWhere = {
      roomTypeId: { in: roomTypeIds },
      ...(fromDate || toDate
        ? {
            date: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {})
            }
          }
        : {})
    };

    const invSum =
      roomTypeIds.length > 0
        ? await prisma.dailyRoomInventory.aggregate({
            where: inventoryWhere,
            _sum: { reservedRooms: true, totalRooms: true }
          })
        : { _sum: { reservedRooms: 0, totalRooms: 0 } };

    return {
      hotels,
      bookings,
      inventoryAgg: {
        totalReserved: invSum._sum.reservedRooms ?? 0,
        totalCapacity: invSum._sum.totalRooms ?? 0
      }
    };
  }
};
