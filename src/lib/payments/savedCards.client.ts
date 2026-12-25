import { callApi } from '@/lib/platform/callApi';

/** Cartão salvo como o navegador vê (o cardToken fica no servidor). */
export interface SavedCard {
  id: string;
  brand: string;
  lastFour: string;
  label: string;
  isDefault: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export async function fetchSavedCards(): Promise<SavedCard[]> {
  const { res, data } = await callApi<{ cards?: SavedCard[] }>('/api/user/cards');
  if (!res.ok) throw new Error(data.error ?? 'Não foi possível carregar os cartões.');
  return Array.isArray(data.cards) ? data.cards : [];
}

export async function updateSavedCard(id: string, patch: { label?: string; isDefault?: true }): Promise<void> {
  const { res, data } = await callApi(`/api/user/cards/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
  if (!res.ok) throw new Error(data.error ?? 'Não foi possível salvar. Tente de novo.');
}

export async function deleteSavedCard(id: string): Promise<void> {
  const { res, data } = await callApi(`/api/user/cards/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(data.error ?? 'Não foi possível remover. Tente de novo.');
}
