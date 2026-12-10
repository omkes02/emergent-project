import { z } from 'zod';

const uuidParam = z.string().uuid('Invalid UUID format.');

export const initiatePaymentSchema = {
  body: z
    .object({
      bookingId: uuidParam,
      method: z.enum(['SIMULATED_CARD', 'SIMULATED_UPI', 'SIMULATED_NETBANKING'])
    })
    .strict()
};

export const verifyPaymentSchema = {
  params: z.object({ paymentId: uuidParam }),
  body: z
    .object({
      outcome: z.enum(['SUCCESS', 'FAILED']).default('SUCCESS'),
      failureReason: z.string().trim().max(255).nullable().optional()
    })
    .strict()
    .default({ outcome: 'SUCCESS' })
};

export const paymentIdParamSchema = {
  params: z.object({ paymentId: uuidParam })
};
