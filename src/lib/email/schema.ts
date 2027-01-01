import { z } from 'zod';

/** POST /api/painel/conversations/[id]/anexos */
export const refetchAttachmentsSchema = z.object({ messageId: z.string().regex(/^[\w-]{1,100}$/) });

/** POST /api/email/send: resposta da equipe numa conversa. */
export const emailReplySchema = z.object({
  // Sem "/": com barra o ID virava caminho e apontava para outro documento.
  conversationId: z
    .string()
    .min(1)
    .max(300)
    .regex(/^[^/]+$/),
  text: z.string().min(1).max(10_000),
  subject: z.string().max(300).optional(),
  /** O mesmo ao repetir o envio do mesmo texto: o cliente recebe um e-mail só. */
  sendId: z.uuid().optional(),
});
