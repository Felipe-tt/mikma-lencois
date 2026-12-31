'use client';
import { useEffect, useRef, useState } from 'react';

import { ProductCard } from '@/components/product/ProductCard';
import { SizeMeasures, lineForSize } from '@/components/product/SizeMeasures';
import {
  matchMattressSize,
  lookupAlias,
  type MattressSizeKey,
  type MattressWidthMap,
} from '@/lib/catalog/mattressSizeMatch';
import type { PackageLine } from '@/lib/shipping/packageContents';
import type { Product } from '@/types';

interface Props {
  products: Product[];
  /** Largura de cada tamanho: a do lençol, da mesma tabela da página do produto (settings.sizeGuideRows), nunca fixa aqui. */
  widths: MattressWidthMap;
  /** Peças e medidas de cada tamanho, as mesmas do cartão da página do produto. */
  lines: PackageLine[];
  note?: string;
}

type Mode = 'medir' | 'nome';

export function SizeGuideCalculator({ products, widths, lines, note }: Props) {
  const SIZE_BUTTONS: Array<{ key: MattressSizeKey; label: string; desc: string }> = (
    Object.keys(widths) as MattressSizeKey[]
  ).map(key => ({
    key,
    label: widths[key].label,
    desc: `${String(widths[key].widthCm).replace('.', ',')} cm de largura`,
  }));

  const [mode, setMode] = useState<Mode>('medir');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [otherName, setOtherName] = useState('');

  const [result, setResult] = useState<MattressSizeKey | null>(null);
  const [confidenceMsg, setConfidenceMsg] = useState('');
  const [heightWarning, setHeightWarning] = useState<string | undefined>();
  const [aliasNote, setAliasNote] = useState<string | undefined>();
  const [error, setError] = useState('');
  const resultRef = useRef<HTMLDivElement>(null);

  // No celular a recomendação aparece abaixo da dobra: sem rolar, parece
  // que o botão não fez nada.
  useEffect(() => {
    const el = resultRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (top > window.innerHeight * 0.6) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }
  }, [result]);

  function handleMeasure(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setAliasNote(undefined);
    const w = parseFloat(width.replace(',', '.'));
    const h = height ? parseFloat(height.replace(',', '.')) : undefined;

    if (!w || w < 30 || w > 300) {
      setError('Confere a largura: em centímetros, de ponta a ponta do colchão (ex: 138).');
      setResult(null);
      return;
    }

    const r = matchMattressSize(widths, w, undefined, h);
    setResult(r.size);
    setHeightWarning(r.heightWarning);

    if (r.tooNarrow) {
      setConfidenceMsg(
        `Nenhum dos nossos lençóis tem a sua medida. O ${widths[r.size].label} tem ${widths[r.size].widthCm} cm de largura e não cobre um colchão de ${w} cm. Fale com a gente antes de comprar.`,
      );
    } else if (r.confidence === 'exata') {
      setConfidenceMsg(`Bateu certinho com o tamanho ${widths[r.size].label}.`);
    } else if (r.confidence === 'proxima') {
      setConfidenceMsg(
        r.runnerUp
          ? `Ficou entre ${widths[r.size].label} e ${widths[r.runnerUp].label}, e o que cobre o seu colchão é o ${widths[r.size].label} (diferença de ${r.distanceCm} cm). Se puder, meça de novo para confirmar.`
          : `O mais próximo é ${widths[r.size].label} (diferença de ${r.distanceCm} cm).`,
      );
    } else {
      setConfidenceMsg(
        `Sua medida ficou bem diferente de todos os tamanhos que vendemos. O mais próximo seria ${widths[r.size].label}, mas confirma antes de comprar. Pode ser um colchão de tamanho especial.`,
      );
    }
  }

  function handlePickName(key: MattressSizeKey) {
    setError('');
    setAliasNote(undefined);
    setHeightWarning(undefined);
    setResult(key);
    setConfidenceMsg(`Você selecionou ${widths[key].label}.`);
  }

  function handleOtherName(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!otherName.trim()) return;
    const alias = lookupAlias(otherName);
    if (alias) {
      setResult(alias.closest);
      setAliasNote(alias.note);
      setConfidenceMsg('');
    } else {
      setResult(null);
      setError('Não reconheço esse nome. Tenta usar o modo "Vou medir" com a largura em cm.');
    }
  }

  // Só a linha com lençol: a do "Par de fronhas" não é um tamanho de colchão.
  const resultLine = result
    ? lineForSize(
        lines.filter(l => l.pieces.some(p => p.kind === 'lencol')),
        widths[result].label,
      )
    : undefined;
  const matchingProducts = result ? products.filter(p => p.variants?.some(v => v.size === result)) : [];

  return (
    <div className="flex flex-col gap-8">
      {/* Seletor de modo: controle segmentado com o fundo escuro deslizando
          entre as opções. Antes eram dois botões soltos de larguras
          diferentes, que pareciam ações independentes. */}
      <div
        className="border relative mx-auto grid w-full max-w-[380px] grid-cols-2 rounded-full border-mist-d p-1"
        role="group"
        aria-label="Como você quer descobrir o tamanho"
      >
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-ink transition-transform duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
          style={{ transform: mode === 'nome' ? 'translateX(100%)' : 'translateX(0)' }}
        />
        {(
          [
            ['medir', 'Vou medir agora'],
            ['nome', 'Já sei o nome'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => {
              setMode(key);
              setResult(null);
              setError('');
            }}
            className={`relative z-10 h-10 text-[12px] font-semibold transition-colors duration-300 ${mode === key ? 'text-paper' : 'text-mid hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'medir' ? (
        <form
          onSubmit={handleMeasure}
          className="bg-paper border border-mist flex animate-fade-in flex-col gap-4 rounded-3xl p-5 sm:p-7"
        >
          <p className="text-[13px] leading-relaxed text-mid">
            Passe a fita de uma lateral à outra do <strong className="font-semibold text-ink">colchão</strong>, por
            cima. A altura é opcional, mas ajuda se o seu colchão for bem alto ou bem fino.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="guia-largura" className="text-[13px] font-medium text-ink">
                Largura
              </label>
              {/* O "cm" fica dentro do campo, ao lado do número, como na
                  fita métrica: antes ia no rótulo em caixa alta, longe de
                  onde se digita. */}
              <div className="relative">
                <input
                  id="guia-largura"
                  value={width}
                  onChange={e => setWidth(e.target.value)}
                  inputMode="decimal"
                  placeholder="138"
                  aria-describedby="guia-cm"
                  className="border bg-white h-12 w-full min-w-0 rounded-xl border-mist-d pr-11 pl-4 text-[16px] transition-colors duration-150 outline-none focus:border-ink sm:text-[14px] dark:bg-warm"
                />
                <span
                  id="guia-cm"
                  className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-[14px] text-faint"
                >
                  cm
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="guia-altura" className="text-[13px] font-medium text-ink">
                Altura <span className="font-normal text-faint">(se quiser)</span>
              </label>
              <div className="relative">
                <input
                  id="guia-altura"
                  value={height}
                  onChange={e => setHeight(e.target.value)}
                  inputMode="decimal"
                  placeholder="25"
                  aria-describedby="guia-cm"
                  className="border bg-white h-12 w-full min-w-0 rounded-xl border-mist-d pr-11 pl-4 text-[16px] transition-colors duration-150 outline-none focus:border-ink sm:text-[14px] dark:bg-warm"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-[14px] text-faint"
                >
                  cm
                </span>
              </div>
            </div>
          </div>
          {error && (
            <p role="alert" className="animate-fade-in text-[12px] text-red-600">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="h-12 rounded-full bg-ink text-[13px] font-semibold tracking-[0.03em] text-paper transition-[background-color,scale] duration-200 hover:bg-clay active:scale-[0.99]"
          >
            Descobrir meu tamanho
          </button>
        </form>
      ) : (
        <div className="flex animate-fade-in flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SIZE_BUTTONS.map(b => (
              <button
                key={b.key}
                type="button"
                aria-pressed={result === b.key}
                onClick={() => handlePickName(b.key)}
                className={`border rounded-2xl p-4 text-center transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.98] ${result === b.key ? 'border-ink bg-ink text-paper' : 'bg-paper border-mist-d text-ink hover:border-ink'}`}
              >
                <p className="text-[14px] font-semibold">{b.label}</p>
                <p className={`mt-0.5 text-[11px] ${result === b.key ? 'text-paper/70' : 'text-faint'}`}>{b.desc}</p>
              </button>
            ))}
          </div>
          <form onSubmit={handleOtherName} className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-[12px] text-faint">Ouviu outro nome (viúva, solteirão)?</span>
            <input
              value={otherName}
              onChange={e => setOtherName(e.target.value)}
              placeholder="ex: viúva"
              aria-label="Outro nome de tamanho"
              className="border bg-white h-11 w-36 rounded-full border-mist-d px-4 text-[16px] transition-colors duration-150 outline-none focus:border-ink sm:text-[13px] dark:bg-warm"
            />
            <button
              type="submit"
              className="border h-11 rounded-full border-ink px-5 text-[12px] font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-paper"
            >
              Ver
            </button>
          </form>
          {error && (
            <p role="alert" className="animate-fade-in text-center text-[12px] text-red-600">
              {error}
            </p>
          )}
        </div>
      )}

      {result && (
        <div
          key={result}
          ref={resultRef}
          className="border-mist flex animate-fade-up scroll-mt-20 flex-col gap-5 border-t pt-8"
        >
          <div className="text-center">
            <p className="mb-2 text-[13px] font-medium text-faint">Recomendação</p>
            <p className="font-display mb-2 text-3xl text-ink">{widths[result].label}</p>
            {confidenceMsg && (
              <p className="mx-auto max-w-[48ch] text-[13px] leading-relaxed text-mid">{confidenceMsg}</p>
            )}
            {aliasNote && (
              <p className="mx-auto mt-2 max-w-[48ch] text-[13px] leading-relaxed text-clay">{aliasNote}</p>
            )}
            {heightWarning && (
              <p className="mx-auto mt-2 max-w-[48ch] text-[13px] leading-relaxed text-clay">{heightWarning}</p>
            )}
          </div>

          {/* O que vem no pacote desse tamanho, igual ao da página do produto. */}
          {resultLine && (
            <div className="mx-auto w-full max-w-md">
              <SizeMeasures line={resultLine} note={note} guideLink={false} />
            </div>
          )}

          {matchingProducts.length > 0 ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9">
              {matchingProducts.map(p => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          ) : (
            <p className="text-center text-[13px] text-faint">Não temos produtos nesse tamanho no momento.</p>
          )}
        </div>
      )}
    </div>
  );
}
