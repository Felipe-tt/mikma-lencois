import { getDoc, getDocFromServer } from 'firebase/firestore';
import { expect, it, vi } from 'vitest';

import {
  loadInternalStorePrice,
  loadInternalStorePrices,
  loadInternalStorePricesOrFail,
} from './productInternal.client';

vi.mock('@/lib/firebase/db', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), getDocFromServer: vi.fn() }));

it('cadastro: a falha de leitura sobe, e só o que não existe usa o preço antigo', async () => {
  vi.mocked(getDoc).mockRejectedValue(new Error('offline'));
  vi.mocked(getDocFromServer).mockRejectedValue(new Error('offline'));
  await expect(loadInternalStorePrice('p1')).rejects.toThrow('offline');
  // Prévia do preço em massa: sem o preço da loja, partia do preço do site.
  await expect(loadInternalStorePricesOrFail(['p1'])).rejects.toThrow('offline');
  // Sugestão de preço: um que falha não derruba os outros.
  expect((await loadInternalStorePrices(['p1'])).size).toBe(0);

  vi.mocked(getDocFromServer).mockResolvedValue({ exists: () => false } as never);
  expect(await loadInternalStorePrice('p1')).toBeUndefined();
});
