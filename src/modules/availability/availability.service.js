import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import {
  formatIsoDateOnly,
  getTodayUtcDate,
  parseIsoDateOnly,
  validateStayDates
} from '../../utils/dates.js';
import { centsToDecimalString, toCents } from '../../utils/money.js';
import { assertHotelAccess, evaluateRoomTypeAvailability } from './availability.helper.js';
import { availabilityRepository } from './availability.repository.js';

export const availabilityService = {
  async checkAvailability(query) {
    const stay = validateStayDates(query.checkIn, query.checkOut);
    const roomType = await availabilityRepository.findRoomTypeWithHotel(query.roomTypeId);

    if (!roomType || !roomType.isActive || roomType.hotel.status !== 'ACTIVE') {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Active room type not found.');
    }

    const invRows = await availabilityRepository.findInventoryRange(
      roomType.id,
      stay.checkInDate,
      stay.checkOutDate
    );

    const inventoryByDate = new Map();
    for (const row of invRows) {
      inventoryByDate.set(formatIsoDateOnly(row.date), row);
    }

    const evalResult = evaluateRoomTypeAvailability({
      roomType,
      nightDates: stay.nightDates,
      inventoryByDate,
      requestedRooms: query.rooms,
      requestedGuests: query.guests
    });

    return {
      roomTypeId: roomType.id,
      hotelId: roomType.hotelId,
      available: evalResult.available,
      capacityOk: evalResult.capacityOk,
      minAvailableRooms: evalResult.minAvailableRooms,
      requestedRooms: query.rooms,
      requestedGuests: query.guests,
      nights: evalResult.nights,
      currency: env.DEFAULT_CURRENCY,
      nightlyBreakdown: evalResult.nightlyBreakdown,
      totalAmount: evalResult.totalAmount
    };
  },

  async upsertInventory(roomTypeId, actor, dto) {
    const roomType = await availabilityRepository.findRoomTypeWithHotel(roomTypeId);
    if (!roomType) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Room type not found.');
    }
    assertHotelAccess(roomType.hotel, actor);

    const start = parseIsoDateOnly(dto.startDate);
    const end = parseIsoDateOnly(dto.endDate);
    const today = getTodayUtcDate();

    if (start < today) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'startDate cannot be in the past.');
    }

    const msPerDay = 24 * 60 * 60 * 1000;
    const dayCount = Math.round((end.getTime() - start.getTime()) / msPerDay) + 1;
    if (dayCount < 1) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'endDate must be on or after startDate.');
    }
    if (dayCount > 90) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'Inventory update range cannot exceed 90 days.');
    }

    const dates = [];
    for (let i = 0; i < dayCount; i += 1) {
      dates.push(new Date(start.getTime() + i * msPerDay));
    }

    const priceOverride =
      dto.priceOverride === undefined
        ? undefined
        : dto.priceOverride === null
          ? null
          : centsToDecimalString(toCents(dto.priceOverride));

    const result = await availabilityRepository.upsertAndUpdateRange({
      roomTypeId,
      defaultTotalRooms: roomType.totalRooms,
      dates,
      totalRooms: dto.totalRooms,
      priceOverride,
      isClosed: dto.isClosed
    });

    if (result.conflict) {
      throw new AppError(
        409,
        'INVENTORY_BELOW_RESERVED',
        `Cannot set totalRooms below ${result.conflict.reservedRooms} already reserved on ${formatIsoDateOnly(new Date(result.conflict.date))}.`
      );
    }

    return result.updatedRows.map((row) => ({
      date: formatIsoDateOnly(row.date),
      totalRooms: row.totalRooms,
      reservedRooms: row.reservedRooms,
      availableRooms: row.isClosed ? 0 : Math.max(0, row.totalRooms - row.reservedRooms),
      priceOverride: row.priceOverride ? row.priceOverride.toString() : null,
      isClosed: row.isClosed
    }));
  }
};
