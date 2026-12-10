import { z } from 'zod';

const email = z.string().trim().toLowerCase().email().max(200);
/** bcrypt only reads the first 72 BYTES — longer passwords would silently be truncated, so refuse them. */
export const password = z
  .string()
  .min(8, 'At least 8 characters')
  .refine((s) => Buffer.byteLength(s) <= 72, 'At most 72 characters');

export const registerSchema = z.object({
  role: z.enum(['SUB_ADMIN', 'USER']),
  name: z.string().trim().min(2).max(120),
  email,
  password,
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  businessName: z.string().trim().max(160).optional(), // sub-admin
  subAdminCode: z.string().trim().toUpperCase().max(12).optional(), // user: link to a sub-admin
  requestedPlan: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
});
export type RegisterDto = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(200),
  app: z.enum(['superadmin', 'subadmin', 'mobile']),
});
export type LoginDto = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(10).max(200) });
export const logoutSchema = z.object({ refreshToken: z.string().max(200).optional() });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: password });
