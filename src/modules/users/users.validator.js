import { z } from 'zod';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password cannot exceed 128 characters.')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter.')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter.')
  .regex(/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/, 'Password must include at least one number or symbol.');

export const updateProfileSchema = {
  body: z
    .object({
      fullName: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().min(7).max(20).nullable().optional()
    })
    .strict()
    .refine((data) => data.fullName !== undefined || data.phone !== undefined, {
      message: 'At least one field (fullName or phone) must be provided.'
    })
};

export const changePasswordSchema = {
  body: z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: passwordSchema
    })
    .strict()
    .refine((data) => data.currentPassword !== data.newPassword, {
      message: 'New password must differ from current password.',
      path: ['newPassword']
    })
};
