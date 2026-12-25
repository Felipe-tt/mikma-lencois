import type { ThreadState } from './threadState';

// O que as partes da conversa leem: estado da conversa e as ações do painel.
export type ThreadModel = ThreadState & { onBack: () => void; onDelete: () => void; deleting: boolean };
