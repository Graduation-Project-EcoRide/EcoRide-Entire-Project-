import { z } from 'zod';
import { t } from '../../i18n/en';

/**
 * The backend's password rule (`password` in code/backend/src/lib/validate.js): 8 to 64 characters, at least one letter and one digit.
 * The server is the judge; this only tells the admin before the request. A test compares it with the backend's own rule.
 */
export const newPasswordSchema = z
  .string()
  .min(8, 'The password needs at least 8 characters')
  .max(64, 'The password can have at most 64 characters')
  .regex(/[A-Za-z]/, 'The password needs at least one letter')
  .regex(/\d/, 'The password needs at least one digit');

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, t.auth.passwordRequired).max(72),
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], error: t.auth.passwordsDiffer })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], error: t.auth.samePassword });

export type ChangePasswordForm = z.infer<typeof changePasswordSchema>;
