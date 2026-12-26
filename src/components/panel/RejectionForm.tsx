'use client';

import { useEffect, useRef, useState } from 'react';

import { BusyLabel } from '@/components/ui/BusyLabel';

/** Motivos prontos para recusar; o texto do vendedor completa (obrigatório). */
const REJECTION_REASONS = {
  comum: ['Fora do prazo de 7 dias', 'Peças lavadas ou com sinais de uso', 'Peça não é deste pedido', 'Outro motivo'],
  defeito: [
    'Fora do prazo de 90 dias',
    'Dano por uso ou lavagem, não de fabricação',
    'Não encontramos o defeito nas fotos',
    'Outro motivo',
  ],
} as const;

/**
 * Recusa com motivo: o vendedor escolhe o motivo e explica ao cliente (o
 * texto vai por e-mail e aparece no pedido). Antes um toque recusava sem
 * dizer nada ao cliente. O CDC exige informar o consumidor; no defeito
 * (art. 18), a recusa precisa de justificativa.
 */
export function RejectionForm({
  defeito,
  onConfirm,
  onCancel,
  busy,
}: {
  defeito: boolean;
  onConfirm: (chosen: string) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const detailsRef = useRef<HTMLTextAreaElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  // O Recusar que abriu esta caixa fica desabilitado e perde o foco: ele
  // passa para o primeiro motivo, em vez de cair no topo da página.
  useEffect(() => {
    firstRef.current?.focus({ preventScroll: true });
  }, []);
  const options = defeito ? REJECTION_REASONS.defeito : REJECTION_REASONS.comum;

  function handleConfirm() {
    if (!reason) {
      setError('Escolha o motivo da recusa.');
      return;
    }
    if (details.trim().length < 15) {
      setError('Explique ao cliente em poucas palavras (pelo menos 15 letras).');
      return;
    }
    onConfirm(reason === 'Outro motivo' ? details.trim() : `${reason}. ${details.trim()}`);
  }

  return (
    // Esc volta, como em qualquer caixa que se abre (fora enquanto recusa).
    <div
      role="group"
      aria-label="Recusar troca"
      onKeyDown={e => {
        if (e.key === 'Escape' && !busy) {
          e.stopPropagation();
          onCancel();
        }
      }}
      className="border mt-1 flex flex-col gap-3 rounded-xl border-red-200 bg-red-50/60 p-4"
    >
      <p className="text-[15px] font-semibold text-ink sm:text-[13px]">Por que a troca não pode ser feita?</p>
      <div role="radiogroup" aria-label="Motivo da recusa" className="flex flex-wrap gap-2">
        {options.map((m, i) => (
          <button
            key={m}
            ref={i === 0 ? firstRef : undefined}
            type="button"
            role="radio"
            aria-checked={reason === m}
            onClick={() => {
              setReason(m);
              setError('');
              // Motivo escolhido: o próximo passo é explicar. Com o texto
              // ainda vazio, o cursor já vai para a caixa.
              if (!details.trim()) detailsRef.current?.focus({ preventScroll: true });
            }}
            className={`border min-h-12 rounded-full px-4 text-[15px] transition-colors sm:min-h-8 sm:px-3 sm:text-[12px] ${reason === m ? 'border-ink bg-ink font-semibold text-paper' : 'border-mist bg-paper text-ink hover:border-ink'}`}
          >
            {m}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[15px] text-mid sm:text-[12px]">
          Explique ao cliente (ele recebe por e-mail e vê no pedido)
        </span>
        <textarea
          ref={detailsRef}
          value={details}
          onChange={e => {
            setDetails(e.target.value);
            setError('');
          }}
          rows={3}
          maxLength={500}
          placeholder={
            defeito
              ? 'Ex.: nas fotos, o furo tem bordas desgastadas de uso, não é costura aberta.'
              : 'Ex.: o pedido foi entregue em 02/11 e o prazo de troca acabou em 09/11.'
          }
          className="border border-mist bg-paper rounded-xl px-3 py-2 text-[15px] text-ink focus:border-ink focus:outline-none sm:text-[13px]"
        />
      </label>
      {defeito && (
        <p className="text-[15px] text-red-700 sm:text-[12px]">
          Defeito tem garantia de 90 dias (CDC art. 18): recuse só com justificativa clara. Na dúvida, aprove.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[15px] text-red-700 sm:text-[12px]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy}
          aria-busy={busy || undefined}
          className="min-h-12 rounded-full bg-red-600 px-5 py-2 text-[15px] font-bold text-white hover:bg-red-700 disabled:opacity-50 sm:min-h-0 sm:px-3.5 sm:text-[13px]"
        >
          <BusyLabel busy={busy} idle="Confirmar recusa" busyText="Recusando…" spinner="none" />
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="border border-mist min-h-12 rounded-full px-5 py-2 text-[15px] font-bold text-mid hover:bg-warm sm:min-h-0 sm:px-3.5 sm:text-[13px]"
        >
          Voltar
        </button>
      </div>
    </div>
  );
}
