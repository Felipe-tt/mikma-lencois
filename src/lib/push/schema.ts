import { z } from 'zod';

import { isDocId } from '@/lib/platform/docId';

// Token do FCM: letras, números, "_", "-" e ":", com folga no tamanho. O
// token vira id de documento: com "/" ele apontava para uma subcoleção.
const tokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_:-]{20,1024}$/)
  .refine(isDocId);

/**
 * POST e DELETE /api/painel/push-token. `check`: só pergunta se o token está
 * cadastrado para a pessoa. Um token apagado por estar morto não volta por
 * aqui: o aparelho pede um novo e cadastra.
 */
export const pushTokenSchema = z.object({ token: tokenSchema, check: z.boolean().optional() });
