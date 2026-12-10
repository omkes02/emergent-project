import { AppError } from '../../utils/AppError.js';
import { formatIsoDateOnly } from '../../utils/dates.js';
import { centsToDecimalString, toCents } from '../../utils/money.js';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination.js';
import { adminRepository } from './admin.repository.js';

export const adminService = {
  async listUsers(query) {
    const { page, limit, skip } = parsePagination(query);
    const [totalItems, users] = await adminRepository.listUsers({ ...query, skip, limit });
    return {
      items: users,
      pagination: buildPaginationMeta({ page, limit, totalItems })
    };
  },

  async updateUser(targetUserId, actorId, dto) {
    if (targetUserId === actorId) {
      throw new AppError(
        400,
        'CANNOT_MODIFY_OWN_ADMIN_STATUS',
        'Administrators cannot modify their own role or active status.'
      );
    }

    const existing = await adminRepository.findUserById(targetUserId);
    if (!existing) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }

    return adminRepository.updateUser(targetUserId, dto);
  },

  async listHotels(query) {
    const { page, limit, skip } = parsePagination(query);
    const [totalItems, hotels] = await adminRepository.listHotels({ ...query, skip, limit });
    return {
      items: hotels.map((h) => ({
        ...h,
        avgRating: Number(h.avgRating)
      })),
      pagination: buildPaginationMeta({ page, limit, totalItems })
    };
  },

  async updateHotelStatus(hotelId, status) {
    const hotel = await adminRepository.findHotelById(hotelId);
    if (!hotel) {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }

    const updated = await adminRepository.updateHotelStatus(
      hotelId,
      status,
      hotel.managerId,
      hotel.name
    );
    return {
      id: updated.id,
      name: updated.name,
      status: updated.status
    };
  },

  async listBookings(query) {
    const { page, limit, skip } = parsePagination(query);
    const [totalItems, bookings] = await adminRepository.listBookings({ ...query, skip, limit });
    return {
      items: bookings.map((b) => ({
        id: b.id,
        bookingReference: b.bookingReference,
        status: b.status,
        checkIn: formatIsoDateOnly(b.checkIn),
        checkOut: formatIsoDateOnly(b.checkOut),
        totalAmount: b.totalAmount.toString(),
        currency: b.currency,
        hotel: b.hotel,
        user: b.user,
        createdAt: b.createdAt
      })),
      pagination: buildPaginationMeta({ page, limit, totalItems })
    };
  },

  async listPayments(query) {
    const { page, limit, skip } = parsePagination(query);
    const [totalItems, payments] = await adminRepository.listPayments({ ...query, skip, limit });
    return {
      items: payments.map((p) => ({
        id: p.id,
        bookingId: p.bookingId,
        bookingReference: p.booking.bookingReference,
        user: p.user,
        amount: p.amount.toString(),
        refundedAmount: p.refundedAmount.toString(),
        currency: p.currency,
        status: p.status,
        method: p.method,
        providerTxId: p.providerTxId,
        paidAt: p.paidAt,
        refundedAt: p.refundedAt,
        createdAt: p.createdAt
      })),
      pagination: buildPaginationMeta({ page, limit, totalItems })
    };
  },

  async getAnalytics() {
    const [usersByRole, hotelsByStatus, bookingsByStatus, successPayments, refundedPayments] =
      await adminRepository.getPlatformAnalytics();

    return {
      usersByRole: Object.fromEntries(usersByRole.map((r) => [r.role, r._count._all])),
      hotelsByStatus: Object.fromEntries(hotelsByStatus.map((h) => [h.status, h._count._all])),
      bookingsByStatus: Object.fromEntries(
        bookingsByStatus.map((b) => [
          b.status,
          {
            count: b._count._all,
            totalAmount: centsToDecimalString(toCents(b._sum.totalAmount ?? 0))
          }
        ])
      ),
      payments: {
        successfulCount: successPayments._count._all,
        grossConfirmedVolume: centsToDecimalString(toCents(successPayments._sum.amount ?? 0)),
        refundedCount: refundedPayments._count._all,
        refundedVolume: centsToDecimalString(toCents(refundedPayments._sum.refundedAmount ?? 0))
      }
    };
  }
};
