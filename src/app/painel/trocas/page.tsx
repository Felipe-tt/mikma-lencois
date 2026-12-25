'use client';
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  arrayUnion,
  increment,
  serverTimestamp,
  runTransaction,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { ReturnPhotos } from '@/components/order/ReturnPhotos';
import { UberPickupCard, StoreCard, type UberPickupView } from '@/components/painel/ColetaCards';
import { RefundCard, requestRefund, type RefundView } from '@/components/painel/EstornoCard';
import { ReturnsListSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { RejectionForm } from '@/components/painel/RecusaForm';
import { METHOD_NAME } from '@/components/painel/RegisterReturnModal';
import { ReverseLogisticsCard, type ReverseLogisticsView } from '@/components/painel/ReversaCard';
import { useAuth } from '@/components/providers/AuthContext';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconExchange, IconCheck, IconX, IconBox } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { avisarEstoque } from '@/lib/inventory/avisarEstoque';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { callApi } from '@/lib/platform/callApi';
import { bloqueioStatusTroca } from '@/lib/returns/statusTroca';
import { plural } from '@/lib/shared/plural';
import { staffActor } from '@/lib/staff/staffActor';
import { formatCurrency, formatDateTime } from '@/lib/utils/format';
import type { ReturnRequest, ReturnStatus } from '@/types';

const STATUS_LABEL: Record<ReturnStatus, string> = {
  solicitada: 'Nova, falta responder',
  aprovada: 'Aprovada',
  recusada: 'Recusada',
  concluida: 'Concluída',
};
/**
 * O que fazer agora, em uma frase, para cada situação: antes o cartão
 * mostrava só o selo e os botões, e quem não conhece o fluxo não sabia se
 * era a vez da loja ou do cliente.
 */
function nextStep(r: ReturnRequest & Extras): string {
  const action = r.type === 'troca' ? 'trocar' : 'devolver';
  if (r.status === 'solicitada') return `O cliente quer ${action}. Leia o motivo e toque em Aprovar ou Recusar.`;
  if (r.status === 'aprovada') {
    if (r.devolverPor === 'loja' && !r.recebidaEm) {
      return 'Esperando o cliente trazer as peças na loja. Quando chegarem, toque em "Recebi as peças na loja".';
    }
    if (r.recebidaEm) return 'As peças chegaram. Confira se estão boas e conclua aqui embaixo.';
    return 'Esperando as peças voltarem. Quando chegarem, confira e conclua aqui embaixo.';
  }
  if (r.status === 'recusada') return 'Você recusou. O cliente já foi avisado, não precisa fazer mais nada.';
  return r.type === 'devolucao'
    ? 'Concluída. Confira abaixo se o dinheiro já voltou para o cliente.'
    : 'Concluída. Não precisa fazer mais nada.';
}
const STATUS_BADGE: Record<ReturnStatus, string> = {
  solicitada: 'bg-amber-50 text-amber-700 border-amber-200',
  aprovada: 'bg-blue-50 text-blue-700 border-blue-200',
  recusada: 'bg-red-50 text-red-700 border-red-200',
  concluida: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};
const FILTERS: Array<{ key: ReturnStatus | 'todas'; label: string }> = [
  { key: 'todas', label: 'Todas' },
  { key: 'solicitada', label: 'Para responder' },
  { key: 'aprovada', label: 'Aprovadas' },
  { key: 'concluida', label: 'Concluídas' },
  { key: 'recusada', label: 'Recusadas' },
];

interface Extras {
  devolverPor?: 'correios' | 'uber' | 'loja';
  reversa?: ReverseLogisticsView;
  coletaUber?: UberPickupView;
  recebidaEm?: string;
  estorno?: RefundView;
  novos?: Array<{
    productName: string;
    quantity: number;
    variant: { size: string; colorName?: string; color?: string };
  }>;
  saldoCents?: number;
  freteCents?: number;
  reenvioOrderId?: string;
}
const extras = (r: ReturnRequest) => r as ReturnRequest & Extras;
const RETURN_METHOD: Record<string, string> = {
  correios: 'volta pelos Correios',
  uber: 'Uber busca no cliente',
  loja: 'cliente entrega na loja',
};

/** Antes de a devolução começar (sem código, sem corrida, sem recebimento), o caminho ainda pode mudar. */
const canChangeMethod = (r: ReturnRequest) =>
  (r.status === 'solicitada' || r.status === 'aprovada') &&
  !extras(r).reversa &&
  !extras(r).coletaUber &&
  !extras(r).recebidaEm;

const PAGE = 30;
const OPEN_STATUSES: ReturnStatus[] = ['solicitada', 'aprovada'];

export default function ReturnsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ReturnStatus | 'todas'>('todas');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [loadError, setLoadError] = useState(false);

  // Em aberto (solicitada/aprovada) vêm sempre todas; o histórico vem aos
  // poucos, do mais novo pro mais antigo. Antes lia a coleção inteira a cada
  // abertura da tela, e ela só cresce.
  const [open, setOpen] = useState<ReturnRequest[]>([]);
  const [history, setHistory] = useState<ReturnRequest[]>([]);
  const [pageSize, setPageSize] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'returns'), where('status', 'in', OPEN_STATUSES)),
      snap => {
        setOpen(snap.docs.map(d => ({ id: d.id, ...d.data() }) as ReturnRequest));
        setLoadError(false);
      },
      () => {
        setLoading(false);
        setLoadError(true);
      },
    );
  }, []);
  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'returns'), orderBy('createdAt', 'desc'), limit(pageSize)),
      snap => {
        setHistory(snap.docs.map(d => ({ id: d.id, ...d.data() }) as ReturnRequest));
        setHasMore(snap.size >= pageSize);
        setLoading(false);
        setLoadingMore(false);
        setLoadError(false);
      },
      () => {
        setLoading(false);
        setLoadingMore(false);
        setLoadError(true);
      },
    );
  }, [pageSize]);
  const requests = useMemo(() => {
    const byId = new Map<string, ReturnRequest>();
    for (const r of [...history, ...open]) byId.set(r.id, r);
    return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [open, history]);

  const filtered = useMemo(
    () => (filter === 'todas' ? requests : requests.filter(r => r.status === filter)),
    [requests, filter],
  );
  // Com histórico ainda por carregar, só a contagem das em aberto é exata.
  const counts = useMemo(() => {
    const c: Record<string, number> = { todas: requests.length };
    for (const r of requests) c[r.status] = (c[r.status] ?? 0) + 1;
    if (hasMore) for (const k of ['todas', 'concluida', 'recusada']) delete c[k];
    return c;
  }, [requests, hasMore]);

  // Um aviso novo reinicia o tempo: antes o tempo do anterior, com o mesmo
  // texto, fechava o novo antes da hora.
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function showToast(msg: string) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3000);
  }

  /** E-mail do novo status para o cliente (aprovada, recusada, concluída). */
  async function notify(r: ReturnRequest) {
    try {
      if (!auth.currentUser) return;
      const { res, data } = await callApi(`/api/painel/trocas/${r.id}/avisar`, { method: 'POST' });
      if (data.result === 'sem-email') {
        showToast('Atualizado. O cliente não tem e-mail cadastrado para receber o aviso.');
      } else if (!res.ok) showToast('Atualizado, mas o e-mail para o cliente não saiu agora.');
    } catch {
      /* sem conexão: o status já mudou, o aviso fica para depois */
    }
  }

  async function setStatus(r: ReturnRequest, status: ReturnStatus, rejectionReason?: string) {
    setBusyId(r.id);
    try {
      // Relê na transação: outro aparelho pode ter respondido antes.
      const blockReason = await runTransaction(db, async tx => {
        const ref = doc(db, 'returns', r.id);
        const currentSnap = await tx.get(ref);
        const reason = bloqueioStatusTroca(currentSnap.data()?.status as ReturnStatus | undefined, status);
        if (reason) return reason;
        tx.update(ref, {
          status,
          updatedAt: serverTimestamp(),
          ...(status === 'recusada' && rejectionReason
            ? { motivoRecusa: rejectionReason, recusadaEm: new Date().toISOString() }
            : {}),
        });
        return null;
      });
      if (blockReason) {
        showToast(blockReason);
        return;
      }
      if (status === 'recusada') setRejecting(null);
      showToast(
        status === 'aprovada'
          ? 'Aprovada. O cliente recebe um e-mail.'
          : status === 'recusada'
            ? 'Recusada. O cliente recebe um e-mail.'
            : 'Atualizado.',
      );
      // Troca com peça nova: cria o pedido dela (com o PIX da diferença, se houver).
      if (status === 'aprovada' && extras(r).novos?.length) {
        const err = await reship(r.id, 'POST');
        if (err) showToast(`Aprovada, mas o pedido da peça nova não foi criado: ${err}`);
      }
      void notify(r);
    } catch (err) {
      console.error('[trocas] falha ao atualizar status', err);
      showToast('Não deu pra atualizar agora.');
    } finally {
      setBusyId(null);
    }
  }

  async function reship(id: string, method: 'POST' | 'PATCH'): Promise<string | null> {
    try {
      if (!auth.currentUser) return 'Sua sessão expirou.';
      const { res, data } = await callApi(`/api/painel/trocas/${id}/reenvio`, { method });
      if (res.ok) return null;
      return data.error ?? 'Tente de novo.';
    } catch {
      return 'Sem conexão.';
    }
  }

  async function receiveInStore(r: ReturnRequest) {
    setBusyId(r.id);
    try {
      await updateDoc(doc(db, 'returns', r.id), { recebidaEm: new Date().toISOString(), updatedAt: serverTimestamp() });
      showToast('Recebida. O cliente recebe um e-mail.');
      void notify(r);
    } catch (err) {
      console.error('[trocas] falha ao marcar recebida', err);
      showToast('Não deu pra atualizar agora.');
    } finally {
      setBusyId(null);
    }
  }

  /** Marca como concluída e, se pedido, devolve as peças pro estoque -
   *  procurando o item de inventário pelo SKU (mesmo padrão do resto do
   *  painel de estoque). expandStockLines inclui a fronha trocada (Jogo
   *  de Cama) na reposição também, senão o estoque dela nunca voltaria
   *  numa devolução (foi debitado junto na venda, ver src/lib/inventory/orderStockLines.ts).
   *  Item que não existir mais no catálogo é ignorado silenciosamente
   *  ali, mas avisa no final. */
  async function concludeAndRestock(r: ReturnRequest, restock: boolean) {
    // Concluir já manda o dinheiro de volta (devolução, ou sobra de uma
    // troca por peça mais barata), e isso não tem como desfazer: pede
    // confirmação. Antes um toque sem querer já estornava.
    const refundsMoney = r.type === 'devolucao' || (!!extras(r).reenvioOrderId && (extras(r).saldoCents ?? 0) < 0);
    if (refundsMoney) {
      const { confirmed } = await confirmDialog({
        message: 'Conferiu as peças?',
        detail: `Ao concluir, o dinheiro volta para o cliente na hora${restock ? ' e as peças voltam ao estoque' : ''}. Não tem como desfazer.`,
        confirmLabel: 'Concluir e devolver o dinheiro',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setBusyId(r.id);
    try {
      // Tudo numa transação que relê a troca: antes a reposição e o
      // "concluída" eram duas escritas soltas, e dois toques (ou dois
      // celulares) devolviam o estoque em dobro.
      const missing = await runTransaction(db, async tx => {
        const returnRef = doc(db, 'returns', r.id);
        const current = await tx.get(returnRef);
        if (!current.exists()) throw new Error('NOT_FOUND');
        // Só a aprovada: recusada ou ainda não aprovada não repõe estoque.
        const blockReason = bloqueioStatusTroca(current.data().status as ReturnStatus, 'concluida');
        if (blockReason) throw new Error(`BLOQUEIO:${blockReason}`);
        let notFound = 0;
        const lines = restock ? expandStockLines(r.items) : [];
        const invRefs = lines.map(line => doc(db, 'inventory', line.sku));
        const invSnaps = await Promise.all(invRefs.map(ref => tx.get(ref)));
        lines.forEach((line, i) => {
          if (!invSnaps[i].exists()) {
            notFound++;
            return;
          }
          tx.update(invRefs[i], {
            quantity: increment(line.quantity),
            history: arrayUnion({
              type: 'in',
              quantity: line.quantity,
              reason: `Troca/devolução, pedido #${r.orderId.slice(-8).toUpperCase()}`,
              date: new Date().toISOString(),
              by: staffActor(user),
            }),
            updatedAt: serverTimestamp(),
          });
        });
        tx.update(returnRef, { status: 'concluida', restocked: restock, updatedAt: serverTimestamp() });
        return notFound;
      });
      if (restock) avisarEstoque(expandStockLines(r.items).map(l => l.productId));
      void notify(r);
      // Troca conferida: libera o envio da peça nova.
      if (extras(r).reenvioOrderId) {
        const err = await reship(r.id, 'PATCH');
        // Peça nova mais barata: a sobra volta por PIX na hora.
        const leftover = (extras(r).saldoCents ?? 0) < 0 ? await requestRefund(r.id, 'abacatepay') : null;
        showToast(
          err
            ? `Concluída, mas o envio da peça nova não foi liberado: ${err}`
            : leftover
              ? `Peça nova liberada, mas a diferença não voltou: ${leftover}`
              : 'Concluída. A peça nova já pode ser enviada.',
        );
        return;
      }
      // Devolução conferida: o dinheiro volta pela AbacatePay na hora (estorno
      // do total, ou PIX no CPF do cliente quando é só uma parte).
      if (r.type === 'devolucao') {
        const err = await requestRefund(r.id, 'abacatepay');
        if (!err) {
          showToast('Concluída. O dinheiro está voltando para o cliente.');
          return;
        }
      }
      showToast(
        restock
          ? missing > 0
            ? `Concluído. ${plural(missing, 'item não achado', 'itens não achados')} no estoque pra repor.`
            : 'Concluído e devolvido ao estoque.'
          : 'Concluído (sem repor estoque).',
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        showToast('Essa troca não existe mais. Atualize a página.');
      } else if (err instanceof Error && err.message.startsWith('BLOQUEIO:')) {
        showToast(err.message.slice('BLOQUEIO:'.length));
      } else {
        console.error('[trocas] falha ao concluir', err);
        showToast('Não deu pra concluir agora.');
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-normal text-ink">Trocas e devoluções</h1>
        <p className="mt-1 text-[15px] leading-snug text-mid sm:text-[14px]">
          Quando um cliente pede para trocar ou devolver, o pedido aparece aqui. Cada cartão diz o que fazer.
        </p>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map(f => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={`border flex min-h-11 shrink-0 items-center gap-1.5 px-3.5 py-1.5 text-[15px] font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.96] sm:text-[13px] ${filter === f.key ? 'border-ink bg-ink text-paper' : 'bg-paper border-mist text-mid hover:bg-warm'} rounded-full`}
          >
            {f.label} {counts[f.key] ? <span className="opacity-60">({counts[f.key]})</span> : null}
          </button>
        ))}
      </div>

      {loadError ? (
        <PanelErrorState onRetry={() => window.location.reload()} />
      ) : loading ? (
        <ReturnsListSkeleton />
      ) : filtered.length === 0 ? (
        <div className="border border-mist bg-paper rounded-xl py-16 text-center">
          <IconExchange size={32} className="mx-auto mb-3 text-mist" />
          <p className="text-[15px] font-medium text-ink sm:text-sm">
            Nenhuma solicitação {filter !== 'todas' ? `no status "${STATUS_LABEL[filter as ReturnStatus]}"` : 'ainda'}.
          </p>
          {filter !== 'todas' && (
            <button
              type="button"
              onClick={() => setFilter('todas')}
              className="border border-mist mt-4 inline-flex min-h-11 items-center rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[12.5px]"
            >
              Ver todas
            </button>
          )}
          {filter === 'todas' && (
            <>
              <p className="mx-auto mt-1.5 max-w-[36ch] text-[15px] leading-relaxed text-faint sm:text-[13px]">
                Pra registrar uma troca ou devolução, abra um pedido entregue e toque em &quot;Registrar troca ou
                devolução&quot;.
              </p>
              <Link
                href="/painel/pedidos"
                className="border border-mist mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[12.5px]"
              >
                Ver pedidos
              </Link>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map(r => (
            <div key={r.id} className="border border-mist bg-paper rounded-xl p-4">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`border rounded-full px-2.5 py-0.5 text-[15px] font-semibold sm:text-[12px] ${STATUS_BADGE[r.status]}`}
                    >
                      {STATUS_LABEL[r.status]}
                    </span>
                    <span className="text-[15px] font-bold text-ink sm:text-[14px]">
                      {r.type === 'troca' ? 'Troca' : 'Devolução'}
                    </span>
                    {r.createdBy === 'cliente' && (
                      <span className="text-[15px] text-mid sm:text-[13px]">pedida pelo site</span>
                    )}
                    {/* Enquanto dá para mudar o caminho, os botões abaixo já mostram qual é. */}
                    {extras(r).devolverPor && !canChangeMethod(r) && r.status !== 'recusada' && (
                      <span className="text-[15px] text-mid sm:text-[13px]">
                        · {RETURN_METHOD[extras(r).devolverPor!]}
                      </span>
                    )}
                    {r.restocked && (
                      <span className="flex items-center gap-1 text-[15px] text-emerald-700 sm:text-[13px] dark:text-emerald-400">
                        <IconBox size={13} /> repôs estoque
                      </span>
                    )}
                  </div>
                  <Link
                    href={`/painel/pedidos/${r.orderId}`}
                    className="relative mt-1 inline-block text-[15px] font-semibold text-clay after:absolute after:inset-x-0 after:-inset-y-3 after:content-[''] hover:text-clay-d sm:text-[14px]"
                  >
                    Pedido #{r.orderId.slice(-8).toUpperCase()}
                  </Link>
                  {r.customerName && <span className="text-[15px] text-mid sm:text-[14px]">, {r.customerName}</span>}
                </div>
                <span className="shrink-0 text-[15px] text-mid sm:text-[13px]">{formatDateTime(r.createdAt)}</span>
              </div>

              <p className="mb-3 text-[15px] leading-snug font-semibold text-ink">{nextStep(extras(r))}</p>
              <p className="mb-2 text-[15px] leading-snug text-ink">
                <span className="text-mid">O cliente disse:</span> {r.reason}
              </p>
              {(r as { fotos?: string[] }).fotos?.length ? (
                <div className="mb-3">
                  <ReturnPhotos paths={(r as { fotos?: string[] }).fotos} size={72} />
                </div>
              ) : null}

              <ul className="mb-3 text-[15px] text-mid sm:text-[14px]">
                {r.items.map((it, i) => (
                  <li key={i}>
                    {it.quantity}× {it.productName}, {it.variant.size} · {it.variant.fabric}
                    {it.variant.colorName ? ` · ${it.variant.colorName}` : ''}
                  </li>
                ))}
              </ul>

              {r.status === 'solicitada' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setStatus(r, 'aprovada')}
                    disabled={busyId === r.id}
                    aria-busy={busyId === r.id || undefined}
                    className="flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 py-2 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/85 active:scale-[0.97] disabled:opacity-50"
                  >
                    <BusyLabel
                      busy={busyId === r.id && rejecting !== r.id}
                      idle={
                        <>
                          <IconCheck size={16} /> Aprovar
                        </>
                      }
                      busyText="Aprovando…"
                      spinner="none"
                    />
                  </button>
                  <button
                    id={`recusar-${r.id}`}
                    onClick={() => setRejecting(r.id)}
                    disabled={busyId === r.id || rejecting === r.id}
                    className="border flex min-h-12 items-center gap-2 rounded-full border-mist-d px-5 py-2 text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-50"
                  >
                    <IconX size={16} /> Recusar
                  </button>
                </div>
              )}
              {r.status === 'solicitada' && rejecting === r.id && (
                <RejectionForm
                  defeito={!!(r as { defeito?: boolean }).defeito}
                  busy={busyId === r.id}
                  onCancel={() => {
                    setRejecting(null);
                    // A caixa some com o foco dentro: volta para o Recusar (antes ia para o topo da página).
                    requestAnimationFrame(() =>
                      document.getElementById(`recusar-${r.id}`)?.focus({ preventScroll: true }),
                    );
                  }}
                  onConfirm={reason => setStatus(r, 'recusada', reason)}
                />
              )}
              {r.status === 'recusada' && (r as { motivoRecusa?: string }).motivoRecusa && (
                <p className="mt-1 text-[15px] text-mid sm:text-[14px]">
                  <span className="font-semibold text-ink">Motivo da recusa:</span>{' '}
                  {(r as { motivoRecusa?: string }).motivoRecusa}
                </p>
              )}

              {canChangeMethod(r) && (
                <div
                  role="radiogroup"
                  aria-label="Como as peças voltam"
                  className="mb-3 flex flex-wrap items-center gap-2"
                >
                  <span className="w-full text-[15px] font-semibold text-ink sm:text-[14px]">
                    Como as peças voltam para a loja:
                  </span>
                  {(['correios', 'uber', 'loja'] as const).map(v => {
                    const currentSnap = (extras(r).devolverPor ?? 'correios') === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={currentSnap}
                        disabled={busyId === r.id}
                        onClick={() => {
                          if (!currentSnap) {
                            void updateDoc(doc(db, 'returns', r.id), {
                              devolverPor: v,
                              updatedAt: serverTimestamp(),
                            }).catch(() => showToast('Não deu pra mudar agora.'));
                          }
                        }}
                        className={`border min-h-11 rounded-full px-4 text-[15px] transition-colors sm:text-[14px] ${currentSnap ? 'border-ink bg-ink font-semibold text-paper' : 'border-mist-d text-ink hover:border-ink'}`}
                      >
                        {METHOD_NAME[v]}
                      </button>
                    );
                  })}
                </div>
              )}

              {(r.status === 'aprovada' || extras(r).reversa || extras(r).coletaUber) && (
                <div className="-mt-1 mb-3">
                  {extras(r).devolverPor === 'uber' ? (
                    <UberPickupCard returnId={r.id} coleta={extras(r).coletaUber} saving={busyId === r.id} />
                  ) : extras(r).devolverPor === 'loja' ? (
                    (r.status === 'aprovada' || extras(r).recebidaEm) && (
                      <StoreCard
                        recebidaEm={extras(r).recebidaEm}
                        onReceber={() => receiveInStore(r)}
                        busy={busyId === r.id}
                      />
                    )
                  ) : (
                    <ReverseLogisticsCard returnId={r.id} reversa={extras(r).reversa} saving={busyId === r.id} />
                  )}
                </div>
              )}

              {extras(r).novos?.length ? (
                <div className="border border-mist mb-3 flex flex-col gap-1 rounded-xl px-4 py-3 text-[15px] text-mid sm:text-[12.5px]">
                  <p className="text-[15px] font-bold text-ink sm:text-[14px]">Peça nova</p>
                  {extras(r).novos!.map((n, i) => (
                    <p key={i} className="text-ink">
                      {n.quantity}× {n.productName}, {n.variant.size}
                      {n.variant.colorName ? ` · ${n.variant.colorName}` : ''}
                    </p>
                  ))}
                  <p>
                    {(extras(r).saldoCents ?? 0) > 0
                      ? `Cliente paga ${formatCurrency(extras(r).saldoCents!)} (diferença e frete)`
                      : (extras(r).saldoCents ?? 0) < 0
                        ? `Loja devolve ${formatCurrency(-extras(r).saldoCents!)} ao concluir`
                        : 'Nada a pagar'}
                    {extras(r).reenvioOrderId && (
                      <>
                        {' '}
                        ·{' '}
                        <Link
                          href={`/painel/pedidos/${extras(r).reenvioOrderId}`}
                          className="text-clay underline underline-offset-2"
                        >
                          pedido da peça nova
                        </Link>
                      </>
                    )}
                  </p>
                </div>
              ) : null}

              {r.status === 'concluida' && (r.type === 'devolucao' || (extras(r).saldoCents ?? 0) < 0) && (
                <RefundCard
                  returnId={r.id}
                  orderId={r.orderId}
                  items={r.items}
                  estorno={extras(r).estorno}
                  diferencaCents={r.type === 'troca' ? -(extras(r).saldoCents ?? 0) : undefined}
                />
              )}

              {r.status === 'aprovada' && r.type === 'devolucao' && (
                <p className="mb-2 text-[15px] leading-snug text-mid sm:text-[14px]">
                  Só conclua depois de conferir as peças: ao concluir, o dinheiro volta para o cliente.
                </p>
              )}
              {r.status === 'aprovada' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => concludeAndRestock(r, true)}
                    disabled={busyId === r.id}
                    aria-busy={busyId === r.id || undefined}
                    className="flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 py-2 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/85 active:scale-[0.97] disabled:opacity-50"
                  >
                    <BusyLabel
                      busy={busyId === r.id}
                      idle={
                        <>
                          <IconBox size={16} /> Concluir e repor estoque
                        </>
                      }
                      busyText="Concluindo…"
                      spinner="none"
                    />
                  </button>
                  <button
                    onClick={() => concludeAndRestock(r, false)}
                    disabled={busyId === r.id}
                    className="border min-h-12 rounded-full border-mist-d px-5 py-2 text-left text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-50"
                  >
                    Concluir sem repor (item com defeito)
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {hasMore && !loading && !loadError && (
        <button
          type="button"
          onClick={() => {
            setLoadingMore(true);
            setPageSize(n => n + PAGE);
          }}
          disabled={loadingMore}
          className="border border-mist bg-paper mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-[0.99] disabled:opacity-60 sm:text-[12px]"
        >
          {loadingMore ? (
            <>
              <span className="spinner-dark" />
              Carregando…
            </>
          ) : (
            'Carregar trocas mais antigas'
          )}
        </button>
      )}

      <Toast
        open={!!toast}
        className="above-panel-tabbar-toast fixed right-4 left-4 z-50 sm:right-6 sm:left-auto sm:max-w-sm"
      >
        {toast ? (
          <p className="rounded-xl bg-ink px-5 py-3 text-[15px] font-semibold text-paper shadow-lg sm:text-[13px]">
            {toast}
          </p>
        ) : null}
      </Toast>
    </div>
  );
}
