import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');

export const listRoomsSchema = {
  params: z.object({ hotelId: uuidParam })
};

export const createRoomTypeSchema = {
  params: z.object({ hotelId: uuidParam }),
  body: z
    .object({
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().min(5).max(3000),
      maxGuests: z.coerce.number().int().min(1).max(20),
      totalRooms: z.coerce.number().int().min(1).max(5000),
      basePrice: z.coerce.number().positive('basePrice must be greater than 0.').max(100000),
      bedType: z.string().trim().max(60).optional(),
      sizeSqm: z.coerce.number().int().positive().max(2000).optional(),
      amenities: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
      images: z.array(z.string().url()).max(20).default([])
    })
    .strict()
};

export const updateRoomTypeSchema = {
  params: z.object({ roomTypeId: uuidParam }),
  body: z
    .object({
      name: z.string().trim().min(2).max(120).optional(),
      description: z.string().trim().min(5).max(3000).optional(),
      maxGuests: z.coerce.number().int().min(1).max(20).optional(),
      totalRooms: z.coerce.number().int().min(1).max(5000).optional(),
      basePrice: z.coerce.number().positive().max(100000).optional(),
      bedType: z.string().trim().max(60).nullable().optional(),
      sizeSqm: z.coerce.number().int().positive().max(2000).nullable().optional(),
      amenities: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
      images: z.array(z.string().url()).max(20).optional()
    })
    .strict()
};

export const toggleRoomStatusSchema = {
  params: z.object({ roomTypeId: uuidParam }),
  body: z.object({ isActive: z.boolean() }).strict()
};
