'use client';

import { useEffect, useRef, useState } from 'react';

import { BusyLabel } from '@/components/ui/BusyLabel';

/** Motivos prontos para recusar; o texto do vendedor completa (obrigatório). */
const MOTIVOS_RECUSA = {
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
export function RecusaForm({
  defeito,
  onConfirm,
  onCancel,
  busy,
}: {
  defeito: boolean;
  onConfirm: (motivo: string) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [motivo, setMotivo] = useState('');
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const textoRef = useRef<HTMLTextAreaElement>(null);
  const primeiroRef = useRef<HTMLButtonElement>(null);
  // O Recusar que abriu esta caixa fica desabilitado e perde o foco: ele
  // passa para o primeiro motivo, em vez de cair no topo da página.
  useEffect(() => {
    primeiroRef.current?.focus({ preventScroll: true });
  }, []);
  const opcoes = defeito ? MOTIVOS_RECUSA.defeito : MOTIVOS_RECUSA.comum;

  function confirmar() {
    if (!motivo) {
      setErro('Escolha o motivo da recusa.');
      return;
    }
    if (texto.trim().length < 15) {
      setErro('Explique ao cliente em poucas palavras (pelo menos 15 letras).');
      return;
    }
    onConfirm(motivo === 'Outro motivo' ? texto.trim() : `${motivo}. ${texto.trim()}`);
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
        {opcoes.map((m, i) => (
          <button
            key={m}
            ref={i === 0 ? primeiroRef : undefined}
            type="button"
            role="radio"
            aria-checked={motivo === m}
            onClick={() => {
              setMotivo(m);
              setErro('');
              // Motivo escolhido: o próximo passo é explicar. Com o texto
              // ainda vazio, o cursor já vai para a caixa.
              if (!texto.trim()) textoRef.current?.focus({ preventScroll: true });
            }}
            className={`border h-8 rounded-full px-3 text-[13px] transition-colors sm:text-[12px] ${motivo === m ? 'border-ink bg-ink font-semibold text-paper' : 'border-mist bg-paper text-ink hover:border-ink'}`}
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
          ref={textoRef}
          value={texto}
          onChange={e => {
            setTexto(e.target.value);
            setErro('');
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
      {erro && (
        <p role="alert" className="text-[15px] text-red-700 sm:text-[12px]">
          {erro}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={confirmar}
          disabled={busy}
          aria-busy={busy || undefined}
          className="rounded-full bg-red-600 px-3.5 py-2 text-[15px] font-bold text-white hover:bg-red-700 disabled:opacity-50 sm:text-[13px]"
        >
          <BusyLabel busy={busy} idle="Confirmar recusa" busyText="Recusando…" spinner="none" />
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="border border-mist rounded-full px-3.5 py-2 text-[15px] font-bold text-mid hover:bg-warm sm:text-[13px]"
        >
          Voltar
        </button>
      </div>
    </div>
  );
}
