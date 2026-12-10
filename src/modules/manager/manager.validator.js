import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.');

export const managerBookingsQuerySchema = {
  query: z.object({
    hotelId: uuidParam.optional(),
    status: z.enum(['PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'COMPLETED']).optional(),
    fromDate: dateStr.optional(),
    toDate: dateStr.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const managerUpdateBookingStatusSchema = {
  params: z.object({ bookingId: uuidParam }),
  body: z
    .object({
      status: z.enum(['COMPLETED'])
    })
    .strict()
};

export const managerAnalyticsQuerySchema = {
  query: z.object({
    hotelId: uuidParam.optional(),
    fromDate: dateStr.optional(),
    toDate: dateStr.optional()
  })
};
