import { AppError } from '../../utils/AppError.js';
import { formatIsoDateOnly, getTodayUtcDate, parseIsoDateOnly } from '../../utils/dates.js';
import { centsToDecimalString, toCents } from '../../utils/money.js';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination.js';
import { managerRepository } from './manager.repository.js';

export const managerService = {
  async listHotels(managerId) {
    const hotels = await managerRepository.findHotelsByManager(managerId);
    return hotels.map((h) => ({
      id: h.id,
      name: h.name,
      slug: h.slug,
      city: h.city,
      country: h.country,
      status: h.status,
      starRating: h.starRating,
      avgRating: Number(h.avgRating),
      reviewCount: h.reviewCount,
      roomTypes: h.roomTypes.map((rt) => ({
        ...rt,
        basePrice: rt.basePrice.toString()
      }))
    }));
  },

  async listBookings(managerId, query) {
    const fromDate = query.fromDate ? parseIsoDateOnly(query.fromDate) : undefined;
    const toDate = query.toDate ? parseIsoDateOnly(query.toDate) : undefined;
    if (fromDate && toDate && fromDate > toDate) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'fromDate must be on or before toDate.');
    }
    const { page, limit, skip } = parsePagination(query);

    const [totalItems, rows] = await managerRepository.findBookingsForManager(managerId, {
      hotelId: query.hotelId,
      status: query.status,
      fromDate,
      toDate,
      skip,
      limit
    });

    const items = rows.map((b) => ({
      id: b.id,
      bookingReference: b.bookingReference,
      status: b.status,
      checkIn: formatIsoDateOnly(b.checkIn),
      checkOut: formatIsoDateOnly(b.checkOut),
      nights: b.nights,
      guestsCount: b.guestsCount,
      totalAmount: b.totalAmount.toString(),
      currency: b.currency,
      hotel: b.hotel,
      guest: b.user,
      items: b.items.map((i) => ({
        roomTypeId: i.roomTypeId,
        roomTypeName: i.roomType.name,
        quantity: i.quantity
      })),
      createdAt: b.createdAt
    }));

    return {
      items,
      pagination: buildPaginationMeta({ page, limit, totalItems })
    };
  },

  async updateBookingStatus(bookingId, managerId, status) {
    const booking = await managerRepository.findBookingForManagerUpdate(bookingId);
    if (!booking) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }
    if (booking.hotel.managerId !== managerId) {
      throw new AppError(403, 'NOT_HOTEL_OWNER', 'You do not manage the hotel for this booking.');
    }
    if (booking.status !== 'CONFIRMED') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Only CONFIRMED bookings can be marked COMPLETED (current: ${booking.status}).`
      );
    }

    const today = getTodayUtcDate();
    if (booking.checkIn > today) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Cannot mark a booking COMPLETED before its check-in date.'
      );
    }

    const updated = await managerRepository.markBookingCompleted(bookingId);
    return {
      id: updated.id,
      bookingReference: updated.bookingReference,
      status: updated.status
    };
  },

  async getAnalytics(managerId, query) {
    const fromDate = query.fromDate ? parseIsoDateOnly(query.fromDate) : undefined;
    const toDate = query.toDate ? parseIsoDateOnly(query.toDate) : undefined;
    if (fromDate && toDate && fromDate > toDate) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'fromDate must be on or before toDate.');
    }

    const { hotels, bookings, inventoryAgg } = await managerRepository.getAnalyticsData(managerId, {
      hotelId: query.hotelId,
      fromDate,
      toDate
    });

    let totalBookings = 0;
    let confirmedAndCompletedCount = 0;
    let cancelledCount = 0;
    let confirmedRevenueCents = 0;

    for (const row of bookings) {
      totalBookings += row._count._all;
      if (row.status === 'CONFIRMED' || row.status === 'COMPLETED') {
        confirmedAndCompletedCount += row._count._all;
        confirmedRevenueCents += toCents(row._sum.totalAmount ?? 0);
      } else if (row.status === 'CANCELLED') {
        cancelledCount += row._count._all;
      }
    }

    const cancellationRatePercent =
      totalBookings > 0 ? Number(((cancelledCount / totalBookings) * 100).toFixed(2)) : 0;
    const occupancyPercent =
      inventoryAgg.totalCapacity > 0
        ? Number(((inventoryAgg.totalReserved / inventoryAgg.totalCapacity) * 100).toFixed(2))
        : 0;

    return {
      managedHotelsCount: hotels.length,
      totalBookings,
      confirmedAndCompletedCount,
      cancelledCount,
      cancellationRatePercent,
      confirmedRevenue: centsToDecimalString(confirmedRevenueCents),
      occupancyPercent
    };
  }
};
