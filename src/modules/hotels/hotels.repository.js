import { prisma } from '../../config/db.js';

export const hotelsRepository = {
  listAmenities() {
    return prisma.amenity.findMany({
      orderBy: [{ category: 'asc' }, { name: 'asc' }]
    });
  },

  findAmenitiesByIds(ids) {
    return prisma.amenity.findMany({
      where: { id: { in: ids } }
    });
  },

  findUserById(id) {
    return prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true }
    });
  },

  findHotelBySlug(slug) {
    return prisma.hotel.findUnique({
      where: { slug },
      select: { id: true }
    });
  },

  findHotelById(id) {
    return prisma.hotel.findUnique({
      where: { id },
      include: {
        amenities: { include: { amenity: true } },
        roomTypes: {
          where: { isActive: true },
          orderBy: { basePrice: 'asc' }
        }
      }
    });
  },

  findHotelOwnership(id) {
    return prisma.hotel.findUnique({
      where: { id },
      select: { id: true, managerId: true, status: true, name: true }
    });
  },

  findActiveHotelsForSearch(where) {
    return prisma.hotel.findMany({
      where,
      include: {
        amenities: { include: { amenity: true } },
        roomTypes: {
          where: { isActive: true },
          orderBy: { basePrice: 'asc' }
        }
      },
      orderBy: [{ avgRating: 'desc' }, { createdAt: 'desc' }]
    });
  },

  findInventoryForRoomTypes(roomTypeIds, checkInDate, checkOutDate) {
    if (roomTypeIds.length === 0) return Promise.resolve([]);
    return prisma.dailyRoomInventory.findMany({
      where: {
        roomTypeId: { in: roomTypeIds },
        date: {
          gte: checkInDate,
          lt: checkOutDate
        }
      }
    });
  },

  createHotel(data, amenityIds) {
    return prisma.hotel.create({
      data: {
        ...data,
        amenities: amenityIds.length
          ? { create: amenityIds.map((amenityId) => ({ amenityId })) }
          : undefined
      },
      include: {
        amenities: { include: { amenity: true } }
      }
    });
  },

  updateHotel(hotelId, data, amenityIds) {
    return prisma.$transaction(async (tx) => {
      if (amenityIds !== undefined) {
        await tx.hotelAmenity.deleteMany({ where: { hotelId } });
        if (amenityIds.length > 0) {
          await tx.hotelAmenity.createMany({
            data: amenityIds.map((amenityId) => ({ hotelId, amenityId }))
          });
        }
      }

      return tx.hotel.update({
        where: { id: hotelId },
        data,
        include: {
          amenities: { include: { amenity: true } }
        }
      });
    });
  }
};
