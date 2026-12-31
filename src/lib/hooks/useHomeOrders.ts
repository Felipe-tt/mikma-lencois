'use client';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
  type QuerySnapshot,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { PAID_STATUSES } from '@/lib/orders/report';
import { monthStartBr } from '@/lib/utils/format';
import type { Order } from '@/types';

/** Pedidos, trocas e estoque que o Início do painel acompanha ao vivo. */
export function useHomeOrders(currentMonth: string) {
  // Duas consultas de propósito, com papéis diferentes:
  //
  // `recent` alimenta só a lista "Últimos pedidos" — 10 basta.
  // `monthly` alimenta os números e os avisos do topo.
  //
  // Antes existia só a primeira, e os KPIs eram calculados em cima
  // dela: "Pedidos no mês" e "Dinheiro no mês" só enxergavam os 10
  // pedidos mais recentes, então a partir do 11º pedido do mês os
  // números ficavam errados pra menos, sem nenhum aviso. O mesmo valia
  // pros avisos de "X pedidos precisam ser separados", que travavam em
  // 10. O mês é pelo dia do pagamento (payment.paidAt), como nos
  // Relatórios: antes era pelo createdAt e um PIX gerado no dia 31 e
  // pago no dia 1º contava no mês errado.
  const [recent, setRecent] = useState<Order[] | null>(null);
  const [monthly, setMonthly] = useState<Order[] | null>(null);
  // Pedidos que pedem ação, sem corte de data: um pedido pago no dia 31
  // sumia do aviso "para separar" no dia 1º.
  const [pending, setPending] = useState<Order[] | null>(null);
  // Pedidos pagos e cancelados (ou pagos depois do cancelamento) com o
  // dinheiro ainda por devolver.
  const [refunds, setRefunds] = useState<Order[] | null>(null);
  // Cancelados com o pacote na transportadora: o estoque espera a volta.
  const [awaitingReturn, setAwaitingReturn] = useState<Order[]>([]);
  // Trocas e devoluções que o cliente pediu e ainda esperam resposta.
  const [returnsToAnswer, setReturnsToAnswer] = useState(0);
  // Estoque baixo: o aviso diário (stockAlerts) guarda um documento por
  // variação baixa ou zerada. Pequeno, sem ler o estoque inteiro.
  const [lowStock, setLowStock] = useState({ low: 0, zero: 0 });
  const [loadError, setLoadError] = useState(false);
  // Só o aparelho respondeu, e vazio: não é "tudo em dia".
  const [noAnswer, setNoAnswer] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);

  useEffect(() => {
    const unsubMonthly = onSnapshot(
      query(
        collection(db, 'orders'),
        where('status', 'in', [...PAID_STATUSES]),
        where(
          'payment.paidAt',
          '>=',
          Timestamp.fromDate(new Date(monthStartBr(new Date(`${currentMonth}-01T12:00:00-03:00`)))),
        ),
        orderBy('payment.paidAt', 'desc'),
      ),
      snap => setMonthly(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order)),
      err => {
        console.error('[painel] pedidos do mês:', err);
        setMonthly([]);
        setLoadError(true);
      },
    );
    return unsubMonthly;
  }, [currentMonth]);

  useEffect(() => {
    // Sem nenhum pedido no aparelho, a tela diz que não carregou. Com pedidos
    // guardados, eles aparecem, e o que veio vazio só fica sem confirmação.
    const gates = [
      emptyGate(() => setNoAnswer(true)),
      emptyGate(() => {
        setPending(list => list ?? []);
        setUnconfirmed(true);
      }),
      emptyGate(() => {
        setRefunds(list => list ?? []);
        setUnconfirmed(true);
      }),
    ];
    const waits = (gate: number, snap: QuerySnapshot) => {
      if (gates[gate].holds(snap.empty, snap)) return true;
      if (!snap.metadata.fromCache) {
        setNoAnswer(false);
        setUnconfirmed(false);
      }
      return false;
    };
    const unsubRecent = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(10)),
      WAIT_FOR_SERVER,
      snap => {
        if (!waits(0, snap)) setRecent(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
      },
      err => {
        console.error('[painel] pedidos recentes:', err);
        setRecent([]);
        setLoadError(true);
      },
    );
    const unsubPending = onSnapshot(
      query(collection(db, 'orders'), where('status', 'in', ['paid', 'preparing', 'pending_payment'])),
      WAIT_FOR_SERVER,
      snap => {
        if (!waits(1, snap)) setPending(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
      },
      err => {
        console.error('[painel] pedidos pendentes:', err);
        setPending([]);
        setLoadError(true);
      },
    );
    const unsubRefunds = onSnapshot(
      query(collection(db, 'orders'), where('payment.refundStatus', '==', 'pending')),
      WAIT_FOR_SERVER,
      snap => {
        if (!waits(2, snap)) setRefunds(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
      },
      err => {
        console.error('[painel] estornos pendentes:', err);
        setRefunds([]);
      },
    );
    const unsubAwaiting = onSnapshot(
      query(collection(db, 'orders'), where('restockPending', '==', true)),
      snap => setAwaitingReturn(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order)),
      err => {
        console.error('[painel] pacotes para voltar:', err);
        setAwaitingReturn([]);
      },
    );
    // Os três de baixo são extras do "O que fazer agora": se falharem, o
    // cartão só não aparece (o resto do Início continua).
    const unsubReturns = onSnapshot(
      query(collection(db, 'returns'), where('status', '==', 'solicitada')),
      snap => setReturnsToAnswer(snap.size),
      err => console.error('[painel] trocas para responder:', err),
    );
    const unsubLowStock = onSnapshot(
      collection(db, 'stockAlerts'),
      snap => {
        const zero = snap.docs.filter(d => d.get('level') === 'zero').length;
        setLowStock({ zero, low: snap.size - zero });
      },
      err => console.error('[painel] estoque baixo:', err),
    );
    return () => {
      for (const g of gates) g.stop();
      unsubReturns();
      unsubLowStock();
      unsubRecent();
      unsubPending();
      unsubRefunds();
      unsubAwaiting();
    };
  }, []);

  return {
    recent,
    monthly,
    pending,
    refunds,
    awaitingReturn,
    returnsToAnswer,
    lowStock,
    unconfirmed,
    failed: loadError || noAnswer,
  };
}
