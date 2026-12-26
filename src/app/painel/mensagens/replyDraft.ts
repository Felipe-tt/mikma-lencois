import { readLocal, writeLocal } from '@/lib/platform/safeStorage';

// Resposta começada fica guardada neste aparelho, por conversa: voltar,
// recarregar a página ou a tela apagar sozinha no celular não perde o que a
// pessoa já tinha escrito. Some quando a resposta sai.
export interface ReplyDraft {
  text: string;
  subject: string;
}

const key = (conversationId: string) => `mikma_resposta_${conversationId}`;

export function readDraft(conversationId: string): ReplyDraft | null {
  const raw = readLocal(key(conversationId));
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<ReplyDraft>;
    const text = typeof d.text === 'string' ? d.text : '';
    const subject = typeof d.subject === 'string' ? d.subject : '';
    return text.trim() || subject.trim() ? { text, subject } : null;
  } catch {
    return null;
  }
}

export function writeDraft(conversationId: string, draft: ReplyDraft): void {
  if (!draft.text.trim() && !draft.subject.trim()) {
    clearDraft(conversationId);
    return;
  }
  writeLocal(key(conversationId), JSON.stringify(draft));
}

export function clearDraft(conversationId: string): void {
  try {
    localStorage.removeItem(key(conversationId));
  } catch {
    /* sem storage */
  }
}
