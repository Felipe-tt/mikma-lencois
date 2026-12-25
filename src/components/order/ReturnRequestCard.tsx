'use client';

import { collection, onSnapshot, query, where } from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { callApi } from '@/lib/callApi';
import { db } from '@/lib/firebase/db';
import {
  MOTIVOS,
  devolucaoPadrao,
  motivoFinal,
  motivoPedeTexto,
  opcoesDevolucao,
  returnWindow,
  type DevolverPor,
} from '@/lib/returnRequest';
import { formatCurrency } from '@/lib/utils/format';
import type { Order, ReturnRequest } from '@/types';

import { NovasPecas, type Cotacao, type NovaEscolhida } from './NovasPecas';

type Devolucao = ReturnRequest & {
  defeito?: boolean;
  devolverPor?: DevolverPor;
  reversa?: { codigoObjeto: string; validade: string; entregueEm?: string };
  coletaUber?: { coletadoEm?: string; entregueEm?: string };
  recebidaEm?: string;
  saldoCents?: number;
  reenvioOrderId?: string;
  motivoRecusa?: string;
};
type Tipo = 'troca' | 'devolucao' | 'defeito';
// Prazo vai até 23:59 de Brasília: a data é a de lá, em qualquer fuso.
const ddmm = (d: Date) =>
  d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

const COMO: Record<DevolverPor, { titulo: string; texto: string; depois: string }> = {
  correios: {
    titulo: 'Pelos Correios',
    texto: 'Em qualquer agência, sem pagar.',
    depois: 'Aprovado, você recebe um código para postar nos Correios sem pagar nada.',
  },
  uber: {
    titulo: 'Buscamos na sua casa',
    texto: 'Um entregador da Uber vai até você, sem custo.',
    depois: 'Aprovado, a loja combina o horário com você e manda um entregador buscar, sem custo.',
  },
  loja: {
    titulo: 'Entrego na loja',
    texto: 'No balcão, quando puder.',
    depois: 'Aprovado, é só levar as peças na loja.',
  },
};

const dia = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/**
 * Troca ou devolução pelo próprio pedido: o cliente escolhe as peças e conta
 * o que houve; a loja aprova no painel. As peças voltam como o pedido
 * chegou (código dos Correios ou entregador da Uber) ou na loja, sem custo.
 */
export function ReturnRequestCard({
  order,
  user,
  whatsappHref,
}: {
  order: Order;
  user: { uid: string; getIdToken: () => Promise<string> };
  /** Link do WhatsApp da loja, para quando o prazo já passou. */
  whatsappHref?: string | null;
}) {
  const [requests, setRequests] = useState<Devolucao[] | null>(null);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<Tipo>('troca');
  const [reason, setReason] = useState('');
  const [motivo, setMotivo] = useState('');
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(order.items.map(i => [i.sku, order.items.length === 1 ? i.quantity : 0])),
  );
  const [sending, setSending] = useState(false);
  const formRef = useRef<HTMLElement>(null);
  const [error, setError] = useState('');
  const [semUso, setSemUso] = useState(false);
  // path: já enviada (um novo envio depois de um erro não sobe de novo).
  const [fotos, setFotos] = useState<Array<{ blob: Blob; url: string; path?: string }>>([]);
  const [lendoFoto, setLendoFoto] = useState(false);
  const [por, setPor] = useState<DevolverPor>(() => devolucaoPadrao(order));
  const [troca, setTroca] = useState<{ novos: NovaEscolhida[]; cotacao: Cotacao | null; pronto: boolean }>({
    novos: [],
    cotacao: null,
    pronto: false,
  });

  async function addFotos(files: File[]) {
    if (!files.length) return;
    setLendoFoto(true);
    setError('');
    try {
      const { compressPhoto } = await import('@/lib/images/compressPhoto');
      const novas: Array<{ blob: Blob; url: string }> = [];
      for (const f of files.slice(0, 4 - fotos.length)) {
        if (!f.type.startsWith('image/')) continue;
        const blob = await compressPhoto(f);
        novas.push({ blob, url: URL.createObjectURL(blob) });
      }
      setFotos(prev => [...prev, ...novas].slice(0, 4));
    } catch {
      setError('Não deu para ler uma das fotos. Tente outra.');
    } finally {
      setLendoFoto(false);
    }
  }

  /**
   * Sobe as fotos pelo servidor, que confere o pedido e conta quantas o
   * cliente já mandou no dia, e devolve os caminhos no Storage.
   */
  async function enviarFotos(): Promise<string[]> {
    if (!fotos.length) return [];
    const token = await user.getIdToken();
    const enviadas = await Promise.allSettled(
      fotos.map(async (f, i) => {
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
    setFotos(
      fotos.map((f, i) => {
        const r = enviadas[i];
        return r.status === 'fulfilled' ? r.value : f;
      }),
    );
    const falha = enviadas.find(r => r.status === 'rejected');
    if (falha) throw falha.reason;
    return enviadas.map(r => (r as PromiseFulfilledResult<{ path?: string }>).value.path!);
  }

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'returns'), where('orderId', '==', order.id), where('userId', '==', user.uid)),
        snap =>
          setRequests(
            snap.docs
              .map(d => ({ id: d.id, ...d.data() }) as Devolucao)
              .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
          ),
        () => setRequests([]),
      ),
    [order.id, user.uid],
  );

  if (requests === null) return null;
  const current = requests[0];
  const ativa = current && (current.status === 'solicitada' || current.status === 'aprovada');
  const janela = returnWindow(order);
  const noPrazo = janela.ok;
  const trocaOk = janela.ok && janela.troca;
  // Passados os 7 dias, só sobra defeito.
  const tipo: Tipo = trocaOk ? type : 'defeito';
  // Quanto de cada peça ainda pode voltar: o que já foi trocado ou devolvido
  // (pedido não recusado) não volta de novo (o servidor confere também).
  const jaVoltou = new Map<string, number>();
  for (const r of requests) {
    if (r.status === 'recusada') continue;
    for (const i of r.items ?? []) jaVoltou.set(i.sku, (jaVoltou.get(i.sku) ?? 0) + i.quantity);
  }
  const resta = (sku: string, comprado: number) => Math.max(0, comprado - (jaVoltou.get(sku) ?? 0));
  const pecasQueRestam = order.items.filter(i => resta(i.sku, i.quantity) > 0);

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
    const items = pecasQueRestam
      .map(i => ({ sku: i.sku, quantity: Math.min(qty[i.sku] ?? 0, resta(i.sku, i.quantity)) }))
      .filter(i => i.quantity > 0);
    if (!items.length) {
      setError('Escolha pelo menos uma peça.');
      focusField('pecas');
      return;
    }
    const conferido = motivoFinal(tipo, motivo || undefined, reason);
    if (!conferido.ok) {
      setError(conferido.error);
      focusField(motivo ? 'texto' : 'motivo');
      return;
    }
    if (tipo !== 'defeito' && !semUso) {
      setError('Confirme que as peças não foram lavadas nem usadas.');
      focusField('semuso');
      return;
    }
    if (tipo !== 'devolucao' && !troca.pronto) {
      setError('Escolha a peça nova e espere o valor ser calculado.');
      return;
    }
    setSending(true);
    setError('');
    try {
      let caminhos: string[];
      try {
        caminhos = await enviarFotos();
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
          type: tipo === 'devolucao' ? 'devolucao' : 'troca',
          defeito: tipo === 'defeito',
          semUso: tipo !== 'defeito' && semUso,
          motivo,
          reason: reason.trim(),
          devolverPor: por,
          items,
          ...(tipo !== 'devolucao' ? { novos: troca.novos } : {}),
          ...(caminhos.length ? { fotos: caminhos } : {}),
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

  if (current && (ativa || ((current.status === 'concluida' || current.status === 'recusada') && !open))) {
    const r = current.reversa;
    const porAtual = current.devolverPor ?? 'correios';
    const chegou = !!(r?.entregueEm || current.coletaUber?.entregueEm || current.recebidaEm);
    const texto =
      current.status === 'solicitada'
        ? 'Recebemos seu pedido. A loja responde em até 1 dia útil.'
        : current.status === 'aprovada'
          ? chegou
            ? 'As peças chegaram na loja. Estamos conferindo e já te avisamos.'
            : porAtual === 'uber'
              ? current.coletaUber
                ? current.coletaUber.coletadoEm
                  ? 'O entregador já pegou o pacote e está levando para a loja.'
                  : 'Um entregador da Uber está indo buscar as peças. Deixe o pacote pronto.'
                : 'Aprovado! A loja vai combinar o horário com você e mandar um entregador da Uber buscar as peças, sem custo.'
              : porAtual === 'loja'
                ? 'Aprovado! Leve as peças na loja quando puder, no horário de funcionamento.'
                : r
                  ? `Leve o pacote a qualquer agência dos Correios até ${dia(r.validade)} e informe o código abaixo. O envio é por nossa conta.`
                  : 'Aprovado! A loja vai gerar o código para você enviar pelos Correios sem custo.'
          : current.status === 'concluida'
            ? 'Concluído. Obrigado pela paciência.'
            : current.motivoRecusa
              ? `Não foi aprovado. Motivo: ${current.motivoRecusa}`
              : 'Não foi aprovado. Se tiver dúvida, fale com a loja.';
    return (
      <section className="border border-mist rounded-2xl p-5" aria-label="Troca ou devolução">
        <p className="text-[10.5px] font-bold tracking-[0.14em] text-faint uppercase">
          {current.defeito ? 'Troca por defeito' : current.type === 'troca' ? 'Troca' : 'Devolução'}
        </p>
        <p className="mt-1 text-[14px] leading-relaxed text-ink">{texto}</p>
        {current.status === 'aprovada' && r && !r.entregueEm && (
          <p className="mt-3 rounded-xl bg-warm px-3 py-2.5">
            <span className="block text-[11px] text-faint">Código de postagem dos Correios</span>
            <span className="font-mono text-[16px] font-bold tracking-wide text-ink">{r.codigoObjeto}</span>
          </p>
        )}
        {current.status === 'aprovada' && current.reenvioOrderId && (current.saldoCents ?? 0) > 0 && (
          <Link
            href={`/pedidos/${current.reenvioOrderId}`}
            className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-warm px-3 py-2.5 text-[13px] text-ink hover:bg-warm/70"
          >
            <span>Pague {formatCurrency(current.saldoCents!)} (diferença e frete) para receber a peça nova</span>
            <span className="shrink-0 font-semibold text-clay">Pagar</span>
          </Link>
        )}
        <Link
          href={`/pedidos/${order.id}/troca`}
          className="border mt-4 inline-flex h-11 items-center gap-1.5 rounded-full border-ink px-4 text-[13px] font-semibold text-ink transition-[background-color,color,transform] duration-150 hover:bg-ink hover:text-paper active:scale-[0.98]"
        >
          {current.status === 'aprovada' && r && !r.entregueEm ? 'Ver código e como enviar' : 'Acompanhar troca'}
        </Link>
        {current.status === 'recusada' && noPrazo && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-2 flex min-h-11 items-center text-[13px] font-semibold text-clay underline underline-offset-2 hover:text-clay-d"
          >
            Fazer uma nova solicitação
          </button>
        )}
        {/* Concluída e ainda no prazo: outra peça do pedido pode ter problema
            (antes só pelo WhatsApp). Só as peças que ainda não voltaram. */}
        {current.status === 'concluida' && noPrazo && pecasQueRestam.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-2 flex min-h-11 items-center text-[13px] font-semibold text-clay underline underline-offset-2 hover:text-clay-d"
          >
            Pedir troca de outra peça
          </button>
        )}
      </section>
    );
  }

  // Fora de qualquer prazo: nada aparece (dúvidas seguem pelo WhatsApp do pedido).
  if (!janela.ok) return null;

  if (!open) {
    // Depois dos 7 dias só sobra defeito (CDC art. 26): fica disponível, mas discreto.
    if (!trocaOk) {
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
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border border-mist w-full rounded-2xl p-4 text-left transition-[border-color,transform] duration-150 hover:border-ink active:scale-[0.99]"
      >
        <span className="block text-[14px] font-semibold text-ink">Pedir troca ou devolução</span>
        <span className="mt-0.5 block text-[12.5px] text-mid">
          Até {ddmm(janela.trocaAte)}, com as peças sem lavar e sem usar.
        </span>
      </button>
    );
  }

  return (
    <section
      ref={formRef}
      className="border flex animate-fade-in flex-col gap-4 rounded-2xl border-ink/30 p-5"
      aria-label="Pedir troca ou devolução"
    >
      <h2 className="font-display text-[1.15rem] leading-tight font-normal text-ink">
        {tipo === 'defeito' ? 'Problema com o produto' : 'Pedir troca ou devolução'}
      </h2>
      {trocaOk && tipo !== 'defeito' && (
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
              aria-checked={tipo === v}
              onClick={() => {
                setType(v);
                setMotivo('');
              }}
              className={`border h-11 rounded-xl text-[13px] font-semibold transition-colors ${tipo === v ? 'border-ink bg-ink text-paper' : 'border-mist text-ink hover:border-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {tipo === 'defeito' && (
        <p className="text-[12.5px] leading-relaxed text-mid">
          Conte o que aconteceu e, se puder, mande fotos do problema.
        </p>
      )}
      <fieldset data-campo="pecas" className="flex flex-col gap-2">
        <legend className="mb-1 text-[12px] font-semibold text-mid">Quais peças?</legend>
        {pecasQueRestam.map(i => {
          const max = resta(i.sku, i.quantity);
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
      {tipo !== 'devolucao' && (
        <NovasPecas
          order={order}
          qty={qty}
          defeito={tipo === 'defeito'}
          getToken={() => user.getIdToken()}
          onChange={setTroca}
        />
      )}
      <div className="flex flex-col gap-2">
        <span id="motivo-label" className="text-[12px] font-semibold text-mid">
          {tipo === 'defeito' ? 'Qual é o problema?' : 'Qual o motivo?'}
        </span>
        <div role="radiogroup" aria-labelledby="motivo-label" data-campo="motivo" className="flex flex-wrap gap-2">
          {MOTIVOS[tipo].map(m => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={motivo === m}
              onClick={() => {
                setMotivo(m);
                setError('');
              }}
              className={`border h-11 rounded-full px-3.5 text-[12.5px] transition-colors ${motivo === m ? 'border-ink bg-ink font-semibold text-paper' : 'border-mist text-ink hover:border-ink'}`}
            >
              {m}
            </button>
          ))}
        </div>
        {motivo === 'Não coube no colchão' && (
          <p className="text-[12px] leading-relaxed text-mid">
            Dica: meça a altura do colchão e confira no{' '}
            <Link href="/guia-de-tamanhos" className="text-clay underline underline-offset-2">
              guia de tamanhos
            </Link>{' '}
            antes de escolher o novo.
          </p>
        )}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] font-semibold text-mid">
          {motivo && motivoPedeTexto(motivo)
            ? tipo === 'defeito'
              ? 'Conte qual é o defeito'
              : 'Conte o que aconteceu'
            : 'Quer contar mais? (opcional)'}
        </span>
        <textarea
          data-campo="texto"
          value={reason}
          onChange={e => setReason(e.target.value)}
          rows={3}
          maxLength={600}
          placeholder={
            tipo === 'defeito'
              ? 'Ex.: o furo fica perto da barra'
              : motivo === 'Não coube no colchão'
                ? 'Ex.: o colchão tem 30 cm de altura, quero o de elástico maior'
                : 'Ex.: quero trocar pelo tamanho queen'
          }
          className="border border-mist bg-paper rounded-xl px-3 py-2.5 text-[14px] text-ink focus:border-ink focus:outline-none"
        />
      </label>
      {tipo !== 'devolucao' && (
        <div className="flex flex-col gap-2">
          <span className="text-[12px] font-semibold text-mid">
            Fotos {tipo === 'defeito' ? '(ajudam a resolver mais rápido)' : '(opcional)'}
          </span>
          <div className="flex flex-wrap gap-2">
            {fotos.map((f, i) => (
              <div key={f.url} className="relative h-16 w-16">
                <img
                  src={f.url}
                  alt={`Foto ${i + 1}`}
                  className="border border-mist h-16 w-16 rounded-lg object-cover"
                />
                <button
                  type="button"
                  aria-label={`Tirar a foto ${i + 1}`}
                  onClick={() => {
                    URL.revokeObjectURL(f.url);
                    setFotos(prev => prev.filter(x => x !== f));
                  }}
                  className="absolute -top-1.5 -right-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink text-[11px] leading-none text-paper after:absolute after:-inset-3"
                >
                  ×
                </button>
              </div>
            ))}
            {fotos.length < 4 && (
              <label className="border grid h-16 w-16 cursor-pointer place-items-center rounded-lg border-dashed border-mist-d text-faint transition-colors hover:border-ink hover:text-ink">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  disabled={lendoFoto}
                  onChange={e => {
                    const lista = [...(e.target.files ?? [])];
                    e.target.value = '';
                    void addFotos(lista);
                  }}
                  aria-label="Adicionar fotos"
                />
                {lendoFoto ? (
                  <>
                    <span className="spinner h-4 w-4 text-ink" aria-hidden="true" />
                    <span className="sr-only" role="status">
                      Preparando a foto…
                    </span>
                  </>
                ) : (
                  <svg
                    aria-hidden="true"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                )}
              </label>
            )}
          </div>
          <span className="text-[11px] text-faint">Até 4 fotos.</span>
        </div>
      )}
      {tipo !== 'defeito' && (
        <label className="-my-3 flex items-start gap-2.5 py-3 text-[13px] leading-snug text-ink">
          <input
            data-campo="semuso"
            type="checkbox"
            checked={semUso}
            onChange={e => setSemUso(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-ink"
          />
          <span>As peças não foram lavadas nem usadas.</span>
        </label>
      )}
      {opcoesDevolucao(order).length > 1 && (
        <div className="flex flex-col gap-2">
          <span id="devolver-label" className="text-[12px] font-semibold text-mid">
            Como devolver as peças?
          </span>
          <div role="radiogroup" aria-labelledby="devolver-label" className="grid grid-cols-2 gap-2">
            {opcoesDevolucao(order).map(v => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={por === v}
                onClick={() => setPor(v)}
                className={`border rounded-xl px-3 py-2.5 text-left transition-colors ${por === v ? 'border-ink bg-warm/60' : 'border-mist hover:border-ink'}`}
              >
                <span className="block text-[13px] font-semibold text-ink">{COMO[v].titulo}</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-mid">{COMO[v].texto}</span>
              </button>
            ))}
          </div>
        </div>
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
      <p className="text-[11.5px] text-faint">{COMO[por].depois}</p>
      {trocaOk && (
        <button
          type="button"
          onClick={() => {
            setType(tipo === 'defeito' ? 'troca' : 'defeito');
            setMotivo('');
            setError('');
          }}
          className="relative self-start text-[11.5px] text-faint underline underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-mid"
        >
          {tipo === 'defeito' ? 'Voltar para troca ou devolução' : 'O produto veio com defeito?'}
        </button>
      )}
    </section>
  );
}
