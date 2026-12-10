import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');

export const listHotelReviewsSchema = {
  params: z.object({ hotelId: uuidParam }),
  query: z.object({
    sortBy: z.enum(['newest', 'rating_desc']).default('newest'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const createReviewSchema = {
  params: z.object({ bookingId: uuidParam }),
  body: z
    .object({
      rating: z.coerce.number().int().min(1).max(5),
      title: z.string().trim().min(2).max(120).optional(),
      comment: z.string().trim().min(5).max(2000).optional()
    })
    .strict()
};

export const reviewIdParamSchema = {
  params: z.object({ reviewId: uuidParam })
};
