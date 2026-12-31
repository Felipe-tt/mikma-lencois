import { doc, getDocFromServer } from 'firebase/firestore';

import { db } from '@/lib/firebase/db';
import { readLocal, writeLocal } from '@/lib/platform/safeStorage';

/** ID com que o cadastro guardado neste aparelho começou a ser salvo. */
const KEY = 'mikma-rascunho-produto-id';

export const rememberDraftId = (id: string) => writeLocal(KEY, id);
export const forgetDraftId = () => writeLocal(KEY, '');

/**
 * App fechado no meio do salvamento: o produto podia chegar ao servidor e o
 * rascunho ficar. Salvar o rascunho de novo criava um segundo igual. Sem
 * internet, lança: na dúvida não grava.
 */
export async function draftAlreadySaved(): Promise<string | null> {
  const id = readLocal(KEY);
  if (!id) return null;
  return (await getDocFromServer(doc(db, 'products', id))).exists() ? id : null;
}
