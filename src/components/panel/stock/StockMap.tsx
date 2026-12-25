'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { IconAlert, IconEdit, IconPlusCircle, IconPrint } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { plural } from '@/lib/shared/plural';

interface MapItem {
  id: string;
  productId: string;
  productName?: string;
  productImage?: string;
  productCategory?: string;
  sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number;
  reserved: number;
  lowStockThreshold: number;
}

type Tab = 'berco' | 'solteiro' | 'casal' | 'queen' | 'king' | 'fronhas';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'berco', label: 'Berço' },
  { id: 'solteiro', label: 'Solteiro' },
  { id: 'casal', label: 'Casal' },
  { id: 'queen', label: 'Queen' },
  { id: 'king', label: 'King' },
  { id: 'fronhas', label: 'Fronhas' },
];

/** Largura da cama no desenho de cada aba: dá para ver o tamanho de longe. */
const WIDTH: Record<Exclude<Tab, 'fronhas'>, number> = { berco: 20, solteiro: 24, casal: 33, queen: 38, king: 44 };

const CATEGORY_ORDER = ['Lençóis', 'Jogos de cama', 'Fronhas'];

const freeQty = (i: MapItem) => Math.max(0, i.quantity - i.reserved);
const runningLow = (i: MapItem) => freeQty(i) > 0 && freeQty(i) <= i.lowStockThreshold;

function tabOf(i: MapItem): Tab {
  if (i.productCategory === 'Fronhas' || i.variant.size === 'unico') return 'fronhas';
  return (['berco', 'solteiro', 'casal', 'queen', 'king'] as const).find(s => s === i.variant.size) ?? 'casal';
}

/** Cor do cadastro em RGB; cor inválida vira um cinza neutro. */
function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [200, 192, 184];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function validColor(hex: string) {
  const [r, g, b] = rgb(hex);
  return `rgb(${r} ${g} ${b})`;
}

/** Cor clara precisa de contorno, senão o branco some no papel. */
function isLight(hex: string) {
  const [r, g, b] = rgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.82;
}

/** Ordem de prateleira: brancos e cinzas do claro ao escuro, depois as cores pelo tom. */
function colorOrder(hex: string): [number, number] {
  const [r, g, b] = rgb(hex).map(v => v / 255);
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  if (s < 0.14) return [0, 1 - l];
  let h = 0;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  return [1, (h * 60 + 360 + 20) % 360];
}

/** Quantas dobras desenhar: uma por peça até 6, depois cresce devagar. */
function folds(n: number) {
  if (n <= 0) return 0;
  if (n <= 6) return n;
  return Math.min(11, 6 + Math.ceil(Math.log2(n - 5)));
}

const colorName = (i: MapItem) => i.variant.colorName || i.productName || i.sku;

/**
 * O que vai embaixo da pilha. Fronha estampada pode ter a mesma cor de
 * outra: ali o nome do produto (sem "Fronha") é o que diferencia.
 */
function label(i: MapItem, isPillowcase: boolean, repeated: boolean): { titulo: string; sub?: string } {
  const color = colorName(i);
  if (!isPillowcase) return { titulo: color, sub: repeated ? i.productName : undefined };
  const productName = (i.productName || color).replace(/^fronhas?\s+/i, '');
  return { titulo: productName, sub: productName.toLowerCase().includes(color.toLowerCase()) ? undefined : color };
}

/** Faixas de cor proporcionais às peças livres, para o desenho da aba. */
function stripes(list: MapItem[]) {
  const inStock = list.filter(i => freeQty(i) > 0);
  const total = inStock.reduce((s, i) => s + freeQty(i), 0);
  return inStock
    .sort((a, b) => {
      const [ga, va] = colorOrder(a.variant.color),
        [gb, vb] = colorOrder(b.variant.color);
      return ga - gb || va - vb;
    })
    .map(i => ({ cor: validColor(i.variant.color), parte: freeQty(i) / total, id: i.id }));
}

function Stripes({ lista, x, y, w, h }: { lista: MapItem[]; x: number; y: number; w: number; h: number }) {
  const parts = stripes(lista);
  const starts = parts.map((_, k) => x + parts.slice(0, k).reduce((t, p) => t + p.parte * w, 0));
  return (
    <>
      {parts.length === 0 && (
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          fill="none"
          stroke="rgb(var(--c-faint-l))"
          strokeDasharray="2 2"
          strokeWidth="1"
        />
      )}
      {parts.map((p, k) => (
        <rect key={p.id} x={starts[k]} y={y} width={p.parte * w + 0.4} height={h} fill={p.cor} />
      ))}
    </>
  );
}

/** Desenho visto de cima: a coberta da cama é listrada com as cores que tem. */
function Drawing({ aba, lista, id, pequeno }: { aba: Tab; lista: MapItem[]; id: string; pequeno?: boolean }) {
  const sizeClass = pequeno ? 'h-7 w-auto' : 'h-9 w-auto';
  if (aba === 'fronhas') {
    return (
      <svg viewBox="0 0 48 34" className={sizeClass} aria-hidden="true">
        <defs>
          <clipPath id={id}>
            <rect x="5" y="7" width="38" height="21" rx="7" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id})`}>
          <Stripes lista={lista} x={5} y={7} w={38} h={21} />
        </g>
        <rect x="5" y="7" width="38" height="21" rx="7" fill="none" stroke="rgb(var(--c-ink) / 0.22)" strokeWidth="1" />
        <path
          d="M11 11.5 Q24 9 37 11.5"
          fill="none"
          stroke="rgb(255 255 255 / 0.55)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  const w = WIDTH[aba];
  const x = (48 - w) / 2;
  const twoPieces = aba !== 'berco' && aba !== 'solteiro';
  const tr = twoPieces ? (w - 7) / 2 : w - 6;
  return (
    <svg viewBox="0 0 48 34" className={sizeClass} aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <rect x={x + 1.5} y="12" width={w - 3} height="19.5" rx="2" />
        </clipPath>
      </defs>
      <rect
        x={x}
        y="1.5"
        width={w}
        height="31.5"
        rx="3.5"
        fill="rgb(var(--c-warm-d))"
        stroke="rgb(var(--c-ink) / 0.22)"
        strokeWidth="1"
      />
      <rect
        x={x + 3}
        y="4"
        width={tr}
        height="6"
        rx="2.2"
        fill="rgb(var(--c-paper))"
        stroke="rgb(var(--c-ink) / 0.15)"
        strokeWidth="0.8"
      />
      {twoPieces && (
        <rect
          x={x + 4 + tr}
          y="4"
          width={tr}
          height="6"
          rx="2.2"
          fill="rgb(var(--c-paper))"
          stroke="rgb(var(--c-ink) / 0.15)"
          strokeWidth="0.8"
        />
      )}
      <g clipPath={`url(#${id})`}>
        <Stripes lista={lista} x={x + 1.5} y={12} w={w - 3} h={19.5} />
      </g>
      <path d={`M${x + 1.5} 15.5 H${x + w - 1.5}`} stroke="rgb(255 255 255 / 0.5)" strokeWidth="1" />
    </svg>
  );
}

/** Uma pilha de peças dobradas na cor do cadastro, com a foto por cima. */
function Stack({
  item,
  ordem,
  onAbrir,
  titulo,
  sub,
}: {
  item: MapItem;
  ordem: number;
  onAbrir: () => void;
  titulo: string;
  sub?: string;
}) {
  const n = freeQty(item);
  const layers = folds(n);
  const color = validColor(item.variant.color);
  const border = isLight(item.variant.color) ? 'rgb(var(--c-ink) / 0.16)' : 'rgb(0 0 0 / 0.12)';
  const low = runningLow(item);
  return (
    <li className="relative flex flex-col px-1.5 sm:px-2.5">
      <button
        type="button"
        onClick={onAbrir}
        // Mesma ordem do texto na tela (o nome falado contém o que se vê).
        aria-label={`${layers === 0 ? 'Acabou ' : ''}${n} ${n === 1 ? 'peça' : 'peças'} ${titulo}${sub ? ` ${sub}` : ''}${low ? ' Acabando' : ''}. Ver foto`}
        className="group flex flex-1 flex-col items-center rounded-2xl pt-1 transition-transform duration-200 focus-visible:outline-offset-4 active:scale-[0.97]"
      >
        <div className="relative flex h-[132px] w-full max-w-[104px] flex-col-reverse items-stretch">
          {layers === 0 ? (
            <div className="border mb-0.5 flex h-7 items-center justify-center rounded-lg border-dashed border-faint-l text-[13px] font-semibold text-faint sm:text-[12px]">
              Acabou
            </div>
          ) : (
            Array.from({ length: layers }, (_, k) => (
              <span
                key={k}
                className="mapa-dobra relative -mt-[3px] block h-[12px] rounded-[6px] first:mt-0"
                style={{
                  background: color,
                  boxShadow: `inset 0 0 0 1px ${border}, inset 0 -3px 0 rgb(0 0 0 / 0.07), inset 0 2px 0 rgb(255 255 255 / 0.35)`,
                  marginInline: `${k % 2 ? 3 : 1}px ${k % 2 ? 1 : 3}px`,
                  animationDelay: `${ordem * 45 + k * 28}ms`,
                  zIndex: k,
                }}
              />
            ))
          )}
          {/* Foto em cima da pilha: é o que separa duas fronhas da mesma cor. */}
          <span
            className="mapa-dobra relative mx-auto mb-1.5 block h-11 w-11 shrink-0 overflow-hidden rounded-full border-2 border-paper bg-warm shadow-[0_4px_12px_rgb(30_18_8/0.18)] transition-transform duration-200 group-hover:-translate-y-0.5"
            style={{ animationDelay: `${ordem * 45 + layers * 28}ms`, zIndex: 20 }}
          >
            {item.productImage ? (
              <Image src={item.productImage} alt="" fill sizes="44px" className="object-cover" />
            ) : (
              <span className="block h-full w-full" style={{ background: color }} />
            )}
          </span>
        </div>
        {/* Espaços: no flex não aparecem, mas separam as palavras no texto lido. */}{' '}
        <span className="mt-2 flex items-baseline gap-1">
          <span className={`font-display text-[26px] leading-none ${n === 0 ? 'text-faint' : 'text-ink'}`}>{n}</span>{' '}
          <span className="text-[13px] text-faint sm:text-[12px]">{n === 1 ? 'peça' : 'peças'}</span>
        </span>{' '}
        <span className="mt-1 line-clamp-2 max-w-full text-center text-[15px] leading-tight font-semibold text-ink sm:text-[12.5px]">
          {titulo}
        </span>{' '}
        {sub && (
          <span className="mt-0.5 line-clamp-2 max-w-full text-center text-[13px] leading-tight text-faint sm:text-[12px]">
            {sub}
          </span>
        )}{' '}
        {low && (
          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[15px] font-semibold text-amber-800 sm:text-[12px] dark:bg-amber-900/40 dark:text-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Acabando
          </span>
        )}
      </button>
      {/* Tábua da prateleira: sem espaço entre as colunas, as tábuas se emendam. */}
      <span aria-hidden="true" className="mapa-tabua -mx-1.5 mt-3 block h-2.5 sm:-mx-2.5" />
    </li>
  );
}

function Detail({
  item,
  onClose,
  onVender,
  onCorrigir,
}: {
  item: MapItem;
  onClose: () => void;
  onVender: () => void;
  onCorrigir: () => void;
}) {
  const n = freeQty(item);
  const titleId = `mapa-detalhe-${item.id}`;
  return (
    <Overlay
      onClose={onClose}
      variant="responsive"
      labelledBy={titleId}
      className="bg-paper w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-3xl"
    >
      {close => (
        <div className="max-h-[88dvh] overflow-y-auto">
          <div className="relative aspect-[4/3] w-full bg-warm">
            {item.productImage ? (
              <Image
                src={item.productImage}
                alt={item.productName || ''}
                fill
                sizes="(min-width: 640px) 448px, 100vw"
                className="object-cover"
              />
            ) : (
              <div className="h-full w-full" style={{ background: validColor(item.variant.color) }} />
            )}
            <button
              type="button"
              onClick={close}
              aria-label="Fechar"
              className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-[20px] leading-none text-white backdrop-blur-sm"
            >
              ×
            </button>
          </div>
          <div className="p-5">
            <div className="flex items-center gap-2">
              <span
                className="h-4 w-4 shrink-0 rounded-full"
                style={{ background: validColor(item.variant.color), boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.15)' }}
              />
              <span className="text-[15px] font-semibold text-mid sm:text-[13px]">{colorName(item)}</span>
            </div>
            <h2 id={titleId} className="mt-1 font-sans text-[18px] leading-snug font-semibold text-ink">
              {item.productName}
            </h2>

            <dl className="mt-4 grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-warm px-3 py-2.5">
                <dt className="text-[13px] text-faint sm:text-[12px]">Para vender</dt>
                <dd className={`font-display text-[26px] leading-tight ${n === 0 ? 'text-faint' : 'text-ink'}`}>{n}</dd>
              </div>
              <div className="rounded-2xl bg-warm px-3 py-2.5">
                <dt className="text-[13px] text-faint sm:text-[12px]">Separadas</dt>
                <dd className="font-display text-[26px] leading-tight text-ink">{item.reserved}</dd>
              </div>
              <div className="rounded-2xl bg-warm px-3 py-2.5">
                <dt className="text-[13px] text-faint sm:text-[12px]">Avisar com</dt>
                <dd className="font-display text-[26px] leading-tight text-ink">{item.lowStockThreshold}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[13px] leading-relaxed text-faint sm:text-[12px]">
              {item.reserved > 0
                ? `${plural(item.reserved, 'peça está separada', 'peças estão separadas')} para pedidos e não entra na conta.`
                : 'Nenhuma peça separada para pedidos.'}
              {n === 0 ? ' Acabou: no site aparece como esgotado.' : runningLow(item) ? ' Está acabando.' : ''}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  close();
                  onVender();
                }}
                className="flex min-h-12 items-center justify-center gap-1.5 rounded-2xl bg-ink px-3 text-[15px] font-semibold text-paper hover:bg-ink/85 sm:text-[14px]"
              >
                <IconPlusCircle size={16} /> Vender / Chegou
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  onCorrigir();
                }}
                className="border border-mist flex min-h-12 items-center justify-center gap-1.5 rounded-2xl px-3 text-[15px] font-semibold text-ink hover:bg-warm sm:text-[14px]"
              >
                <IconEdit size={15} /> Corrigir número
              </button>
            </div>
            <div className="mt-3 flex items-center justify-center gap-5">
              <Link
                href={`/painel/produtos/${item.productId}`}
                className="py-2 text-[15px] font-semibold text-clay underline-offset-2 hover:underline sm:text-[13px]"
              >
                Abrir o produto
              </Link>
              {/* Link comum: a página das etiquetas abre do zero, como no botão do topo. */}
              <a
                href={`/painel/estoque/pecas?etiquetar=${encodeURIComponent(item.id)}`}
                className="inline-flex items-center gap-1 py-2 text-[15px] font-semibold text-faint underline-offset-2 hover:text-ink hover:underline sm:text-[13px]"
              >
                <IconPrint size={13} /> Gerar etiqueta
              </a>
            </div>
          </div>
        </div>
      )}
    </Overlay>
  );
}

/**
 * Estoque como prateleiras: uma aba por tamanho (berço só se tiver), cada
 * cor é uma pilha de peças dobradas na cor do cadastro, da altura do que
 * tem, com a foto em cima. Toque abre a foto grande e os números.
 */
export function StockMap({
  items,
  onVender,
  onCorrigir,
}: {
  items: MapItem[];
  onVender: () => void;
  onCorrigir: (item: MapItem) => void;
}) {
  const byTab = useMemo(() => {
    const m: Record<Tab, MapItem[]> = { berco: [], solteiro: [], casal: [], queen: [], king: [], fronhas: [] };
    for (const i of items) m[tabOf(i)].push(i);
    return m;
  }, [items]);
  const tabs = TABS.filter(a => a.id !== 'berco' || byTab.berco.length > 0);
  const firstTab = tabs.find(a => byTab[a.id].some(i => freeQty(i) > 0))?.id ?? tabs[0].id;
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab = chosen && tabs.some(a => a.id === chosen) ? chosen : firstTab;
  const [openItem, setOpenItem] = useState<MapItem | null>(null);

  const list = byTab[tab];
  const total = list.reduce((s, i) => s + freeQty(i), 0);
  const colors = list.filter(i => freeQty(i) > 0).length;
  const almostOut = list.filter(runningLow).length;
  const soldOut = list.filter(i => freeQty(i) === 0).length;

  const groups = (() => {
    const m = new Map<string, MapItem[]>();
    for (const i of list) {
      const cat = tab === 'fronhas' ? 'Fronhas' : i.productCategory || 'Outros';
      if (!m.has(cat)) m.set(cat, []);
      m.get(cat)!.push(i);
    }
    return Array.from(m.entries())
      .sort(([a], [b]) => {
        const ia = CATEGORY_ORDER.indexOf(a),
          ib = CATEGORY_ORDER.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      })
      .map(([cat, l]) => {
        // Mesma cor duas vezes na prateleira: mostra o nome do produto embaixo.
        const repeatedColors = new Set(l.map(colorName).filter((c, k, arr) => arr.indexOf(c) !== k));
        return {
          cat,
          lista: [...l].sort((a, b) => {
            if ((freeQty(a) === 0) !== (freeQty(b) === 0)) return freeQty(a) === 0 ? 1 : -1;
            const [ga, va] = colorOrder(a.variant.color),
              [gb, vb] = colorOrder(b.variant.color);
            return ga - gb || va - vb || colorName(a).localeCompare(colorName(b));
          }),
          repetidas: repeatedColors,
        };
      });
  })();

  const tabName = TABS.find(a => a.id === tab)!.label;

  return (
    <section aria-label="Estoque por tamanho" className="mb-6">
      {/* Celular: uma linha só que rola de lado. Tela grande: as abas dividem a largura. */}
      <div role="tablist" aria-label="Tamanho" className="scrollbar-none flex snap-x gap-2 overflow-x-auto pb-1">
        {tabs.map(a => {
          const l = byTab[a.id];
          const t = l.reduce((s, i) => s + freeQty(i), 0);
          const on = a.id === tab;
          return (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setChosen(a.id)}
              className={`border flex shrink-0 snap-start items-center gap-2 rounded-2xl py-2 pr-3.5 pl-2.5 transition-colors duration-200 sm:flex-1 sm:justify-center ${
                on ? 'border-ink bg-ink text-paper' : 'border-mist bg-paper text-ink hover:border-mist-d'
              }`}
            >
              <Drawing aba={a.id} lista={l} id={`mapa-aba-${a.id}`} pequeno />
              <span className="flex flex-col items-start leading-tight">
                <span className="text-[15px] font-semibold sm:text-[13px]">{a.label}</span>
                <span className={`tabular-nums text-[13px] sm:text-[12px] ${on ? 'text-paper/70' : 'text-faint'}`}>
                  {t === 0 ? 'vazio' : plural(t, 'peça', 'peças')}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div
        className="border border-mist bg-paper mt-4 rounded-3xl px-3 pt-5 pb-4 sm:px-6"
        role="tabpanel"
        aria-label={tabName}
      >
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-1.5">
          <div>
            <h2 className="font-display text-[26px] leading-none text-ink">{tabName}</h2>
            <p className="mt-1.5 text-[15px] text-mid sm:text-[13px]">
              {total === 0 ? (
                list.length === 0 ? (
                  'Nada cadastrado neste tamanho.'
                ) : (
                  'Tudo deste tamanho acabou.'
                )
              ) : (
                <>
                  <strong className="font-semibold text-ink">{plural(total, 'peça', 'peças')}</strong> para vender em{' '}
                  {plural(colors, tab === 'fronhas' ? 'modelo' : 'cor', tab === 'fronhas' ? 'modelos' : 'cores')}
                </>
              )}
            </p>
          </div>
          {(almostOut > 0 || soldOut > 0) && (
            <p className="flex items-center gap-1.5 text-[15px] font-semibold text-amber-800 sm:text-[12px] dark:text-amber-200">
              <IconAlert size={14} />
              {[
                almostOut > 0 && `${almostOut} acabando`,
                soldOut > 0 && `${soldOut} ${soldOut === 1 ? 'acabou' : 'acabaram'}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>

        {list.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <div className="opacity-60">
              <Drawing aba={tab} lista={[]} id="mapa-vazio" />
            </div>
            <p className="mt-3 text-[15px] text-faint sm:text-[13px]">
              Nenhum produto {tab === 'fronhas' ? 'de fronha' : `${tabName.toLowerCase()}`} cadastrado.
            </p>
            <Link href="/painel/produtos/novo" className="mt-2 text-[15px] font-semibold text-clay sm:text-[13px]">
              Cadastrar produto
            </Link>
          </div>
        ) : (
          <div key={tab}>
            {groups.map((g, gi) => (
              <div key={g.cat} className="mt-5">
                {(groups.length > 1 || tab !== 'fronhas') && (
                  <h3 className="mb-2 flex items-center gap-2 px-1.5 font-sans text-[15px] font-bold text-faint sm:text-[13px]">
                    {g.cat}
                    <span className="h-px flex-1 bg-mist" />
                    <span className="tabular-nums tracking-normal normal-case">
                      {plural(
                        g.lista.reduce((s, i) => s + freeQty(i), 0),
                        'peça',
                        'peças',
                      )}
                    </span>
                  </h3>
                )}
                <ul className="grid grid-cols-3 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
                  {g.lista.map((i, k) => (
                    <Stack
                      key={i.id}
                      item={i}
                      ordem={gi * 3 + k}
                      onAbrir={() => setOpenItem(i)}
                      {...label(i, tab === 'fronhas', g.repetidas.has(colorName(i)))}
                    />
                  ))}
                </ul>
              </div>
            ))}
            <p className="mt-4 px-1.5 text-center text-[13px] text-faint sm:text-[12px]">
              Cada pilha é uma cor. Toque para ver a foto e os números.
            </p>
          </div>
        )}
      </div>

      {openItem && (
        <Detail
          item={items.find(i => i.id === openItem.id) ?? openItem}
          onClose={() => setOpenItem(null)}
          onVender={onVender}
          onCorrigir={() => onCorrigir(openItem)}
        />
      )}
    </section>
  );
}
