import { AppError } from '../../utils/AppError.js';
import { formatIsoDateOnly } from '../../utils/dates.js';
import { centsToDecimalString, toCents } from '../../utils/money.js';

/**
 * Evaluate per-night availability and pricing for a room type over [checkIn, checkOut).
 * Pure function shared across hotel search, availability check, and booking price preview.
 *
 * @param {object} params
 * @param {object} params.roomType - { id, totalRooms, basePrice, maxGuests, isActive }
 * @param {Date[]} params.nightDates - UTC midnight Dates for each night [checkIn, checkOut)
 * @param {Map<string, object>} params.inventoryByDate - keyed by YYYY-MM-DD
 * @param {number} params.requestedRooms
 * @param {number} params.requestedGuests
 */
export function evaluateRoomTypeAvailability({
  roomType,
  nightDates,
  inventoryByDate,
  requestedRooms = 1,
  requestedGuests = 1
}) {
  const capacityOk = roomType.maxGuests * requestedRooms >= requestedGuests;
  let minAvailableRooms = Number.POSITIVE_INFINITY;
  let singleRoomStayCents = 0;
  const nightlyBreakdown = [];

  for (const nightDate of nightDates) {
    const dateKey = formatIsoDateOnly(nightDate);
    const inv = inventoryByDate.get(dateKey);

    const totalRooms = inv ? inv.totalRooms : roomType.totalRooms;
    const reservedRooms = inv ? inv.reservedRooms : 0;
    const isClosed = inv ? inv.isClosed : false;
    const effectiveRate = inv?.priceOverride ?? roomType.basePrice;
    const rateCents = toCents(effectiveRate);

    const availableRooms = isClosed ? 0 : Math.max(0, totalRooms - reservedRooms);
    if (availableRooms < minAvailableRooms) {
      minAvailableRooms = availableRooms;
    }

    singleRoomStayCents += rateCents;
    nightlyBreakdown.push({
      date: dateKey,
      rate: centsToDecimalString(rateCents),
      availableRooms,
      isClosed
    });
  }

  if (nightDates.length === 0) {
    minAvailableRooms = roomType.totalRooms;
  }

  const totalAmountCents = singleRoomStayCents * requestedRooms;
  const avgNightlyCents =
    nightDates.length > 0 ? Math.round(singleRoomStayCents / nightDates.length) : toCents(roomType.basePrice);

  return {
    available: Boolean(roomType.isActive) && capacityOk && minAvailableRooms >= requestedRooms,
    capacityOk,
    minAvailableRooms,
    nights: nightDates.length,
    avgNightlyRate: centsToDecimalString(avgNightlyCents),
    singleRoomStayCents,
    totalAmountCents,
    totalAmount: centsToDecimalString(totalAmountCents),
    nightlyBreakdown
  };
}

/**
 * Shared ownership check for hotel managers and admins.
 * @param {{ managerId: string }} hotel
 * @param {{ id: string, role: string }} actor
 */
export function assertHotelAccess(hotel, actor) {
  if (!actor) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  if (actor.role === 'ADMIN') return;
  if (actor.role === 'HOTEL_MANAGER' && hotel.managerId === actor.id) return;
  throw new AppError(403, 'NOT_HOTEL_OWNER', 'You do not have permission to manage this hotel.');
}
