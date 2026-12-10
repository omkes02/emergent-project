import { prisma } from '../../config/db.js';

export const adminRepository = {
  listUsers({ role, isActive, search, skip, limit }) {
    const where = {
      ...(role ? { role } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { fullName: { contains: search, mode: 'insensitive' } }
            ]
          }
        : {})
    };

    return prisma.$transaction([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          isActive: true,
          createdAt: true
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);
  },

  findUserById(userId) {
    return prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  },

  updateUser(userId, data) {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          isActive: true,
          updatedAt: true
        }
      });

      if (data.isActive === false) {
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() }
        });
      }

      return updated;
    });
  },

  listHotels({ status, city, managerId, skip, limit }) {
    const where = {
      ...(status ? { status } : {}),
      ...(city ? { city: { contains: city, mode: 'insensitive' } } : {}),
      ...(managerId ? { managerId } : {})
    };

    return prisma.$transaction([
      prisma.hotel.count({ where }),
      prisma.hotel.findMany({
        where,
        include: {
          manager: { select: { id: true, fullName: true, email: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);
  },

  findHotelById(hotelId) {
    return prisma.hotel.findUnique({
      where: { id: hotelId },
      select: { id: true, name: true, managerId: true, status: true }
    });
  },

  updateHotelStatus(hotelId, status, managerId, hotelName) {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.hotel.update({
        where: { id: hotelId },
        data: { status }
      });

      if (status === 'ACTIVE') {
        await tx.notification.create({
          data: {
            userId: managerId,
            type: 'HOTEL_APPROVED',
            title: 'Hotel Approved',
            message: `Your property "${hotelName}" has been approved and is now live.`,
            metadata: { hotelId }
          }
        });
      }

      return updated;
    });
  },

  listBookings({ status, hotelId, userId, skip, limit }) {
    const where = {
      ...(status ? { status } : {}),
      ...(hotelId ? { hotelId } : {}),
      ...(userId ? { userId } : {})
    };

    return prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        include: {
          hotel: { select: { id: true, name: true, city: true } },
          user: { select: { id: true, fullName: true, email: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);
  },

  listPayments({ status, method, skip, limit }) {
    const where = {
      ...(status ? { status } : {}),
      ...(method ? { method } : {})
    };

    return prisma.$transaction([
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where,
        include: {
          booking: { select: { id: true, bookingReference: true, hotelId: true } },
          user: { select: { id: true, fullName: true, email: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);
  },

  getPlatformAnalytics() {
    return prisma.$transaction([
      prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
      prisma.hotel.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.booking.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { totalAmount: true }
      }),
      prisma.payment.aggregate({
        where: { status: 'SUCCESS' },
        _sum: { amount: true },
        _count: { _all: true }
      }),
      prisma.payment.aggregate({
        where: { status: 'REFUNDED' },
        _sum: { refundedAmount: true },
        _count: { _all: true }
      })
    ]);
  }
};
