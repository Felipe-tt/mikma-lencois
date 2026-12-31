import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';

import { db } from '@/lib/firebase/db';
import { savedOrQueued } from '@/lib/platform/queuedWrite';

/** Peças que chegaram na loja. `onSaved` (o e-mail) só roda quando a gravação chega ao servidor. */
export function markReceived(returnId: string, onSaved: () => void): Promise<'saved' | 'queued'> {
  const write = updateDoc(doc(db, 'returns', returnId), {
    recebidaEm: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });
  write.then(onSaved, () => {});
  return savedOrQueued(write);
}
