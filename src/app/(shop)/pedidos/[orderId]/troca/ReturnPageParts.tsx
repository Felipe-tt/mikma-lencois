'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

import type { ReturnMoney } from '@/components/order/returnMoney';
import { ReturnPhotos } from '@/components/order/ReturnPhotos';
import { BusinessHoursCard } from '@/components/storefront/BusinessHoursCard';
import { BackLink } from '@/components/ui/BackLink';
import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';
import { IconCheck } from '@/components/ui/Icon';
import { Thumb } from '@/components/ui/Thumb';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { REPLACEMENT_EXPIRED, useReplacementOrder, type Replacement } from '@/lib/hooks/useReplacementOrder';
import type { UberPickup, ReturnMethod } from '@/lib/returns/returnSteps';
import { formatCurrency, formatDayMonth, TIME_ZONE } from '@/lib/utils/format';
import type { ReturnRequest } from '@/types';

// Seções da página da troca (page.tsx): coleta, loja, código e peças.

export type ReturnWithDetails = ReturnRequest & {
  defeito?: boolean;
  fotos?: string[];
  reversa?: { codigoObjeto: string; validade: string; createdAt?: string; postadoEm?: string; entregueEm?: string };
  devolverPor?: ReturnMethod;
  coletaUber?: UberPickup;
  recebidaEm?: string;
  novos?: Array<{
    sku: string;
    productName: string;
    quantity: number;
    image?: string;
    variant: { size: string; fabric: string; color: string; colorName?: string };
  }>;
  saldoCents?: number;
  freteCents?: number;
  reenvioOrderId?: string;
  motivoRecusa?: string;
  estorno?: ReturnMoney['estorno'];
};

export interface StoreInfo {
  endereco: string;
  mapa: string;
  horario?: string;
  fuso?: string;
  fimDeAno?: string;
}

export const longDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00-03:00`).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    timeZone: TIME_ZONE,
  });

export function CourierCard({ u }: { u: UberPickup }) {
  return (
    <section
      aria-label="Entregador da Uber"
      className="border border-mist flex flex-col gap-4 rounded-3xl bg-warm/60 p-5 sm:flex-row sm:items-center sm:p-6"
    >
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-faint">Coleta pela Uber</p>
        <p className="mt-1 text-[15px] leading-snug text-ink">
          {u.coletadoEm ? 'O pacote está a caminho da loja.' : 'Veja no mapa quando o entregador vai chegar.'}
        </p>
      </div>
      <a
        href={u.trackingUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-[13px] font-semibold text-paper transition-[background-color,scale] duration-150 hover:bg-clay active:scale-[0.98]"
      >
        Acompanhar o entregador
        <span className="sr-only">(abre em outra aba)</span>
      </a>
    </section>
  );
}

export function StoreCard({ store, short }: { store: StoreInfo; short: string }) {
  return (
    <section aria-labelledby="onde-entregar" className="flex flex-col gap-3">
      <h2 id="onde-entregar" className="font-display text-[1.15rem] leading-tight font-normal text-ink">
        Onde entregar
      </h2>
      <div className="border border-mist flex flex-col gap-3 rounded-2xl p-5 sm:flex-row sm:items-center">
        <p className="flex-1 text-[15px] leading-snug text-ink">{store.endereco}</p>
        <a href={store.mapa} target="_blank" rel="noopener noreferrer" className="btn-outline self-start sm:self-auto">
          Ver no mapa
        </a>
      </div>
      {store.horario && (
        <BusinessHoursCard businessHours={store.horario} timezone={store.fuso} holidayHours={store.fimDeAno} />
      )}
      <p className="text-[12.5px] leading-relaxed text-faint">
        Leve as peças embaladas e diga o número do pedido (#{short}) no balcão.
      </p>
    </section>
  );
}

export function PostCode({ r }: { r: NonNullable<ReturnWithDetails['reversa']> }) {
  return (
    <section
      aria-label="Código de postagem"
      className="flex flex-col gap-4 rounded-3xl border-2 border-dashed border-clay-l/60 bg-warm/60 p-5 sm:p-7"
    >
      <div className="flex flex-col gap-1">
        <p className="text-[13px] text-faint">Código de postagem dos Correios</p>
        <p className="font-mono text-[1.6rem] font-bold tracking-[0.08em] break-all text-ink select-all sm:text-[2rem]">
          {r.codigoObjeto}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <CopyCode code={r.codigoObjeto} />
        <p className="text-[13px] text-mid">
          Válido até <strong className="font-semibold text-ink">{formatDayMonth(r.validade)}</strong>
        </p>
      </div>
      <p className="text-[12.5px] leading-relaxed text-faint">
        Os Correios também mandaram este código para o seu e-mail. Não precisa imprimir nada.
      </p>
    </section>
  );
}

export function HowToSend({ r }: { r: ReturnWithDetails['reversa'] }) {
  return (
    <section aria-labelledby="como-enviar" className="flex flex-col gap-4">
      <h2 id="como-enviar" className="font-display text-[1.15rem] leading-tight font-normal text-ink">
        Como enviar
      </h2>
      <ol className="flex flex-col gap-4">
        {[
          [
            'Embale as peças',
            'Em qualquer caixa ou saco bem fechado. Se ainda tiver a etiqueta e a embalagem original, melhor.',
          ],
          ['Leve a uma agência dos Correios', `Qualquer agência do Brasil, até ${formatDayMonth(r?.validade)}.`],
          ['Informe o código no balcão', 'O atendente imprime a etiqueta. Você não paga nada e recebe o comprovante.'],
        ].map(([title, body], i) => (
          <li key={title} className="grid grid-cols-[28px_1fr] gap-3">
            <span className="tabular-nums grid h-7 w-7 place-items-center rounded-full bg-ink text-[12px] font-bold text-paper">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-ink">{title}</p>
              <p className="text-[13.5px] leading-relaxed text-mid">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const REPLACEMENT_CANCELLED = 'A peça nova foi cancelada. Para outra peça ou sobre o valor, fale com a loja.';

/** Diferença da peça nova: pagar, já paga, vencida ou ainda sem pedido. */
function ReplacementPayment({ t, replacement }: { t: ReturnWithDetails; replacement: Replacement | null }) {
  if (!t.reenvioOrderId) {
    return t.status === 'solicitada'
      ? 'O PIX aparece aqui quando a troca for aprovada.'
      : 'A loja está separando a peça nova. O PIX aparece aqui em seguida.';
  }
  if (!replacement) return null;
  if (replacement.state === 'venceu') return REPLACEMENT_EXPIRED;
  if (replacement.state !== 'aguardando') return 'Já paga.';
  return (
    <>
      <Link href={`/pedidos/${replacement.orderId}`} className="font-semibold text-clay underline underline-offset-2">
        Pagar por PIX
      </Link>
      {replacement.payBy ? ` até ${formatDayMonth(replacement.payBy)}.` : '.'}
    </>
  );
}

/** Quando a peça nova sai. */
function whenItShips(concluded: boolean, replacement: Replacement | null): string {
  if (replacement?.state === 'venceu') return '';
  if (!concluded) return 'Ela é enviada assim que as peças antigas chegarem e forem conferidas.';
  return replacement?.state === 'aguardando' ? 'Ela é enviada assim que o pagamento for confirmado.' : '';
}

export function NewPieceSection({ t }: { t: ReturnWithDetails & { novos: NonNullable<ReturnWithDetails['novos']> } }) {
  const replacement = useReplacementOrder(t.reenvioOrderId);
  return (
    <section aria-labelledby="peca-nova" className="flex flex-col gap-3">
      <h2 id="peca-nova" className="font-display text-[1.15rem] leading-tight font-normal text-ink">
        Peça nova
      </h2>
      <ul className="border border-mist divide-y divide-mist rounded-2xl">
        {t.novos.map(n => (
          <li key={n.sku} className="flex items-center gap-3 p-4">
            {n.image ? (
              <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-warm">
                <Thumb src={n.image} sizes="48px" />
              </span>
            ) : (
              <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg bg-warm" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[14px] leading-snug text-ink">{n.productName}</p>
              <p className="text-[12.5px] text-faint">{variantLabel(n.variant)}</p>
            </div>
            <span className="tabular-nums shrink-0 text-[13px] text-mid">{n.quantity}×</span>
          </li>
        ))}
      </ul>
      {replacement?.state === 'cancelado' && (
        <p className="text-[13.5px] leading-relaxed text-mid">{REPLACEMENT_CANCELLED}</p>
      )}
      {t.status !== 'recusada' && replacement?.state !== 'cancelado' && (
        <p className="text-[13.5px] leading-relaxed text-mid">
          {(t.saldoCents ?? 0) > 0 ? (
            <>
              Diferença e frete do novo envio: <strong className="text-ink">{formatCurrency(t.saldoCents!)}</strong>.{' '}
              <ReplacementPayment t={t} replacement={replacement} />
            </>
          ) : (t.saldoCents ?? 0) < 0 ? (
            <>
              A peça nova sai mais barata: devolvemos{' '}
              <strong className="text-ink">{formatCurrency(-t.saldoCents!)}</strong> por PIX quando as peças chegarem.
            </>
          ) : (
            'Sem custo para você.'
          )}{' '}
          {whenItShips(t.status === 'concluida', replacement)}
        </p>
      )}
    </section>
  );
}

export function ReturnedPieces({ t, photos }: { t: ReturnWithDetails; photos: Map<string, string | undefined> }) {
  return (
    <section aria-labelledby="pecas" className="flex flex-col gap-3">
      <h2 id="pecas" className="font-display text-[1.15rem] leading-tight font-normal text-ink">
        {t.status === 'recusada'
          ? 'Peças da solicitação'
          : t.type === 'troca'
            ? 'Peças que voltam'
            : 'Peças devolvidas'}
      </h2>
      <ul className="border border-mist divide-y divide-mist rounded-2xl">
        {t.items.map(i => {
          const photo = photos.get(i.sku);
          const v = variantLabel(i.variant);
          return (
            <li key={i.sku} className="flex items-center gap-3 p-4">
              {photo ? (
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-warm">
                  <Thumb src={photo} sizes="48px" />
                </span>
              ) : (
                <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg bg-warm" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[14px] leading-snug text-ink">{i.productName}</p>
                {v && <p className="text-[12.5px] text-faint">{v}</p>}
              </div>
              <span className="tabular-nums shrink-0 text-[13px] text-mid">{i.quantity}×</span>
            </li>
          );
        })}
      </ul>
      <ReturnPhotos paths={t.fotos} />
      {t.reason && t.reason !== 'Desistiu da compra.' && (
        <p className="text-[13.5px] leading-relaxed text-mid">
          <span className="text-faint">Motivo:</span> {t.reason}
        </p>
      )}
    </section>
  );
}

function CopyCode({ code }: { code: string }) {
  // Clicar de novo reinicia o tempo; o aviso vai na região viva abaixo.
  const { copied, failed, message, copy } = useCopyStatus(1800);
  const state = copied ? 'copied' : failed ? 'failed' : 'idle';
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          await copy(code, 'code', { ok: 'Código copiado', fail: 'Não deu para copiar. Selecione o código e copie.' });
        }}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[13px] font-semibold text-paper transition-[background-color,scale] duration-150 hover:bg-clay active:scale-[0.98]"
      >
        {state === 'copied' && <IconCheck size={13} strokeWidth={3} className="animate-fade-in" />}
        {state === 'copied' ? 'Código copiado' : state === 'failed' ? 'Selecione e copie' : 'Copiar código'}
      </button>
      <CopyStatus message={message} />
    </>
  );
}

/** Moldura da página: o mesmo cabeçalho e a mesma largura da página do pedido. */
export function ReturnFrame({
  orderId,
  title,
  intro,
  children,
}: {
  orderId: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <BackLink href={`/pedidos/${orderId}`}>Pedido #{orderId.slice(-8).toUpperCase()}</BackLink>
          <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-balance text-ink sm:text-4xl">
            {title}
          </h1>
          {intro}
        </div>
      </div>
      <div className="container-shop py-6 sm:py-8">{children}</div>
    </div>
  );
}

/** Andamento e envio à esquerda, peças e ajuda ao lado (embaixo, no celular). */
export const RETURN_GRID =
  'grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10 imenso:grid-cols-[minmax(0,1fr)_460px]';

/** Esqueleto com as medidas da página pronta. */
export function ReturnSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Carregando a troca</span>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <span className="skeleton mb-5 block h-4 w-28" />
          <span className="skeleton block h-[2rem] w-64 sm:h-10 sm:w-80" />
          <span className="skeleton mt-3 block h-4 w-full max-w-[56ch]" />
        </div>
      </div>
      <div className={`container-shop py-6 sm:py-8 ${RETURN_GRID}`}>
        <div className="flex flex-col gap-8">
          <div className="grid grid-cols-4 gap-1">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="flex flex-col items-center gap-2">
                <span className="skeleton h-7 w-7 !rounded-full" />
                <span className="skeleton h-2.5 w-12" />
              </div>
            ))}
          </div>
          <span className="skeleton h-40 !rounded-3xl" />
        </div>
        <span className="skeleton h-40 !rounded-2xl" />
      </div>
    </div>
  );
}
