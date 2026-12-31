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
import { useEffect, useMemo, useState } from 'react';

import { ReturnsListSkeleton } from '@/components/panel/PanelAreaSkeletons';
import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { PanelToast } from '@/components/panel/PanelToast';
import { requestRefund } from '@/components/panel/RefundCard';
import { useAuth } from '@/components/providers/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconExchange } from '@/components/ui/Icon';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { notifyStock } from '@/lib/inventory/notifyStock';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { callApi } from '@/lib/platform/callApi';
import { QUEUED_TEXT } from '@/lib/platform/queuedWrite';
import type { ReplacementState } from '@/lib/returns/replacementState';
import { returnStatusBlock } from '@/lib/returns/returnStatus';
import { plural } from '@/lib/shared/plural';
import { staffActor } from '@/lib/staff/staffActor';
import type { ReturnRequest, ReturnStatus } from '@/types';

import { markReceived } from './markReceived';
import { ReturnCard, STATUS_LABEL, extras } from './ReturnCard';

const FILTERS: Array<{ key: ReturnStatus | 'todas'; label: string }> = [
  { key: 'todas', label: 'Todas' },
  { key: 'solicitada', label: 'Para responder' },
  { key: 'aprovada', label: 'Aprovadas' },
  { key: 'concluida', label: 'Concluídas' },
  { key: 'recusada', label: 'Recusadas' },
];

/** Aviso ao concluir a troca, pela situação do pedido da peça nova. */
const RELEASED: Record<ReplacementState, string> = {
  aguardando: 'Concluída. Envie a peça nova só depois que o cliente pagar.',
  venceu: 'Concluída, mas o cliente não pagou a peça nova a tempo.',
  pago: 'Concluída. A peça nova já pode ser enviada.',
  outro: 'Concluída.',
};

const PAGE = 30;
const OPEN_STATUSES: ReturnStatus[] = ['solicitada', 'aprovada'];

export default function ReturnsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ReturnStatus | 'todas'>('todas');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  // Objeto novo por aviso: o mesmo texto duas vezes recomeça a contagem.
  const [toast, setToast] = useState<{ msg: string } | null>(null);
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
        if (!snap.metadata.fromCache) setLoadError(false);
      },
      () => {
        setLoading(false);
        setLoadError(true);
      },
    );
  }, []);
  useEffect(() => {
    const gate = emptyGate(() => {
      setLoading(false);
      setLoadingMore(false);
      setLoadError(true);
    });
    const stop = onSnapshot(
      query(collection(db, 'returns'), orderBy('createdAt', 'desc'), limit(pageSize)),
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(snap.empty, snap)) return;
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
    return () => {
      gate.stop();
      stop();
    };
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
  const showToast = (msg: string) => setToast({ msg });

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
        const reason = returnStatusBlock(currentSnap.data()?.status as ReturnStatus | undefined, status);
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
        const { err } = await reship(r.id, 'POST');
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

  /** Pedido da peça nova: cria (POST) ou libera o envio (PATCH). */
  async function reship(id: string, method: 'POST' | 'PATCH'): Promise<{ err?: string; state?: ReplacementState }> {
    try {
      if (!auth.currentUser) return { err: 'Sua sessão expirou.' };
      const { res, data } = await callApi(`/api/painel/trocas/${id}/reenvio`, { method });
      return res.ok
        ? { state: data.situacao as ReplacementState | undefined }
        : { err: data.error ?? 'Tente de novo.' };
    } catch {
      return { err: 'Sem conexão.' };
    }
  }

  /** Pedido da peça nova que não foi criado ao aprovar, ou que venceu sem pagamento. */
  async function createReplacement(r: ReturnRequest) {
    setBusyId(r.id);
    const { err } = await reship(r.id, 'POST');
    const pays = (extras(r).saldoCents ?? 0) > 0;
    showToast(err ?? (pays ? 'Pedido criado. O cliente recebe um e-mail para pagar.' : 'Pedido da peça nova criado.'));
    setBusyId(null);
  }

  async function receiveInStore(r: ReturnRequest) {
    setBusyId(r.id);
    try {
      const how = await markReceived(r.id, () => notify(r));
      showToast(how === 'queued' ? QUEUED_TEXT : 'Recebida. O cliente recebe um e-mail.');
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
        cancelLabel: 'Ainda não',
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
        const blockReason = returnStatusBlock(current.data().status as ReturnStatus, 'concluida');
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
      if (restock) notifyStock(expandStockLines(r.items).map(l => l.productId));
      void notify(r);
      // Troca conferida: libera o envio da peça nova.
      if (extras(r).reenvioOrderId) {
        const { err, state } = await reship(r.id, 'PATCH');
        // Peça nova mais barata: a sobra volta por PIX na hora.
        const leftover = (extras(r).saldoCents ?? 0) < 0 ? await requestRefund(r.id, 'abacatepay') : null;
        showToast(
          err
            ? `Concluída, mas o envio da peça nova não foi liberado: ${err}`
            : leftover
              ? `Peça nova liberada, mas a diferença não voltou: ${leftover}`
              : RELEASED[state ?? 'outro'],
        );
        return;
      }
      // Devolução conferida: o dinheiro volta pela AbacatePay na hora (estorno
      // do total, ou PIX no CPF do cliente quando é só uma parte).
      if (r.type === 'devolucao') {
        const err = await requestRefund(r.id, 'abacatepay');
        // Antes a recusa caía no aviso de sucesso, e a loja achava que pagou.
        showToast(
          err
            ? `Concluída, mas o dinheiro ainda não voltou: ${err} Tente de novo em "Dinheiro a devolver".`
            : 'Concluída. O dinheiro está voltando para o cliente.',
        );
        return;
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
            className={`border flex min-h-12 shrink-0 items-center gap-1.5 px-3.5 py-1.5 text-[15px] font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.96] sm:text-[13px] ${filter === f.key ? 'border-ink bg-ink text-paper' : 'bg-paper border-mist text-mid hover:bg-warm'} rounded-full`}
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
              className="border border-mist mt-4 inline-flex min-h-12 items-center rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[12.5px]"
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
            <ReturnCard
              key={r.id}
              r={r}
              busy={busyId === r.id}
              rejecting={rejecting === r.id}
              onApprove={() => setStatus(r, 'aprovada')}
              onStartReject={() => setRejecting(r.id)}
              onCancelReject={() => {
                setRejecting(null);
                // A caixa some com o foco dentro: volta para o Recusar (antes ia para o topo da página).
                requestAnimationFrame(() => document.getElementById(`recusar-${r.id}`)?.focus({ preventScroll: true }));
              }}
              onReject={reason => setStatus(r, 'recusada', reason)}
              onChangeMethod={v =>
                void updateDoc(doc(db, 'returns', r.id), {
                  devolverPor: v,
                  updatedAt: serverTimestamp(),
                }).catch(() => showToast('Não deu pra mudar agora.'))
              }
              onReceive={() => receiveInStore(r)}
              onConclude={restock => concludeAndRestock(r, restock)}
              onCreateReplacement={() => void createReplacement(r)}
            />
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
          className="border border-mist bg-paper mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-[0.99] disabled:opacity-60 sm:text-[12px]"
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

      <PanelToast msg={toast?.msg} resetKey={toast} onDone={() => setToast(null)} check={false} />
    </div>
  );
}
