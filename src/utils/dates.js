import { AppError } from './AppError.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse a YYYY-MM-DD calendar date into a UTC midnight Date object.
 * Rejects impossible calendar dates such as 2026-02-30.
 * @param {string} dateStr
 * @returns {Date}
 */
export function parseIsoDateOnly(dateStr) {
  if (typeof dateStr !== 'string' || !DATE_REGEX.test(dateStr)) {
    throw new AppError(400, 'INVALID_DATE_RANGE', `Invalid date format "${dateStr}". Expected YYYY-MM-DD.`);
  }

  const [year, month, day] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    throw new AppError(400, 'INVALID_DATE_RANGE', `Calendar date "${dateStr}" does not exist.`);
  }

  return utcDate;
}

/**
 * Format a Date object as YYYY-MM-DD in UTC.
 * @param {Date} date
 * @returns {string}
 */
export function formatIsoDateOnly(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Get today's UTC midnight Date.
 * @returns {Date}
 */
export function getTodayUtcDate() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Validate [checkIn, checkOut) stay dates and return { checkInDate, checkOutDate, nights, nightDates }.
 * @param {string} checkInStr
 * @param {string} checkOutStr
 * @param {{ allowPastCheckIn?: boolean, maxNights?: number }} options
 */
export function validateStayDates(checkInStr, checkOutStr, options = {}) {
  const { allowPastCheckIn = false, maxNights = 30 } = options;
  const checkInDate = parseIsoDateOnly(checkInStr);
  const checkOutDate = parseIsoDateOnly(checkOutStr);

  if (!allowPastCheckIn) {
    const today = getTodayUtcDate();
    if (checkInDate < today) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'checkIn cannot be in the past.');
    }
  }

  const msPerDay = 24 * 60 * 60 * 1000;
  const nights = Math.round((checkOutDate.getTime() - checkInDate.getTime()) / msPerDay);

  if (nights < 1) {
    throw new AppError(400, 'INVALID_DATE_RANGE', 'checkOut must be strictly after checkIn.');
  }

  if (nights > maxNights) {
    throw new AppError(
      400,
      'INVALID_DATE_RANGE',
      `Stay duration cannot exceed ${maxNights} nights per booking.`
    );
  }

  const nightDates = [];
  for (let i = 0; i < nights; i += 1) {
    nightDates.push(new Date(checkInDate.getTime() + i * msPerDay));
  }

  return { checkInDate, checkOutDate, nights, nightDates };
}
