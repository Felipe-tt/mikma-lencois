/** Tipos do catálogo sem dependência de servidor, para o cliente importar. */
import type { Review } from '@/types';

/** O que de uma avaliação pode sair na página do produto e na API pública. */
export type PublicReview = Pick<
  Review,
  'id' | 'productId' | 'userName' | 'rating' | 'comment' | 'createdAt' | 'editedAt' | 'reply'
>;
