import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.');
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:mm format.');

export const hotelIdParamSchema = {
  params: z.object({
    hotelId: uuidParam
  })
};

export const searchHotelsSchema = {
  query: z.object({
    city: z.string().trim().min(1).max(100).optional(),
    checkIn: dateStr.optional(),
    checkOut: dateStr.optional(),
    guests: z.coerce.number().int().min(1).max(50).default(1),
    rooms: z.coerce.number().int().min(1).max(20).default(1),
    minPrice: z.coerce.number().min(0).optional(),
    maxPrice: z.coerce.number().min(0).optional(),
    minRating: z.coerce.number().min(0).max(5).optional(),
    starRating: z.string().trim().optional(),
    amenities: z.string().trim().optional(),
    sortBy: z.enum(['price_asc', 'price_desc', 'rating_desc', 'newest']).default('rating_desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const getHotelDetailsSchema = {
  params: z.object({
    hotelId: uuidParam
  }),
  query: z.object({
    checkIn: dateStr.optional(),
    checkOut: dateStr.optional(),
    guests: z.coerce.number().int().min(1).max(50).default(1),
    rooms: z.coerce.number().int().min(1).max(20).default(1)
  })
};

export const createHotelSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(160),
      description: z.string().trim().min(10).max(5000),
      addressLine: z.string().trim().min(3).max(255),
      city: z.string().trim().min(2).max(100),
      state: z.string().trim().max(100).optional(),
      country: z.string().trim().min(2).max(100),
      postalCode: z.string().trim().max(20).optional(),
      latitude: z.coerce.number().min(-90).max(90).optional(),
      longitude: z.coerce.number().min(-180).max(180).optional(),
      starRating: z.coerce.number().int().min(1).max(5).default(3),
      images: z.array(z.string().url()).max(20).default([]),
      checkInTime: timeStr.default('14:00'),
      checkOutTime: timeStr.default('11:00'),
      amenityIds: z.array(uuidParam).max(30).default([]),
      managerId: uuidParam.optional(),
      status: z.enum(['PENDING_APPROVAL', 'ACTIVE']).optional()
    })
    .strict()
};

export const updateHotelSchema = {
  params: z.object({
    hotelId: uuidParam
  }),
  body: z
    .object({
      name: z.string().trim().min(2).max(160).optional(),
      description: z.string().trim().min(10).max(5000).optional(),
      addressLine: z.string().trim().min(3).max(255).optional(),
      city: z.string().trim().min(2).max(100).optional(),
      state: z.string().trim().max(100).nullable().optional(),
      country: z.string().trim().min(2).max(100).optional(),
      postalCode: z.string().trim().max(20).nullable().optional(),
      latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
      longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
      starRating: z.coerce.number().int().min(1).max(5).optional(),
      images: z.array(z.string().url()).max(20).optional(),
      checkInTime: timeStr.optional(),
      checkOutTime: timeStr.optional(),
      amenityIds: z.array(uuidParam).max(30).optional()
    })
    .strict()
};
