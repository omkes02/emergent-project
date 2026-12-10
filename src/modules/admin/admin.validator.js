import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');

export const adminListUsersSchema = {
  query: z.object({
    role: z.enum(['CUSTOMER', 'HOTEL_MANAGER', 'ADMIN']).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const adminUpdateUserSchema = {
  params: z.object({ userId: uuidParam }),
  body: z
    .object({
      role: z.enum(['CUSTOMER', 'HOTEL_MANAGER', 'ADMIN']).optional(),
      isActive: z.boolean().optional()
    })
    .strict()
    .refine((b) => b.role !== undefined || b.isActive !== undefined, {
      message: 'At least one of role or isActive must be provided.'
    })
};

export const adminListHotelsSchema = {
  query: z.object({
    status: z.enum(['PENDING_APPROVAL', 'ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
    city: z.string().trim().max(100).optional(),
    managerId: uuidParam.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const adminUpdateHotelStatusSchema = {
  params: z.object({ hotelId: uuidParam }),
  body: z
    .object({
      status: z.enum(['PENDING_APPROVAL', 'ACTIVE', 'INACTIVE', 'SUSPENDED'])
    })
    .strict()
};

export const adminListBookingsSchema = {
  query: z.object({
    status: z.enum(['PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'COMPLETED']).optional(),
    hotelId: uuidParam.optional(),
    userId: uuidParam.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const adminListPaymentsSchema = {
  query: z.object({
    status: z.enum(['PENDING', 'SUCCESS', 'FAILED', 'REFUNDED']).optional(),
    method: z.enum(['SIMULATED_CARD', 'SIMULATED_UPI', 'SIMULATED_NETBANKING']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};
