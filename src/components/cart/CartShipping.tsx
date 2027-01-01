'use client';
import { doc, getDoc } from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';

import { readTypedCep, saveTypedCep } from '@/lib/cart/cartCep';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import { maskInput } from '@/lib/shared/maskInput';
import { maskCep, onlyDigits } from '@/lib/shared/masks';
import { estimatedDate } from '@/lib/shipping/deliveryDate';
import type { ShippingOption } from '@/lib/shipping/types';
import { formatCurrency } from '@/lib/utils/format';

interface Quote {
  option: ShippingOption | null;
  pickup: boolean;
}

const when = (o: ShippingOption) =>
  o.whenLabel ?? (o.estimatedDays === 0 ? 'Chega hoje' : `Chega até ${estimatedDate(o.estimatedDays)}`);

function noPriceText(failed: boolean, quote: Quote | null) {
  if (failed) return 'Calculado no checkout';
  return quote?.pickup ? 'Só retirada na loja, grátis' : 'Sem entrega para esse CEP';
}

/** Região que nasce vazia e recebe o texto depois: assim o leitor de tela lê. */
function Spoken({ text }: { text: string }) {
  const [shown, setShown] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setShown(text), 150);
    return () => clearTimeout(t);
  }, [text]);
  return (
    <span role="status" className="sr-only">
      {shown}
    </span>
  );
}

/**
 * Frete no resumo do carrinho, antes do checkout. Com o CEP da conta (ou o
 * último digitado aqui), mostra a entrega mais barata, a mesma que o
 * checkout marca, e o total já com ela. Antes o carrinho dizia "Calculado
 * no checkout" e o total subia só no último passo.
 *
 * `signature` muda quando muda o que pesa no frete (itens, quantidades,
 * cupom): aí cota de novo, com uma pausa para não cotar a cada toque no +.
 */
export function CartShipping({
  uid,
  signature,
  freeShip,
  onPrice,
}: {
  uid: string;
  signature: string;
  /** O carrinho já passou do valor do frete grátis (regra da loja). */
  freeShip: boolean;
  onPrice: (cents: number | null) => void;
}) {
  const [cep, setCep] = useState('');
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  // CEP confirmado aqui: o foco vai para o "trocar", no lugar do campo que some.
  const [submitted, setSubmitted] = useState(false);
  const submittedRef = useRef(false);
  // Cotação por CEP e carrinho ('erro' = não deu para cotar agora).
  const [quotes, setQuotes] = useState<Record<string, Quote | 'erro'>>({});

  // CEP do endereço salvo na conta; sem ele, o último digitado neste aparelho.
  useEffect(() => {
    let alive = true;
    const typed = readTypedCep();
    getDoc(doc(db, 'users', uid))
      .then(s => onlyDigits(String(s.data()?.address?.cep ?? '')))
      .catch(() => '')
      .then(saved => {
        if (!alive) return;
        // Voltar ao carrinho refaz a leitura: fica o CEP que a pessoa calculou aqui.
        if (!submittedRef.current) setCep(saved.length === 8 ? saved : typed);
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [uid]);

  const key = cep.length === 8 ? `${cep}|${signature}` : null;
  const entry = key ? quotes[key] : undefined;
  const loading = !!key && entry === undefined;
  const failed = entry === 'erro';
  const quote = entry && entry !== 'erro' ? entry : null;
  const price = quote?.option?.priceCents ?? null;

  useEffect(() => {
    onPrice(price);
  }, [price, onPrice]);

  useEffect(() => {
    if (!key || quotes[key] !== undefined) return;
    const t = setTimeout(async () => {
      let result: Quote | 'erro' = 'erro';
      try {
        // ?from=carrinho: limite de cotações próprio, o do checkout fica livre.
        const quote = auth.currentUser
          ? await callApi<{ options: ShippingOption[] }>('/api/shipping/quote?from=carrinho', {
              method: 'POST',
              body: { destCep: key.slice(0, 8) },
            })
          : null;
        if (quote?.res.ok) {
          const options = quote.data.options ?? [];
          result = {
            option: options.find(o => o.carrier !== 'pickup' && o.available !== false) ?? null,
            pickup: options.some(o => o.carrier === 'pickup'),
          };
        }
      } catch {
        /* fica 'erro': o checkout calcula */
      }
      setQuotes(q => ({ ...q, [key]: result }));
    }, 900);
    return () => clearTimeout(t);
  }, [key, quotes]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const d = onlyDigits(draft);
    if (d.length !== 8) return;
    saveTypedCep(d);
    setEditing(false);
    setSubmitted(true);
    submittedRef.current = true;
    setCep(d);
  }

  const label = <span className="text-faint">Frete</span>;
  const openForm = (value: string) => {
    setDraft(value);
    setEditing(true);
  };

  if (!ready) {
    return (
      <div className="flex items-baseline justify-between text-sm">
        {label}
        <span className="text-xs text-faint">…</span>
      </div>
    );
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-2 text-sm">
        {label}
        <form onSubmit={submit} className="flex items-center gap-2">
          <label htmlFor="cart-cep" className="sr-only">
            CEP para calcular o frete
          </label>
          <input
            id="cart-cep"
            value={maskCep(draft)}
            onChange={e => setDraft(maskInput(e, maskCep(draft), maskCep))}
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="00000-000"
            enterKeyHint="go"
            autoFocus
            className="border border-mist bg-white h-11 min-w-0 flex-1 rounded-full px-4 text-[13px] text-ink placeholder:text-faint focus:border-ink/40 focus:outline-none dark:bg-warm"
          />
          <button
            type="submit"
            disabled={onlyDigits(draft).length !== 8}
            className="border h-11 shrink-0 rounded-full border-ink px-4 text-[13px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-40"
          >
            Calcular
          </button>
        </form>
      </div>
    );
  }

  if (!cep) {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between text-sm">
          {label}
          {freeShip ? (
            <span className="text-xs font-semibold text-emerald-700">Grátis</span>
          ) : (
            <button
              type="button"
              onClick={() => openForm('')}
              className="relative text-xs font-semibold text-clay underline underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-ink"
            >
              Calcular pelo CEP
            </button>
          )}
        </div>
        {freeShip && (
          <button
            type="button"
            onClick={() => openForm('')}
            className="self-end text-[11.5px] text-faint underline decoration-mist-d underline-offset-4 hover:text-ink"
          >
            Ver o prazo pelo CEP
          </button>
        )}
      </div>
    );
  }

  const option = quote?.option;
  const noPrice = noPriceText(failed, quote);
  let spoken = noPrice;
  if (loading) spoken = 'Calculando o frete';
  else if (option) {
    spoken = `Frete ${option.priceCents === 0 ? 'grátis' : formatCurrency(option.priceCents)}, ${option.label}. ${when(option)}`;
  }
  return (
    <div className="flex flex-col gap-1">
      {/* Vazio no primeiro quadro: a região que já nasce com texto não é lida. */}
      <Spoken text={spoken} />
      <div className="flex items-baseline justify-between text-sm">
        {label}
        {loading ? (
          <span className="text-xs text-faint">Calculando…</span>
        ) : option ? (
          <span className={option.priceCents === 0 ? 'font-semibold text-emerald-700' : 'font-medium text-ink'}>
            {option.priceCents === 0 ? 'Grátis' : formatCurrency(option.priceCents)}
          </span>
        ) : (
          <span className="text-xs text-faint">{noPrice}</span>
        )}
      </div>
      {!loading && option && (
        <p className="text-right text-[11.5px] text-faint">
          {option.label} · {when(option)}
        </p>
      )}
      {!loading && option && quote?.pickup && (
        <p className="text-right text-[11.5px] text-faint">ou grátis, retirando na loja</p>
      )}
      <p className="text-right text-[11.5px] text-faint">
        CEP {maskCep(cep)} ·{' '}
        <button
          type="button"
          autoFocus={submitted}
          onClick={() => openForm(cep)}
          className="relative underline decoration-mist-d underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-ink"
        >
          trocar
        </button>
      </p>
    </div>
  );
}
