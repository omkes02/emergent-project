import { z } from 'zod';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password cannot exceed 128 characters.')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter.')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter.')
  .regex(/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/, 'Password must include at least one number or symbol.');

export const registerSchema = {
  body: z
    .object({
      email: z.string().trim().email('Valid email address is required.').max(255).toLowerCase(),
      password: passwordSchema,
      fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
      phone: z.string().trim().min(7).max(20).optional()
    })
    .strict()
};

export const loginSchema = {
  body: z
    .object({
      email: z.string().trim().email('Valid email address is required.').max(255).toLowerCase(),
      password: z.string().min(1, 'Password is required.').max(128)
    })
    .strict()
};
