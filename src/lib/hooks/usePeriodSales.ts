'use client';
import { useEffect, useState } from 'react';

import { fetchFirstPaymentMonth, fetchPaidOrders, fetchLatestPaid } from '@/lib/orders/paidOrders';
import { shiftPeriod, isYearPeriod, periodRange, samePeriodLastYear, type Period } from '@/lib/orders/periodSales';
import type { Order } from '@/types';

/**
 * Pedidos pagos do período escolhido no Início, do período anterior e do
 * mesmo mês do ano passado.
 *
 * O mês de hoje vem ao vivo da consulta que a página já mantém aberta
 * (`aoVivo`): venda nova aparece sem recarregar. O resto é passado e quase
 * não muda: uma leitura por intervalo, guardada na memória da aba por 10
 * minutos. Voltar a um mês já visto é instantâneo e não lê de novo.
 */
const VALID_MS = 10 * 60_000;
const cache = new Map<string, { em: number; valor: unknown }>();
const inFlight = new Map<string, Promise<void>>();

function ensure(key: string, fetcher: () => Promise<unknown>): Promise<void> {
  const cached = cache.get(key);
  if (cached && Date.now() - cached.em < VALID_MS) return Promise.resolve();
  let pending = inFlight.get(key);
  if (!pending) {
    pending = fetcher()
      .then(value => {
        cache.set(key, { em: Date.now(), valor: value });
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

/**
 * Cópia do que já foi lido, para o estado do React. A tela lê só daqui,
 * nunca do Map direto: o React Compiler memoriza a montagem pelos
 * argumentos e não veria o Map mudar.
 */
type Loaded = Record<string, unknown>;
const cacheSnapshot = (): Loaded => Object.fromEntries([...cache].map(([key, g]) => [key, g.valor]));

interface DateRange {
  inicio: string;
  fim: string;
}
const keyOf = ({ inicio, fim }: DateRange) => `${inicio}|${fim}`;

/**
 * O que ler no banco para um período: nada para o futuro, só a parte já
 * fechada quando o período inclui o mês de hoje (que vem ao vivo).
 */
function partsOf(p: Period, currentMonth: string): { intervalo?: DateRange; aoVivo: boolean } {
  const current = isYearPeriod(p) ? currentMonth.slice(0, 4) : currentMonth;
  if (p > current) return { aoVivo: false };
  if (p < current) return { intervalo: periodRange(p), aoVivo: false };
  if (!isYearPeriod(p)) return { aoVivo: true };
  const closedRange = { inicio: periodRange(p).inicio, fim: periodRange(currentMonth).inicio };
  return { intervalo: closedRange.inicio < closedRange.fim ? closedRange : undefined, aoVivo: true };
}

const periodsOf = (p: Period) => [p, shiftPeriod(p, -1), ...(isYearPeriod(p) ? [] : [samePeriodLastYear(p)])];

/** Pedidos do período, se tudo o que ele precisa já estiver guardado. */
function assemble(p: Period, currentMonth: string, live: Order[], loaded: Loaded): Order[] | undefined {
  const { intervalo, aoVivo: useLive } = partsOf(p, currentMonth);
  const fromDb = intervalo ? (loaded[keyOf(intervalo)] as Order[] | undefined) : [];
  if (!fromDb) return undefined;
  return useLive ? [...live, ...fromDb] : fromDb;
}

export interface PeriodSales {
  periodo: Period;
  atual: Order[];
  anterior: Order[];
  /** Mesmo mês do ano passado; null na visão do ano (é o anterior). */
  anoPassado: Order[] | null;
}

function assembleAll(p: Period, currentMonth: string, live: Order[], loaded: Loaded): PeriodSales | null {
  const [current, previous, lastYear] = periodsOf(p).map(x => assemble(x, currentMonth, live, loaded));
  if (!current || !previous || (!isYearPeriod(p) && !lastYear)) return null;
  return { periodo: p, atual: current, anterior: previous, anoPassado: lastYear ?? null };
}

/**
 * Começa as leituras do mês de hoje antes de o quadro de vendas aparecer: o
 * Início só mostra o quadro depois das suas próprias consultas, e as do
 * quadro iam para a fila depois delas. O usePeriodSales reaproveita o que
 * já estiver lido ou a caminho; erro aqui ele mesmo repete e mostra.
 */
export function prefetchPeriodSales(currentMonth: string) {
  for (const p of periodsOf(currentMonth)) {
    const i = partsOf(p, currentMonth).intervalo;
    if (i) ensure(keyOf(i), () => fetchPaidOrders(i.inicio, i.fim)).catch(() => {});
  }
  ensure('ultimos', () => fetchLatestPaid()).catch(() => {});
  ensure('primeiro', () => fetchFirstPaymentMonth()).catch(() => {});
}

export function usePeriodSales(live: Order[], currentMonth: string) {
  const [requested, setRequested] = useState<Period>(currentMonth);
  const [shown, setShown] = useState<Period>(currentMonth);
  const [error, setError] = useState<Period | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Atualiza quando uma leitura termina: a tela volta a montar com o novo.
  const [loaded, setLoaded] = useState(cacheSnapshot);

  // Na virada do mês com o painel aberto, quem olhava o mês de hoje segue
  // no mês novo.
  const [seenMonth, setSeenMonth] = useState(currentMonth);
  if (seenMonth !== currentMonth) {
    setSeenMonth(currentMonth);
    if (requested === seenMonth) setRequested(currentMonth);
  }

  // Troca o que está na tela só quando o período pedido já tem tudo: até
  // lá, o anterior fica (esmaecido), sem esqueleto nem pulo.
  const ready = assembleAll(requested, currentMonth, live, loaded);
  if (ready && shown !== requested) setShown(requested);
  const data = ready ?? assembleAll(shown, currentMonth, live, loaded);

  useEffect(() => {
    let vivo = true;
    const reads = periodsOf(requested)
      .map(p => partsOf(p, currentMonth).intervalo)
      .filter((i): i is DateRange => !!i)
      .map(i => ensure(keyOf(i), () => fetchPaidOrders(i.inicio, i.fim)));
    Promise.all(reads).then(
      () => {
        if (vivo) setLoaded(cacheSnapshot());
      },
      err => {
        console.error('[painel] vendas do período:', err);
        if (vivo) setError(requested);
      },
    );
    return () => {
      vivo = false;
    };
  }, [requested, currentMonth, attempt]);

  // Uma vez por aba (e de novo no "Tentar de novo"): a venda mais recente (para o mês sem venda) e o mês
  // da primeira (até onde dá para voltar).
  useEffect(() => {
    let vivo = true;
    Promise.all([ensure('ultimos', () => fetchLatestPaid()), ensure('primeiro', () => fetchFirstPaymentMonth())]).then(
      () => {
        if (vivo) setLoaded(cacheSnapshot());
      },
      err => console.error('[painel] primeira e última venda:', err),
    );
    return () => {
      vivo = false;
    };
  }, [attempt]);

  return {
    dados: data,
    carregando: requested !== shown && error !== requested,
    erro: error === requested,
    pedido: requested,
    irPara: (p: Period) => {
      setError(null);
      setRequested(p);
    },
    tentarDeNovo: () => {
      setError(null);
      setAttempt(n => n + 1);
    },
    ultimosPagos: (loaded.ultimos as Order[] | undefined) ?? [],
    mesDoPrimeiroPagamento: loaded.primeiro as string | null | undefined,
  };
}
