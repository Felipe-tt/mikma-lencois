import { z } from 'zod';

/** POST /api/painel/conversations/[id]/anexos */
export const refetchAttachmentsSchema = z.object({ messageId: z.string().regex(/^[\w-]{1,100}$/) });
