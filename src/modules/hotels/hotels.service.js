import crypto from 'node:crypto';
import { AppError } from '../../utils/AppError.js';
import { formatIsoDateOnly, validateStayDates } from '../../utils/dates.js';
import { centsToDecimalString, toCents } from '../../utils/money.js';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination.js';
import { assertHotelAccess, evaluateRoomTypeAvailability } from '../availability/availability.helper.js';
import { hotelsRepository } from './hotels.repository.js';

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
}

async function generateUniqueSlug(name, city) {
  const base = slugify(`${name}-${city}`) || 'hotel';
  const existing = await hotelsRepository.findHotelBySlug(base);
  if (!existing) return base;
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

function buildInventoryLookup(inventoryRows) {
  const byRoomType = new Map();
  for (const row of inventoryRows) {
    let dateMap = byRoomType.get(row.roomTypeId);
    if (!dateMap) {
      dateMap = new Map();
      byRoomType.set(row.roomTypeId, dateMap);
    }
    dateMap.set(formatIsoDateOnly(row.date), row);
  }
  return byRoomType;
}

function formatHotelSummary(hotel, startingNightlyPrice) {
  return {
    id: hotel.id,
    name: hotel.name,
    slug: hotel.slug,
    city: hotel.city,
    state: hotel.state,
    country: hotel.country,
    starRating: hotel.starRating,
    avgRating: Number(hotel.avgRating),
    reviewCount: hotel.reviewCount,
    status: hotel.status,
    startingNightlyPrice,
    amenities: hotel.amenities.map((ha) => ({
      slug: ha.amenity.slug,
      name: ha.amenity.name
    })),
    thumbnailUrl: Array.isArray(hotel.images) && hotel.images.length > 0 ? hotel.images[0] : null
  };
}

export const hotelsService = {
  listAmenities() {
    return hotelsRepository.listAmenities();
  },

  async searchHotels(query) {
    if ((query.checkIn && !query.checkOut) || (!query.checkIn && query.checkOut)) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'Both checkIn and checkOut must be provided together.');
    }

    if (query.minPrice !== undefined && query.maxPrice !== undefined && query.minPrice > query.maxPrice) {
      throw new AppError(400, 'VALIDATION_ERROR', 'minPrice cannot exceed maxPrice.');
    }

    const stay =
      query.checkIn && query.checkOut ? validateStayDates(query.checkIn, query.checkOut) : null;

    const where = { status: 'ACTIVE' };
    if (query.city) {
      where.city = { contains: query.city, mode: 'insensitive' };
    }
    if (query.minRating !== undefined) {
      where.avgRating = { gte: query.minRating };
    }
    if (query.starRating) {
      const stars = query.starRating
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5);
      if (stars.length > 0) {
        where.starRating = { in: stars };
      }
    }

    const amenitySlugs = query.amenities
      ? query.amenities
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : [];

    if (amenitySlugs.length > 0) {
      where.AND = amenitySlugs.map((slug) => ({
        amenities: { some: { amenity: { slug } } }
      }));
    }

    const candidateHotels = await hotelsRepository.findActiveHotelsForSearch(where);

    let inventoryLookup = new Map();
    if (stay && candidateHotels.length > 0) {
      const allRoomTypeIds = candidateHotels.flatMap((h) => h.roomTypes.map((r) => r.id));
      const invRows = await hotelsRepository.findInventoryForRoomTypes(
        allRoomTypeIds,
        stay.checkInDate,
        stay.checkOutDate
      );
      inventoryLookup = buildInventoryLookup(invRows);
    }

    const minPriceCents = query.minPrice !== undefined ? toCents(query.minPrice) : null;
    const maxPriceCents = query.maxPrice !== undefined ? toCents(query.maxPrice) : null;

    const matched = [];
    for (const hotel of candidateHotels) {
      let bestPriceCents = Number.POSITIVE_INFINITY;

      for (const roomType of hotel.roomTypes) {
        if (roomType.maxGuests * query.rooms < query.guests) continue;

        let effectiveNightlyCents;
        if (stay) {
          const roomInv = inventoryLookup.get(roomType.id) ?? new Map();
          const evalResult = evaluateRoomTypeAvailability({
            roomType,
            nightDates: stay.nightDates,
            inventoryByDate: roomInv,
            requestedRooms: query.rooms,
            requestedGuests: query.guests
          });
          if (!evalResult.available) continue;
          effectiveNightlyCents = toCents(evalResult.avgNightlyRate);
        } else {
          if (roomType.totalRooms < query.rooms) continue;
          effectiveNightlyCents = toCents(roomType.basePrice);
        }

        if (minPriceCents !== null && effectiveNightlyCents < minPriceCents) continue;
        if (maxPriceCents !== null && effectiveNightlyCents > maxPriceCents) continue;

        if (effectiveNightlyCents < bestPriceCents) {
          bestPriceCents = effectiveNightlyCents;
        }
      }

      if (bestPriceCents < Number.POSITIVE_INFINITY) {
        matched.push({
          hotel,
          bestPriceCents,
          dto: formatHotelSummary(hotel, centsToDecimalString(bestPriceCents))
        });
      }
    }

    matched.sort((a, b) => {
      switch (query.sortBy) {
        case 'price_asc':
          return a.bestPriceCents - b.bestPriceCents;
        case 'price_desc':
          return b.bestPriceCents - a.bestPriceCents;
        case 'newest':
          return b.hotel.createdAt.getTime() - a.hotel.createdAt.getTime();
        case 'rating_desc':
        default:
          return Number(b.hotel.avgRating) - Number(a.hotel.avgRating);
      }
    });

    const { page, limit, skip } = parsePagination(query);
    const paged = matched.slice(skip, skip + limit).map((item) => item.dto);

    return {
      items: paged,
      pagination: buildPaginationMeta({ page, limit, totalItems: matched.length })
    };
  },

  async getHotelDetails(hotelId, query, actor = null) {
    if ((query.checkIn && !query.checkOut) || (!query.checkIn && query.checkOut)) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'Both checkIn and checkOut must be provided together.');
    }

    const hotel = await hotelsRepository.findHotelById(hotelId);
    if (!hotel) {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }

    const canViewNonActive =
      actor && (actor.role === 'ADMIN' || (actor.role === 'HOTEL_MANAGER' && hotel.managerId === actor.id));
    if (hotel.status !== 'ACTIVE' && !canViewNonActive) {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }

    const stay =
      query.checkIn && query.checkOut ? validateStayDates(query.checkIn, query.checkOut) : null;

    let inventoryLookup = new Map();
    if (stay && hotel.roomTypes.length > 0) {
      const invRows = await hotelsRepository.findInventoryForRoomTypes(
        hotel.roomTypes.map((r) => r.id),
        stay.checkInDate,
        stay.checkOutDate
      );
      inventoryLookup = buildInventoryLookup(invRows);
    }

    const roomTypes = hotel.roomTypes.map((rt) => {
      const base = {
        id: rt.id,
        name: rt.name,
        description: rt.description,
        maxGuests: rt.maxGuests,
        totalRooms: rt.totalRooms,
        basePrice: rt.basePrice.toString(),
        bedType: rt.bedType,
        sizeSqm: rt.sizeSqm,
        amenities: rt.amenities,
        images: rt.images
      };

      if (!stay) return base;

      const evalResult = evaluateRoomTypeAvailability({
        roomType: rt,
        nightDates: stay.nightDates,
        inventoryByDate: inventoryLookup.get(rt.id) ?? new Map(),
        requestedRooms: query.rooms,
        requestedGuests: query.guests
      });

      return {
        ...base,
        availability: {
          available: evalResult.available,
          minAvailableRooms: evalResult.minAvailableRooms,
          nights: evalResult.nights,
          avgNightlyRate: evalResult.avgNightlyRate,
          totalAmount: evalResult.totalAmount
        }
      };
    });

    return {
      id: hotel.id,
      managerId: hotel.managerId,
      name: hotel.name,
      slug: hotel.slug,
      description: hotel.description,
      addressLine: hotel.addressLine,
      city: hotel.city,
      state: hotel.state,
      country: hotel.country,
      postalCode: hotel.postalCode,
      latitude: hotel.latitude ? Number(hotel.latitude) : null,
      longitude: hotel.longitude ? Number(hotel.longitude) : null,
      starRating: hotel.starRating,
      avgRating: Number(hotel.avgRating),
      reviewCount: hotel.reviewCount,
      status: hotel.status,
      images: hotel.images,
      checkInTime: hotel.checkInTime,
      checkOutTime: hotel.checkOutTime,
      amenities: hotel.amenities.map((ha) => ({
        id: ha.amenity.id,
        name: ha.amenity.name,
        slug: ha.amenity.slug,
        category: ha.amenity.category,
        icon: ha.amenity.icon
      })),
      roomTypes
    };
  },

  async createHotel(actor, dto) {
    let targetManagerId = actor.id;
    let initialStatus = 'PENDING_APPROVAL';

    if (actor.role === 'ADMIN') {
      if (dto.managerId) {
        const manager = await hotelsRepository.findUserById(dto.managerId);
        if (!manager || manager.role !== 'HOTEL_MANAGER' || !manager.isActive) {
          throw new AppError(400, 'INVALID_MANAGER', 'Specified managerId must belong to an active HOTEL_MANAGER.');
        }
        targetManagerId = manager.id;
      }
      initialStatus = dto.status ?? 'ACTIVE';
    } else if (dto.managerId || dto.status) {
      throw new AppError(403, 'FORBIDDEN', 'Only administrators can set managerId or initial status.');
    }

    const uniqueAmenityIds = [...new Set(dto.amenityIds)];
    if (uniqueAmenityIds.length > 0) {
      const found = await hotelsRepository.findAmenitiesByIds(uniqueAmenityIds);
      if (found.length !== uniqueAmenityIds.length) {
        throw new AppError(404, 'AMENITY_NOT_FOUND', 'One or more amenityIds do not exist.');
      }
    }

    const slug = await generateUniqueSlug(dto.name, dto.city);

    const created = await hotelsRepository.createHotel(
      {
        managerId: targetManagerId,
        name: dto.name,
        slug,
        description: dto.description,
        addressLine: dto.addressLine,
        city: dto.city,
        state: dto.state ?? null,
        country: dto.country,
        postalCode: dto.postalCode ?? null,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        starRating: dto.starRating,
        status: initialStatus,
        images: dto.images,
        checkInTime: dto.checkInTime,
        checkOutTime: dto.checkOutTime
      },
      uniqueAmenityIds
    );

    return {
      ...created,
      avgRating: Number(created.avgRating),
      amenities: created.amenities.map((ha) => ha.amenity)
    };
  },

  async updateHotel(hotelId, actor, dto) {
    const existing = await hotelsRepository.findHotelOwnership(hotelId);
    if (!existing) {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }
    assertHotelAccess(existing, actor);

    let amenityIds;
    if (dto.amenityIds !== undefined) {
      amenityIds = [...new Set(dto.amenityIds)];
      if (amenityIds.length > 0) {
        const found = await hotelsRepository.findAmenitiesByIds(amenityIds);
        if (found.length !== amenityIds.length) {
          throw new AppError(404, 'AMENITY_NOT_FOUND', 'One or more amenityIds do not exist.');
        }
      }
    }

    const { amenityIds: _omit, ...hotelFields } = dto;
    const updated = await hotelsRepository.updateHotel(hotelId, hotelFields, amenityIds);
    return {
      ...updated,
      avgRating: Number(updated.avgRating),
      amenities: updated.amenities.map((ha) => ha.amenity)
    };
  }
};
