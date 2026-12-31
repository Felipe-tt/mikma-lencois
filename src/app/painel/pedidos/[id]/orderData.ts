import { doc, onSnapshot, getDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { COSTS_COLLECTION, COSTS_DOC } from '@/lib/orders/constants';
import type { InternalCosts } from '@/lib/orders/types';
import { fetchCustomerPii } from '@/lib/platform/pii.client';
import type { Order, User } from '@/types';

import type { OrderState } from './orderState';

// Leitura ao vivo do pedido, dos custos e dos dados do cliente.
export function useOrderData({
  id,
  user,
  router,
  setOrder,
  setCustos,
  order,
  setCustomer,
  setLoading,
  setLoadError,
}: OrderState) {
  useEffect(() => {
    if (!user || (user.role !== 'seller' && user.role !== 'admin')) {
      router.push('/entrar');
      return;
    }
    const gate = emptyGate(() => {
      setLoadError(true);
      setLoading(false);
    });
    const stop = onSnapshot(
      doc(db, 'orders', id),
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(!snap.exists(), snap)) return;
        setLoadError(false);
        if (snap.exists()) {
          const raw = snap.data();

          // Converte qualquer Firestore Timestamp para ISO string
          function normalizeDate(v: unknown): string | undefined {
            if (!v) return undefined;
            if (typeof v === 'object' && v !== null && 'seconds' in v) {
              return new Date((v as { seconds: number }).seconds * 1000).toISOString();
            }
            if (typeof v === 'string') return v;
            return undefined;
          }

          const o: Order = {
            id: snap.id,
            ...raw,
            createdAt: normalizeDate(raw.createdAt) ?? '',
            updatedAt: normalizeDate(raw.updatedAt),
            payment: raw.payment
              ? {
                  ...raw.payment,
                  paidAt: normalizeDate(raw.payment.paidAt),
                  lateCaptureAt: normalizeDate(raw.payment.lateCaptureAt),
                  refundedAt: normalizeDate(raw.payment.refundedAt),
                }
              : raw.payment,
            delivery: raw.delivery
              ? {
                  ...raw.delivery,
                  dispatchedAt: normalizeDate(raw.delivery.dispatchedAt),
                  estimatedDelivery: normalizeDate(raw.delivery.estimatedDelivery),
                }
              : raw.delivery,
            timeline: (raw.timeline ?? []).map((ev: Record<string, unknown>) => ({
              ...ev,
              at: normalizeDate(ev.at) ?? '',
            })),
          } as Order;

          setOrder(o);
        }
        setLoading(false);
      },
      err => {
        // Sem isso, falha de rede ou de permissão deixava o esqueleto na tela para sempre.
        console.error('[painel/pedido] onSnapshot:', err);
        setLoadError(true);
        setLoading(false);
      },
    );
    return () => {
      gate.stop();
      stop();
    };
  }, [id, user, router, setLoadError, setLoading, setOrder]);

  useEffect(() => {
    if (!user || (user.role !== 'seller' && user.role !== 'admin')) return;
    return onSnapshot(
      doc(db, 'orders', id, COSTS_COLLECTION, COSTS_DOC),
      snap => setCustos((snap.data() as InternalCosts | undefined) ?? null),
      err => console.error('[painel/pedido] custos:', err),
    );
  }, [id, user, setCustos]);

  // Cliente buscado uma vez por pedido, não a cada snapshot (antes cada
  // mudança de status refazia a leitura do usuário).
  const orderUserId = order?.userId;
  const [piiFailed, setPiiFailed] = useState(false);
  useEffect(() => {
    if (!orderUserId) return;
    let alive = true;
    // CPF e telefone vêm da API (criptografados no banco, ver lib/platform/piiCrypto.ts).
    // Falha (inclusive o teto de consultas por hora) não vira "Não informado".
    const pii = user ? fetchCustomerPii(user, orderUserId).catch(() => null) : Promise.resolve({ cpf: '', phone: '' });
    Promise.all([getDoc(doc(db, 'users', orderUserId)), pii])
      .then(([uSnap, p]) => {
        if (!alive || !uSnap.exists()) return;
        setPiiFailed(p === null);
        const ur: Record<string, unknown> = { ...uSnap.data(), cpf: p?.cpf ?? '', phone: p?.phone ?? '' };
        const toIso = (v: unknown) => {
          if (typeof v === 'object' && v !== null && 'seconds' in v) {
            return new Date((v as { seconds: number }).seconds * 1000).toISOString();
          }
          return typeof v === 'string' ? v : undefined;
        };
        setCustomer({
          uid: uSnap.id,
          ...ur,
          createdAt: toIso(ur.createdAt) ?? '',
          updatedAt: toIso(ur.updatedAt),
        } as User);
      })
      .catch(err => {
        // Não deixa uma falha ao buscar dados do cliente travar a tela
        // inteira, o pedido em si já carregou e pode ser exibido.
        console.error('Erro ao buscar dados do cliente:', err);
      });
    return () => {
      alive = false;
    };
  }, [orderUserId, user, setCustomer]);

  // Só mostra "copiado" se copiou mesmo (sem permissão ou fora de HTTPS a
  // cópia falha, e antes o botão dizia que tinha copiado assim mesmo).
  // O aviso ao leitor de tela vai no <CopyStatus> (região viva própria).
  return { orderUserId, piiFailed, setPiiFailed };
}

export type OrderData = ReturnType<typeof useOrderData>;
