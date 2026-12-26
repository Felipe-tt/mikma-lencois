'use client';

import Link from 'next/link';
import type { Dispatch, SetStateAction } from 'react';

import { IconArrowRightShort, IconPlus } from '@/components/ui/Icon';
import { REASONS, reasonNeedsText, type ReturnMethod } from '@/lib/returns/returnRequest';

import { returnMoneyText } from './returnMoney';

// Partes do formulário de troca (ReturnRequestCard): motivo, fotos e como devolver.

export interface Photo {
  blob: Blob;
  url: string;
  path?: string;
}

export const METHOD_INFO: Record<ReturnMethod, { titulo: string; texto: string; depois: string }> = {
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

/** Fotos das peças (até 4), com a prévia e o botão de tirar cada uma. */
export function ReturnPhotos({
  kind,
  photos,
  setPhotos,
  readingPhoto,
  addPhotos,
}: {
  kind: 'troca' | 'devolucao' | 'defeito';
  photos: Photo[];
  setPhotos: Dispatch<SetStateAction<Photo[]>>;
  readingPhoto: boolean;
  addPhotos: (files: File[]) => Promise<void>;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[12px] font-semibold text-mid">
        Fotos {kind === 'defeito' ? '(ajudam a resolver mais rápido)' : '(opcional)'}
      </span>
      <div className="flex flex-wrap gap-2">
        {photos.map((f, i) => (
          <div key={f.url} className="relative h-16 w-16">
            <img src={f.url} alt={`Foto ${i + 1}`} className="border border-mist h-16 w-16 rounded-lg object-cover" />
            <button
              type="button"
              aria-label={`Tirar a foto ${i + 1}`}
              onClick={() => {
                URL.revokeObjectURL(f.url);
                setPhotos(prev => prev.filter(x => x !== f));
              }}
              className="absolute -top-1.5 -right-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink text-[11px] leading-none text-paper after:absolute after:-inset-3"
            >
              ×
            </button>
          </div>
        ))}
        {photos.length < 4 && (
          <label className="border grid h-16 w-16 cursor-pointer place-items-center rounded-lg border-dashed border-mist-d text-faint transition-colors hover:border-ink hover:text-ink">
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              disabled={readingPhoto}
              onChange={e => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                void addPhotos(files);
              }}
              aria-label="Adicionar fotos"
            />
            {readingPhoto ? (
              <>
                <span className="spinner h-4 w-4 text-ink" aria-hidden="true" />
                <span className="sr-only" role="status">
                  Preparando a foto…
                </span>
              </>
            ) : (
              <IconPlus size={20} strokeLinejoin="miter" />
            )}
          </label>
        )}
      </div>
      <span className="text-[11px] text-faint">Até 4 fotos.</span>
    </div>
  );
}

/** Escolha de como as peças voltam para a loja. */
export function ReturnMethodPicker({
  options,
  method,
  setMethod,
}: {
  options: ReturnMethod[];
  method: ReturnMethod;
  setMethod: (m: ReturnMethod) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span id="devolver-label" className="text-[12px] font-semibold text-mid">
        Como devolver as peças?
      </span>
      <div role="radiogroup" aria-labelledby="devolver-label" className="grid grid-cols-2 gap-2">
        {options.map(v => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={method === v}
            onClick={() => setMethod(v)}
            className={`border rounded-xl px-3 py-2.5 text-left transition-colors ${method === v ? 'border-ink bg-warm/60' : 'border-mist hover:border-ink'}`}
          >
            <span className="block text-[13px] font-semibold text-ink">{METHOD_INFO[v].titulo}</span>
            <span className="mt-0.5 block text-[11.5px] leading-snug text-mid">{METHOD_INFO[v].texto}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

type Kind = 'troca' | 'devolucao' | 'defeito';

function textLabel(kind: Kind, reasonCode: string): string {
  if (!reasonCode || !reasonNeedsText(reasonCode)) return 'Quer contar mais? (opcional)';
  return kind === 'defeito' ? 'Conte qual é o defeito' : 'Conte o que aconteceu';
}

function textPlaceholder(kind: Kind, reasonCode: string): string {
  if (kind === 'defeito') return 'Ex.: o furo fica perto da barra';
  return reasonCode === 'Não coube no colchão'
    ? 'Ex.: o colchão tem 30 cm de altura, quero o de elástico maior'
    : 'Ex.: quero trocar pelo tamanho queen';
}

/** Motivo (atalhos) e o texto livre do que aconteceu. */
export function ReturnReasonFields({
  kind,
  reasonCode,
  setReasonCode,
  setError,
  reason,
  setReason,
}: {
  kind: Kind;
  reasonCode: string;
  setReasonCode: (v: string) => void;
  setError: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
}) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <span id="motivo-label" className="text-[12px] font-semibold text-mid">
          {kind === 'defeito' ? 'Qual é o problema?' : 'Qual o motivo?'}
        </span>
        <div role="radiogroup" aria-labelledby="motivo-label" data-campo="motivo" className="flex flex-wrap gap-2">
          {REASONS[kind].map(m => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={reasonCode === m}
              onClick={() => {
                setReasonCode(m);
                setError('');
              }}
              className={`border h-11 rounded-full px-3.5 text-[12.5px] transition-colors ${reasonCode === m ? 'border-ink bg-ink font-semibold text-paper' : 'border-mist text-ink hover:border-ink'}`}
            >
              {m}
            </button>
          ))}
        </div>
        {reasonCode === 'Não coube no colchão' && (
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
        <span className="text-[12px] font-semibold text-mid">{textLabel(kind, reasonCode)}</span>
        <textarea
          data-campo="texto"
          value={reason}
          onChange={e => setReason(e.target.value)}
          rows={3}
          maxLength={600}
          placeholder={textPlaceholder(kind, reasonCode)}
          className="border border-mist bg-paper rounded-xl px-3 py-2.5 text-[14px] text-ink focus:border-ink focus:outline-none"
        />
      </label>
    </>
  );
}

/** Cartão fechado: a seta diz que ele abre algo (sem ela parecia só um aviso). */
export function OpenRequestButton({ until, onOpen }: { until: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="border border-mist group flex w-full items-center gap-3 rounded-2xl p-4 text-left transition-[border-color,scale] duration-150 hover:border-ink active:scale-[0.99] motion-reduce:active:scale-100"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-ink">Pedir troca ou devolução</span>
        <span className="mt-0.5 block text-[12.5px] text-mid">Até {until}, com as peças sem lavar e sem usar.</span>
      </span>
      <IconArrowRightShort
        size={14}
        strokeLinejoin="miter"
        className="shrink-0 text-faint transition-[translate,color] duration-150 group-hover:translate-x-0.5 group-hover:text-ink"
      />
    </button>
  );
}

/** Voltou do rascunho: o texto ficou, as fotos não (não cabem na aba). */
export function LostPhotosNote() {
  return (
    <p className="-mb-2 text-[12px] leading-relaxed text-mid">
      Guardamos o que você já tinha preenchido. As fotos precisam ser escolhidas de novo.
    </p>
  );
}

/**
 * Embaixo do Enviar: quando a loja responde, como as peças voltam e, na
 * devolução, quando o dinheiro volta (antes só dizia do código dos Correios).
 */
export function NextSteps({ method, refund, card }: { method: ReturnMethod; refund: boolean; card: boolean }) {
  return (
    <p className="text-[12px] leading-relaxed text-mid">
      A loja responde em até 1 dia útil, por e-mail e aqui no pedido. {METHOD_INFO[method].depois}
      {refund && ` ${returnMoneyText({ type: 'devolucao', status: 'solicitada' }, { card: false, arrived: false })}`}
      {refund && card && ' No cartão, pode aparecer só na fatura seguinte.'}
    </p>
  );
}
