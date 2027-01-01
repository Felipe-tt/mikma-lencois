'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { loadFirestore, watchDoc } from '@/lib/firebase/lazyDb';
import type { Wishlist } from '@/types';

interface WishlistValue {
  productIds: string[];
  isFavorite: (productId: string) => boolean;
  /** O que aconteceu: entrou, saiu, não deu para salvar ou não há login. */
  toggle: (productId: string) => Promise<ToggleResult>;
  loading: boolean;
  /** Não deu para ler a lista (não é o mesmo que lista vazia). */
  failed: boolean;
  retry: () => void;
  loggedIn: boolean;
}

export type ToggleResult = 'added' | 'removed' | 'failed' | 'signed-out';

/** Interno: quem usa a lista avisa o provider, que só então começa a escutar. */
type WishlistContextValue = WishlistValue & { want: () => void };

const WishlistContext = createContext<WishlistContextValue | null>(null);

type Snapshot = { uid: string; ids: string[]; failed?: boolean } | null;
const withIds =
  (update: (ids: string[]) => string[]) =>
  (s: Snapshot): Snapshot =>
    s ? { ...s, ids: update(s.ids) } : s;

/**
 * Estado em tempo real da wishlist do usuário logado (wishlists/{uid}),
 * numa assinatura só pro site inteiro. Antes cada ProductCard abria o
 * próprio onSnapshot: uma listagem com 24 cards eram 24 assinaturas.
 */
export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // Só escuta quando alguma tela usa a lista (cartão de produto, conta,
  // favoritos). No painel nenhuma usa: lá esta escuta era a primeira a sair
  // assim que o login voltava, e as consultas da tela iam na viagem
  // seguinte ao banco, chegando bem depois no 4G fraco.
  const [wanted, setWanted] = useState(false);
  const want = useCallback(() => setWanted(true), []);
  // Lista guardada com o uid de quem ela é: trocou de conta, a antiga some
  // na hora e "carregando" vale até chegar a da conta nova.
  const [snap, setSnap] = useState<Snapshot>(null);
  const loaded = !!user && snap?.uid === user.uid;
  const productIds = useMemo(() => (loaded ? snap.ids : []), [loaded, snap]);
  const loading = !!user && !loaded;
  const failed = loaded && !!snap.failed;
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setSnap(null);
    setAttempt(n => n + 1);
  }, []);

  // toggle lê usuário e lista atuais por ref: a ação guardada pelo
  // requireAuth (favoritar sem estar logado) roda depois do login, com
  // uma closure de antes dele, e antes disso não fazia nada.
  const userRef = useRef(user);
  const idsRef = useRef(productIds);
  useEffect(() => {
    userRef.current = user;
    idsRef.current = productIds;
  });

  useEffect(() => {
    if (!user || !wanted) return;
    const uid = user.uid;
    return watchDoc<Wishlist>(
      ['wishlists', uid],
      data => {
        const ids = data?.productIds ?? [];
        // A mesma lista confirmada pelo servidor não redesenha os cartões.
        setSnap(s => (s?.uid === uid && !s.failed && s.ids.join() === ids.join() ? s : { uid, ids }));
      },
      () => setSnap(s => (s?.uid === uid && !s.failed ? s : { uid, ids: [], failed: true })),
      true,
    );
  }, [user, wanted, attempt]);

  const isFavorite = useCallback((productId: string) => productIds.includes(productId), [productIds]);

  const toggle = useCallback(async (productId: string): Promise<ToggleResult> => {
    const current = userRef.current;
    if (!current) return 'signed-out'; // caller decide o que fazer (ex: abrir o login)
    const favoriting = !idsRef.current.includes(productId);
    // Otimista: o coração muda na hora, o snapshot confirma depois.
    setSnap(withIds(ids => (favoriting ? [...ids, productId] : ids.filter(id => id !== productId))));
    try {
      const { db, doc, setDoc, arrayUnion, arrayRemove } = await loadFirestore();
      await setDoc(
        doc(db, 'wishlists', current.uid),
        {
          productIds: favoriting ? arrayUnion(productId) : arrayRemove(productId),
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
    } catch {
      setSnap(withIds(ids => (favoriting ? ids.filter(id => id !== productId) : [...ids, productId])));
      return 'failed';
    }
    return favoriting ? 'added' : 'removed';
  }, []);

  const value = useMemo(
    () => ({ productIds, isFavorite, toggle, loading, failed, retry, loggedIn: !!user, want }),
    [productIds, isFavorite, toggle, loading, failed, retry, user, want],
  );
  return <WishlistContext value={value}>{children}</WishlistContext>;
}

// Fora do provider (ex.: preview do painel, testes): sem favoritos.
const EMPTY: WishlistValue = {
  productIds: [],
  isFavorite: () => false,
  toggle: async () => 'signed-out',
  loading: false,
  failed: false,
  retry: () => {},
  loggedIn: false,
};

export function useWishlist(): WishlistValue {
  const ctx = useContext(WishlistContext);
  const want = ctx?.want;
  useEffect(() => want?.(), [want]);
  return ctx ?? EMPTY;
}
