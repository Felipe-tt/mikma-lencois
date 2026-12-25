import { z } from 'zod';

import { PASSWORD_MAX } from '@/lib/validation/password';
import { validateCpf, validateEmail, validateName, validatePhone } from '@/lib/validation/signup';

/** POST /api/auth/merge-guest */
export const mergeGuestSchema = z.object({ guestToken: z.string().min(20).max(4096) });

/** POST /api/auth/login */
export const loginSchema = z.object({
  email: z.string().email().max(256),
  password: z.string().min(1).max(256),
  recaptchaToken: z.string().min(1).optional(),
});

/** POST /api/auth/register */
export const registerSchema = z.object({
  email: z
    .string()
    .max(320)
    .transform((v, ctx) => {
      const r = validateEmail(v);
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: r.error });
        return z.NEVER;
      }
      return r.value;
    }),
  password: z.string().max(PASSWORD_MAX, `A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`),
  phone: z
    .string()
    .max(30)
    .optional()
    .transform((v, ctx) => {
      const r = validatePhone(v ?? '');
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: r.error });
        return z.NEVER;
      }
      return r.value || undefined;
    }),
  cpf: z
    .string()
    .max(20)
    .optional()
    .transform((v, ctx) => {
      const r = validateCpf(v ?? '');
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: r.error });
        return z.NEVER;
      }
      return r.value || undefined;
    }),
  // Token do link de confirmação (vem na URL da etapa de senha). Sem ele,
  // qualquer pessoa que soubesse o e-mail criava a conta com a própria
  // senha logo depois da dona clicar no link.
  token: z.string().min(20).max(100),
  recaptchaToken: z.string().min(1).optional(),
});

/** POST /api/auth/send-verification */
export const sendVerificationSchema = z.object({
  name: z
    .string()
    .max(200)
    .transform((v, ctx) => {
      const r = validateName(v);
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: r.error });
        return z.NEVER;
      }
      return r.value;
    }),
  email: z
    .string()
    .max(320)
    .transform((v, ctx) => {
      const r = validateEmail(v);
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: r.error });
        return z.NEVER;
      }
      return r.value;
    }),
  recaptchaToken: z.string().min(1).optional(),
});

/** POST /api/auth/send-reset */
export const sendResetSchema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  recaptchaToken: z.string().min(1).optional(),
});

/** GET e POST /api/auth/reset-password */
export const resetVerifySchema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  token: z.string().min(20).max(100),
});

export const resetPasswordSchema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  token: z.string().min(20).max(100),
  newPassword: z.string().min(8).max(128),
});

/** POST /api/auth/guest-access */
export const guestAccessSchema = z.object({ token: z.string().min(20).max(600) });

/** POST /api/auth/guest-profile */
export const guestProfileSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  acceptTerms: z.literal(true),
  recaptchaToken: z.string().max(4096).optional(),
});

/** GET /api/auth/login-challenge-status */
export const loginChallengeStatusSchema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  challenge: z.string().min(32).max(128),
});

/** POST /api/auth/verify-code */
export const verifyCodeSchema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  token: z.string().min(20).max(100),
});
