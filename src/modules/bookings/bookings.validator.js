import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.');

export const createBookingSchema = {
  body: z
    .object({
      hotelId: uuidParam,
      roomTypeId: uuidParam,
      checkIn: dateStr,
      checkOut: dateStr,
      quantity: z.coerce.number().int().min(1).max(20),
      guestsCount: z.coerce.number().int().min(1).max(100),
      specialRequests: z.string().trim().max(1000).optional()
    })
    .strict()
};

export const listBookingsSchema = {
  query: z.object({
    status: z.enum(['PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'COMPLETED']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const bookingIdParamSchema = {
  params: z.object({ bookingId: uuidParam })
};

export const cancelBookingSchema = {
  params: z.object({ bookingId: uuidParam }),
  body: z
    .object({
      reason: z.string().trim().min(2).max(500).optional()
    })
    .strict()
    .default({})
};
