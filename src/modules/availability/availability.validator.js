import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.');

export const checkAvailabilitySchema = {
  query: z.object({
    roomTypeId: uuidParam,
    checkIn: dateStr,
    checkOut: dateStr,
    rooms: z.coerce.number().int().min(1).max(20).default(1),
    guests: z.coerce.number().int().min(1).max(50).default(1)
  })
};

export const upsertInventorySchema = {
  params: z.object({
    roomTypeId: uuidParam
  }),
  body: z
    .object({
      startDate: dateStr,
      endDate: dateStr,
      totalRooms: z.coerce.number().int().min(0).max(5000).optional(),
      priceOverride: z.coerce.number().positive().max(100000).nullable().optional(),
      isClosed: z.boolean().optional()
    })
    .strict()
    .refine(
      (b) => b.totalRooms !== undefined || b.priceOverride !== undefined || b.isClosed !== undefined,
      { message: 'At least one of totalRooms, priceOverride, or isClosed must be provided.' }
    )
};
