import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');

export const listNotificationsSchema = {
  query: z.object({
    unreadOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10)
  })
};

export const notificationIdParamSchema = {
  params: z.object({ notificationId: uuidParam })
};
