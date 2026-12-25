'use client';

import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconArrowRightShort } from '@/components/ui/Icon';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import {
  defaultReturnMethod,
  buildFinalReason,
  returnMethodOptions,
  returnWindow,
  type ReturnMethod,
} from '@/lib/returns/returnRequest';
import { TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

import { NewPieces, type Quote, type NewChoice } from './NewPieces';
import { METHOD_INFO, ReturnMethodPicker, ReturnPhotos, ReturnReasonFields, type Photo } from './ReturnFormParts';
import { ReturnStatus, type ReturnWithDetails } from './ReturnStatus';

type ReturnKind = 'troca' | 'devolucao' | 'defeito';
// Prazo vai até 23:59 de Brasília: a data é a de lá, em qualquer fuso.
const ddmm = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: TIME_ZONE });

/**
 * Troca ou devolução pelo próprio pedido: o cliente escolhe as peças e conta
 * o que houve; a loja aprova no painel. As peças voltam como o pedido
 * chegou (código dos Correios ou entregador da Uber) ou na loja, sem custo.
 */
export function ReturnRequestCard({
  order,
  user,
}: {
  order: Order;
  user: { uid: string; getIdToken: () => Promise<string> };
}) {
  const [requests, setRequests] = useState<ReturnWithDetails[] | null>(null);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ReturnKind>('troca');
  const [reason, setReason] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(order.items.map(i => [i.sku, order.items.length === 1 ? i.quantity : 0])),
  );
  const [sending, setSending] = useState(false);
  const formRef = useRef<HTMLElement>(null);
  const [error, setError] = useState('');
  const [unused, setUnused] = useState(false);
  // path: já enviada (um novo envio depois de um erro não sobe de novo).
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [method, setMethod] = useState<ReturnMethod>(() => defaultReturnMethod(order));
  const [exchange, setExchange] = useState<{ novos: NewChoice[]; cotacao: Quote | null; pronto: boolean }>({
    novos: [],
    cotacao: null,
    pronto: false,
  });

  async function addPhotos(files: File[]) {
    if (!files.length) return;
    setReadingPhoto(true);
    setError('');
    try {
      const { compressPhoto } = await import('@/lib/images/compressPhoto');
      const added: Array<{ blob: Blob; url: string }> = [];
      for (const f of files.slice(0, 4 - photos.length)) {
        if (!f.type.startsWith('image/')) continue;
        const blob = await compressPhoto(f);
        added.push({ blob, url: URL.createObjectURL(blob) });
      }
      setPhotos(prev => [...prev, ...added].slice(0, 4));
    } catch {
      setError('Não deu para ler uma das fotos. Tente outra.');
    } finally {
      setReadingPhoto(false);
    }
  }

  /**
   * Sobe as fotos pelo servidor, que confere o pedido e conta quantas o
   * cliente já mandou no dia, e devolve os caminhos no Storage.
   */
  async function uploadPhotos(): Promise<string[]> {
    if (!photos.length) return [];
    const token = await user.getIdToken();
    const uploads = await Promise.allSettled(
      photos.map(async (f, i) => {
        if (f.path) return f;
        const res = await fetch(`/api/orders/${order.id}/troca/fotos?n=${i}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
          body: f.blob,
        });
        const data = (await res.json().catch(() => ({}))) as { path?: string; error?: string };
        if (!res.ok || !data.path) {
          throw new Error(data.error || 'Não deu para enviar as fotos. Confira a conexão e tente de novo.');
        }
        return { ...f, path: data.path };
      }),
    );
    // Guarda as que subiram, mesmo se alguma falhou: o próximo envio só manda o resto.
    setPhotos(
      photos.map((f, i) => {
        const r = uploads[i];
        return r.status === 'fulfilled' ? r.value : f;
      }),
    );
    const failure = uploads.find(r => r.status === 'rejected');
    if (failure) throw failure.reason;
    return uploads.map(r => (r as PromiseFulfilledResult<{ path?: string }>).value.path!);
  }

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'returns'), where('orderId', '==', order.id), where('userId', '==', user.uid)),
        snap =>
          setRequests(
            snap.docs
              .map(d => ({ id: d.id, ...d.data() }) as ReturnWithDetails)
              .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
          ),
        () => setRequests([]),
      ),
    [order.id, user.uid],
  );

  if (requests === null) return null;
  const current = requests[0];
  const active = current && (current.status === 'solicitada' || current.status === 'aprovada');
  const windowInfo = returnWindow(order);
  const withinWindow = windowInfo.ok;
  const exchangeOk = windowInfo.ok && windowInfo.troca;
  // Passados os 7 dias, só sobra defeito.
  const kind: ReturnKind = exchangeOk ? type : 'defeito';
  // Quanto de cada peça ainda pode voltar: o que já foi trocado ou devolvido
  // (pedido não recusado) não volta de novo (o servidor confere também).
  const alreadyReturned = new Map<string, number>();
  for (const r of requests) {
    if (r.status === 'recusada') continue;
    for (const i of r.items ?? []) alreadyReturned.set(i.sku, (alreadyReturned.get(i.sku) ?? 0) + i.quantity);
  }
  const remainingQty = (sku: string, bought: number) => Math.max(0, bought - (alreadyReturned.get(sku) ?? 0));
  const remainingItems = order.items.filter(i => remainingQty(i.sku, i.quantity) > 0);

  // Faltou algo: o foco (e a tela) vai até o que falta, não só o aviso
  // vermelho perto do botão. No celular o formulário é longo e o campo
  // ficava lá em cima, fora da tela.
  function focusField(key: 'pecas' | 'motivo' | 'texto' | 'semuso') {
    requestAnimationFrame(() => {
      const box = formRef.current?.querySelector<HTMLElement>(`[data-campo="${key}"]`);
      const el = box?.matches('select, textarea, input, button')
        ? box
        : box?.querySelector<HTMLElement>('select, textarea, input, button');
      if (!el) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    });
  }

  async function send() {
    const items = remainingItems
      .map(i => ({ sku: i.sku, quantity: Math.min(qty[i.sku] ?? 0, remainingQty(i.sku, i.quantity)) }))
      .filter(i => i.quantity > 0);
    if (!items.length) {
      setError('Escolha pelo menos uma peça.');
      focusField('pecas');
      return;
    }
    const finalReason = buildFinalReason(kind, reasonCode || undefined, reason);
    if (!finalReason.ok) {
      setError(finalReason.error);
      focusField(reasonCode ? 'texto' : 'motivo');
      return;
    }
    if (kind !== 'defeito' && !unused) {
      setError('Confirme que as peças não foram lavadas nem usadas.');
      focusField('semuso');
      return;
    }
    if (kind !== 'devolucao' && !exchange.pronto) {
      setError('Escolha a peça nova e espere o valor ser calculado.');
      return;
    }
    setSending(true);
    setError('');
    try {
      let paths: string[];
      try {
        paths = await uploadPhotos();
      } catch (e) {
        setError(
          e instanceof TypeError || !(e instanceof Error)
            ? 'Não deu para enviar as fotos. Confira a conexão e tente de novo.'
            : e.message,
        );
        return;
      }
      const { res, data } = await callApi(`/api/orders/${order.id}/troca`, {
        method: 'POST',
        body: {
          type: kind === 'devolucao' ? 'devolucao' : 'troca',
          defeito: kind === 'defeito',
          semUso: kind !== 'defeito' && unused,
          motivo: reasonCode,
          reason: reason.trim(),
          devolverPor: method,
          items,
          ...(kind !== 'devolucao' ? { novos: exchange.novos } : {}),
          ...(paths.length ? { fotos: paths } : {}),
        },
      });
      if (!res.ok) setError(data.error ?? 'Não foi possível enviar agora. Tente de novo.');
      else setOpen(false);
    } catch {
      setError('Sem conexão. Tente de novo.');
    } finally {
      setSending(false);
    }
  }

  if (current && (active || ((current.status === 'concluida' || current.status === 'recusada') && !open))) {
    return (
      <ReturnStatus
        current={current}
        orderId={order.id}
        withinWindow={withinWindow}
        hasRemaining={remainingItems.length > 0}
        onReopen={() => setOpen(true)}
      />
    );
  }

  // Fora de qualquer prazo: nada aparece (dúvidas seguem pelo WhatsApp do pedido).
  if (!windowInfo.ok) return null;

  if (!open) {
    // Depois dos 7 dias só sobra defeito (CDC art. 26): fica disponível, mas discreto.
    if (!exchangeOk) {
      return (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center self-start text-[12px] text-faint underline underline-offset-2 transition-colors hover:text-mid"
        >
          Problema com o produto?
        </button>
      );
    }
    return <OpenRequestButton until={ddmm(windowInfo.trocaAte)} onOpen={() => setOpen(true)} />;
  }

  return (
    <section
      ref={formRef}
      className="border flex animate-fade-in flex-col gap-4 rounded-2xl border-ink/30 p-5"
      aria-label="Pedir troca ou devolução"
    >
      <h2 className="font-display text-[1.15rem] leading-tight font-normal text-ink">
        {kind === 'defeito' ? 'Problema com o produto' : 'Pedir troca ou devolução'}
      </h2>
      {exchangeOk && kind !== 'defeito' && (
        <div role="radiogroup" aria-label="O que você prefere" className="grid grid-cols-2 gap-2">
          {(
            [
              ['troca', 'Trocar'],
              ['devolucao', 'Devolver'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={kind === v}
              onClick={() => {
                setType(v);
                setReasonCode('');
              }}
              className={`border h-11 rounded-xl text-[13px] font-semibold transition-colors ${kind === v ? 'border-ink bg-ink text-paper' : 'border-mist text-ink hover:border-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {kind === 'defeito' && (
        <p className="text-[12.5px] leading-relaxed text-mid">
          Conte o que aconteceu e, se puder, mande fotos do problema.
        </p>
      )}
      <fieldset data-campo="pecas" className="flex flex-col gap-2">
        <legend className="mb-1 text-[12px] font-semibold text-mid">Quais peças?</legend>
        {remainingItems.map(i => {
          const max = remainingQty(i.sku, i.quantity);
          return (
            <label key={i.sku} className="flex items-center justify-between gap-3 text-[13px] text-ink">
              <span className="min-w-0">{i.productName}</span>
              <select
                value={Math.min(qty[i.sku] ?? 0, max)}
                onChange={e => setQty(q => ({ ...q, [i.sku]: Number(e.target.value) }))}
                aria-label={`Quantidade de ${i.productName}`}
                className="border border-mist bg-paper h-11 shrink-0 rounded-lg px-2 text-[13px]"
              >
                {Array.from({ length: max + 1 }, (_, n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </fieldset>
      {kind !== 'devolucao' && (
        <NewPieces
          order={order}
          qty={qty}
          defeito={kind === 'defeito'}
          getToken={() => user.getIdToken()}
          onChange={setExchange}
        />
      )}
      <ReturnReasonFields
        kind={kind}
        reasonCode={reasonCode}
        setReasonCode={setReasonCode}
        setError={setError}
        reason={reason}
        setReason={setReason}
      />
      {kind !== 'devolucao' && (
        <ReturnPhotos
          kind={kind}
          photos={photos}
          setPhotos={setPhotos}
          readingPhoto={readingPhoto}
          addPhotos={addPhotos}
        />
      )}
      {kind !== 'defeito' && (
        <label className="-my-3 flex items-start gap-2.5 py-3 text-[13px] leading-snug text-ink">
          <input
            data-campo="semuso"
            type="checkbox"
            checked={unused}
            onChange={e => setUnused(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-ink"
          />
          <span>As peças não foram lavadas nem usadas.</span>
        </label>
      )}
      {returnMethodOptions(order).length > 1 && (
        <ReturnMethodPicker options={returnMethodOptions(order)} method={method} setMethod={setMethod} />
      )}
      {error && (
        <p role="alert" className="text-[12.5px] text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError('');
          }}
          className="border border-mist h-11 rounded-full px-4 text-[13px] text-mid hover:border-ink"
        >
          Voltar
        </button>
        <button
          type="button"
          onClick={send}
          disabled={sending}
          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-clay active:scale-[0.98] disabled:opacity-60"
        >
          <BusyLabel busy={sending} idle="Enviar pedido" busyText="Enviando…" />
        </button>
      </div>
      <p className="text-[11.5px] text-faint">{METHOD_INFO[method].depois}</p>
      {exchangeOk && (
        <button
          type="button"
          onClick={() => {
            setType(kind === 'defeito' ? 'troca' : 'defeito');
            setReasonCode('');
            setError('');
          }}
          className="relative self-start text-[11.5px] text-faint underline underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-mid"
        >
          {kind === 'defeito' ? 'Voltar para troca ou devolução' : 'O produto veio com defeito?'}
        </button>
      )}
    </section>
  );
}

/** Cartão fechado: a seta diz que ele abre algo (sem ela parecia só um aviso). */
function OpenRequestButton({ until, onOpen }: { until: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="border border-mist group flex w-full items-center gap-3 rounded-2xl p-4 text-left transition-[border-color,transform] duration-150 hover:border-ink active:scale-[0.99] motion-reduce:active:scale-100"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-ink">Pedir troca ou devolução</span>
        <span className="mt-0.5 block text-[12.5px] text-mid">Até {until}, com as peças sem lavar e sem usar.</span>
      </span>
      <IconArrowRightShort
        size={14}
        strokeLinejoin="miter"
        className="shrink-0 text-faint transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-ink"
      />
    </button>
  );
}
