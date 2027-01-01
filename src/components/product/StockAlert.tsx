'use client';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { IconCheck } from '@/components/ui/Icon';
import { userMessage } from '@/lib/platform/userMessage';

interface RestockOption {
  id: string;
  label: string;
}

// "Avise-me quando chegar": aparece quando a variação está esgotada. O aviso
// é da variação (tamanho e cor) que o cliente quer; com mais de uma esgotada,
// ele escolhe. Quem está logado já vem com o e-mail preenchido.
export function StockAlert({
  productId,
  options,
  defaultVariantId,
}: {
  productId: string;
  options: RestockOption[];
  defaultVariantId?: string;
}) {
  const { user } = useAuth();
  const [variantId, setVariantId] = useState(defaultVariantId ?? options[0]?.id ?? '');
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');
  const value = touched ? email : (user?.email ?? '');
  // O formulário some ao confirmar: o foco vai para a confirmação, senão
  // quem usa teclado ou leitor de tela cai no topo da página.
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state === 'done') doneRef.current?.focus();
  }, [state]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean = value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('Confira o e-mail.');
      return;
    }
    setState('sending');
    setError('');
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(productId)}/restock-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean, variantId }),
      });
      if (!res.ok) {
        throw new Error((await res.json().catch(() => ({}))).error ?? 'Não deu para registrar agora. Tente de novo.');
      }
      setState('done');
    } catch (err) {
      setError(userMessage(err, 'Não deu para registrar agora. Tente de novo.'));
      setState('idle');
    }
  }

  if (state === 'done') {
    return (
      <div
        ref={doneRef}
        // Mesmo id do campo: o "Avise-me" da barra do celular traz até aqui.
        id={`alerta-${productId}`}
        tabIndex={-1}
        role="status"
        className="border flex animate-fade-in items-start gap-3 rounded-2xl border-emerald-200 bg-emerald-50/70 px-4 py-3.5 outline-none dark:border-emerald-500/30 dark:bg-emerald-500/[0.07]"
      >
        <IconCheck
          strokeWidth={2.5}
          strokeLinejoin="miter"
          className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400"
        />
        <p className="text-[13px] leading-snug text-ink">
          Pronto! Avisamos em <strong className="font-semibold break-all">{value.trim()}</strong> assim que
          {options.length > 1 ? (
            <>
              {' '}
              o <strong className="font-semibold">{options.find(o => o.id === variantId)?.label}</strong> voltar.
            </>
          ) : (
            ' voltar.'
          )}
        </p>
      </div>
    );
  }

  return (
    // id: o "Avise-me" dos favoritos abre a página direto aqui.
    <form
      id="avise-me"
      onSubmit={submit}
      noValidate
      className="border border-mist flex scroll-mt-28 flex-col gap-2.5 rounded-2xl bg-warm/40 p-4"
    >
      <div>
        <p className="text-[14px] font-semibold text-ink">Avise-me quando chegar</p>
        <p className="mt-0.5 text-[12.5px] text-mid">Mandamos um e-mail assim que voltar ao estoque. É um aviso só.</p>
      </div>
      {options.length > 1 && (
        <div role="radiogroup" aria-label="Qual você quer" className="flex flex-wrap gap-1.5">
          {options.map(o => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={variantId === o.id}
              onClick={() => setVariantId(o.id)}
              className={`border h-11 rounded-full px-4 text-[13px] font-medium transition-colors ${variantId === o.id ? 'border-ink bg-ink text-paper' : 'border-mist-d text-mid hover:border-ink hover:text-ink'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <label htmlFor={`alerta-${productId}`} className="sr-only">
          Seu e-mail
        </label>
        <input
          id={`alerta-${productId}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="seu@email.com"
          value={value}
          onChange={e => {
            setTouched(true);
            setEmail(e.target.value);
            setError('');
          }}
          aria-invalid={!!error}
          aria-describedby={error ? `alerta-${productId}-err` : undefined}
          className={`input min-w-0 flex-1 ${error ? '!border-red-400' : ''}`}
        />
        {/* Largura fixa: o spinner no lugar do texto não muda o botão. */}
        <button
          type="submit"
          disabled={state === 'sending'}
          className="btn-primary min-w-[5.5rem] shrink-0 justify-center"
        >
          {state === 'sending' ? (
            <>
              <span className="spinner h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Enviando</span>
            </>
          ) : (
            'Avisar'
          )}
        </button>
      </div>
      {error && (
        <p id={`alerta-${productId}-err`} role="alert" className="text-[12px] text-red-600">
          {error}
        </p>
      )}
    </form>
  );
}
