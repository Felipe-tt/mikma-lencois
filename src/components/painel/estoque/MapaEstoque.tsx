'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { IconAlert, IconEdit, IconPlusCircle, IconPrint } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { plural } from '@/lib/shared/plural';

interface MapaItem {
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

type Aba = 'berco' | 'solteiro' | 'casal' | 'queen' | 'king' | 'fronhas';

const ABAS: Array<{ id: Aba; label: string }> = [
  { id: 'berco', label: 'Berço' },
  { id: 'solteiro', label: 'Solteiro' },
  { id: 'casal', label: 'Casal' },
  { id: 'queen', label: 'Queen' },
  { id: 'king', label: 'King' },
  { id: 'fronhas', label: 'Fronhas' },
];

/** Largura da cama no desenho de cada aba: dá para ver o tamanho de longe. */
const LARGURA: Record<Exclude<Aba, 'fronhas'>, number> = { berco: 20, solteiro: 24, casal: 33, queen: 38, king: 44 };

const ORDEM_CATEGORIA = ['Lençóis', 'Jogos de cama', 'Fronhas'];

const livre = (i: MapaItem) => Math.max(0, i.quantity - i.reserved);
const acabando = (i: MapaItem) => livre(i) > 0 && livre(i) <= i.lowStockThreshold;

function abaDe(i: MapaItem): Aba {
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

function corValida(hex: string) {
  const [r, g, b] = rgb(hex);
  return `rgb(${r} ${g} ${b})`;
}

/** Cor clara precisa de contorno, senão o branco some no papel. */
function clara(hex: string) {
  const [r, g, b] = rgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.82;
}

/** Ordem de prateleira: brancos e cinzas do claro ao escuro, depois as cores pelo tom. */
function ordemDaCor(hex: string): [number, number] {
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
function dobras(n: number) {
  if (n <= 0) return 0;
  if (n <= 6) return n;
  return Math.min(11, 6 + Math.ceil(Math.log2(n - 5)));
}

const nomeCor = (i: MapaItem) => i.variant.colorName || i.productName || i.sku;

/**
 * O que vai embaixo da pilha. Fronha estampada pode ter a mesma cor de
 * outra: ali o nome do produto (sem "Fronha") é o que diferencia.
 */
function rotulo(i: MapaItem, fronha: boolean, repetida: boolean): { titulo: string; sub?: string } {
  const cor = nomeCor(i);
  if (!fronha) return { titulo: cor, sub: repetida ? i.productName : undefined };
  const nome = (i.productName || cor).replace(/^fronhas?\s+/i, '');
  return { titulo: nome, sub: nome.toLowerCase().includes(cor.toLowerCase()) ? undefined : cor };
}

/** Faixas de cor proporcionais às peças livres, para o desenho da aba. */
function faixas(lista: MapaItem[]) {
  const comPeca = lista.filter(i => livre(i) > 0);
  const total = comPeca.reduce((s, i) => s + livre(i), 0);
  return comPeca
    .sort((a, b) => {
      const [ga, va] = ordemDaCor(a.variant.color),
        [gb, vb] = ordemDaCor(b.variant.color);
      return ga - gb || va - vb;
    })
    .map(i => ({ cor: corValida(i.variant.color), parte: livre(i) / total, id: i.id }));
}

function Listras({ lista, x, y, w, h }: { lista: MapaItem[]; x: number; y: number; w: number; h: number }) {
  const partes = faixas(lista);
  const inicio = partes.map((_, k) => x + partes.slice(0, k).reduce((t, p) => t + p.parte * w, 0));
  return (
    <>
      {partes.length === 0 && (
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
      {partes.map((p, k) => (
        <rect key={p.id} x={inicio[k]} y={y} width={p.parte * w + 0.4} height={h} fill={p.cor} />
      ))}
    </>
  );
}

/** Desenho visto de cima: a coberta da cama é listrada com as cores que tem. */
function Desenho({ aba, lista, id, pequeno }: { aba: Aba; lista: MapaItem[]; id: string; pequeno?: boolean }) {
  const tam = pequeno ? 'h-7 w-auto' : 'h-9 w-auto';
  if (aba === 'fronhas') {
    return (
      <svg viewBox="0 0 48 34" className={tam} aria-hidden="true">
        <defs>
          <clipPath id={id}>
            <rect x="5" y="7" width="38" height="21" rx="7" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id})`}>
          <Listras lista={lista} x={5} y={7} w={38} h={21} />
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
  const w = LARGURA[aba];
  const x = (48 - w) / 2;
  const duas = aba !== 'berco' && aba !== 'solteiro';
  const tr = duas ? (w - 7) / 2 : w - 6;
  return (
    <svg viewBox="0 0 48 34" className={tam} aria-hidden="true">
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
      {duas && (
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
        <Listras lista={lista} x={x + 1.5} y={12} w={w - 3} h={19.5} />
      </g>
      <path d={`M${x + 1.5} 15.5 H${x + w - 1.5}`} stroke="rgb(255 255 255 / 0.5)" strokeWidth="1" />
    </svg>
  );
}

/** Uma pilha de peças dobradas na cor do cadastro, com a foto por cima. */
function Pilha({
  item,
  ordem,
  onAbrir,
  titulo,
  sub,
}: {
  item: MapaItem;
  ordem: number;
  onAbrir: () => void;
  titulo: string;
  sub?: string;
}) {
  const n = livre(item);
  const camadas = dobras(n);
  const cor = corValida(item.variant.color);
  const borda = clara(item.variant.color) ? 'rgb(var(--c-ink) / 0.16)' : 'rgb(0 0 0 / 0.12)';
  const baixo = acabando(item);
  return (
    <li className="relative flex flex-col px-1.5 sm:px-2.5">
      <button
        type="button"
        onClick={onAbrir}
        // Mesma ordem do texto na tela (o nome falado contém o que se vê).
        aria-label={`${camadas === 0 ? 'Acabou ' : ''}${n} ${n === 1 ? 'peça' : 'peças'} ${titulo}${sub ? ` ${sub}` : ''}${baixo ? ' Acabando' : ''}. Ver foto`}
        className="group flex flex-1 flex-col items-center rounded-2xl pt-1 transition-transform duration-200 focus-visible:outline-offset-4 active:scale-[0.97]"
      >
        <div className="relative flex h-[132px] w-full max-w-[104px] flex-col-reverse items-stretch">
          {camadas === 0 ? (
            <div className="border mb-0.5 flex h-7 items-center justify-center rounded-lg border-dashed border-faint-l text-[13px] font-semibold text-faint sm:text-[12px]">
              Acabou
            </div>
          ) : (
            Array.from({ length: camadas }, (_, k) => (
              <span
                key={k}
                className="mapa-dobra relative -mt-[3px] block h-[12px] rounded-[6px] first:mt-0"
                style={{
                  background: cor,
                  boxShadow: `inset 0 0 0 1px ${borda}, inset 0 -3px 0 rgb(0 0 0 / 0.07), inset 0 2px 0 rgb(255 255 255 / 0.35)`,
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
            style={{ animationDelay: `${ordem * 45 + camadas * 28}ms`, zIndex: 20 }}
          >
            {item.productImage ? (
              <Image src={item.productImage} alt="" fill sizes="44px" className="object-cover" />
            ) : (
              <span className="block h-full w-full" style={{ background: cor }} />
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
        {baixo && (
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

function Detalhe({
  item,
  onClose,
  onVender,
  onCorrigir,
}: {
  item: MapaItem;
  onClose: () => void;
  onVender: () => void;
  onCorrigir: () => void;
}) {
  const n = livre(item);
  const titulo = `mapa-detalhe-${item.id}`;
  return (
    <Overlay
      onClose={onClose}
      variant="responsive"
      labelledBy={titulo}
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
              <div className="h-full w-full" style={{ background: corValida(item.variant.color) }} />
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
                style={{ background: corValida(item.variant.color), boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.15)' }}
              />
              <span className="text-[15px] font-semibold text-mid sm:text-[13px]">{nomeCor(item)}</span>
            </div>
            <h2 id={titulo} className="mt-1 font-sans text-[18px] leading-snug font-semibold text-ink">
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
              {n === 0 ? ' Acabou: no site aparece como esgotado.' : acabando(item) ? ' Está acabando.' : ''}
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
export function MapaEstoque({
  items,
  onVender,
  onCorrigir,
}: {
  items: MapaItem[];
  onVender: () => void;
  onCorrigir: (item: MapaItem) => void;
}) {
  const porAba = useMemo(() => {
    const m: Record<Aba, MapaItem[]> = { berco: [], solteiro: [], casal: [], queen: [], king: [], fronhas: [] };
    for (const i of items) m[abaDe(i)].push(i);
    return m;
  }, [items]);
  const abas = ABAS.filter(a => a.id !== 'berco' || porAba.berco.length > 0);
  const primeira = abas.find(a => porAba[a.id].some(i => livre(i) > 0))?.id ?? abas[0].id;
  const [escolhida, setEscolhida] = useState<Aba | null>(null);
  const aba = escolhida && abas.some(a => a.id === escolhida) ? escolhida : primeira;
  const [aberto, setAberto] = useState<MapaItem | null>(null);

  const lista = porAba[aba];
  const total = lista.reduce((s, i) => s + livre(i), 0);
  const cores = lista.filter(i => livre(i) > 0).length;
  const quaseAcabando = lista.filter(acabando).length;
  const esgotados = lista.filter(i => livre(i) === 0).length;

  const grupos = (() => {
    const m = new Map<string, MapaItem[]>();
    for (const i of lista) {
      const cat = aba === 'fronhas' ? 'Fronhas' : i.productCategory || 'Outros';
      if (!m.has(cat)) m.set(cat, []);
      m.get(cat)!.push(i);
    }
    return Array.from(m.entries())
      .sort(([a], [b]) => {
        const ia = ORDEM_CATEGORIA.indexOf(a),
          ib = ORDEM_CATEGORIA.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      })
      .map(([cat, l]) => {
        // Mesma cor duas vezes na prateleira: mostra o nome do produto embaixo.
        const repetidas = new Set(l.map(nomeCor).filter((c, k, arr) => arr.indexOf(c) !== k));
        return {
          cat,
          lista: [...l].sort((a, b) => {
            if ((livre(a) === 0) !== (livre(b) === 0)) return livre(a) === 0 ? 1 : -1;
            const [ga, va] = ordemDaCor(a.variant.color),
              [gb, vb] = ordemDaCor(b.variant.color);
            return ga - gb || va - vb || nomeCor(a).localeCompare(nomeCor(b));
          }),
          repetidas,
        };
      });
  })();

  const nomeAba = ABAS.find(a => a.id === aba)!.label;

  return (
    <section aria-label="Estoque por tamanho" className="mb-6">
      {/* Celular: uma linha só que rola de lado. Tela grande: as abas dividem a largura. */}
      <div role="tablist" aria-label="Tamanho" className="scrollbar-none flex snap-x gap-2 overflow-x-auto pb-1">
        {abas.map(a => {
          const l = porAba[a.id];
          const t = l.reduce((s, i) => s + livre(i), 0);
          const on = a.id === aba;
          return (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setEscolhida(a.id)}
              className={`border flex shrink-0 snap-start items-center gap-2 rounded-2xl py-2 pr-3.5 pl-2.5 transition-colors duration-200 sm:flex-1 sm:justify-center ${
                on ? 'border-ink bg-ink text-paper' : 'border-mist bg-paper text-ink hover:border-mist-d'
              }`}
            >
              <Desenho aba={a.id} lista={l} id={`mapa-aba-${a.id}`} pequeno />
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
        aria-label={nomeAba}
      >
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-1.5">
          <div>
            <h2 className="font-display text-[26px] leading-none text-ink">{nomeAba}</h2>
            <p className="mt-1.5 text-[15px] text-mid sm:text-[13px]">
              {total === 0 ? (
                lista.length === 0 ? (
                  'Nada cadastrado neste tamanho.'
                ) : (
                  'Tudo deste tamanho acabou.'
                )
              ) : (
                <>
                  <strong className="font-semibold text-ink">{plural(total, 'peça', 'peças')}</strong> para vender em{' '}
                  {plural(cores, aba === 'fronhas' ? 'modelo' : 'cor', aba === 'fronhas' ? 'modelos' : 'cores')}
                </>
              )}
            </p>
          </div>
          {(quaseAcabando > 0 || esgotados > 0) && (
            <p className="flex items-center gap-1.5 text-[15px] font-semibold text-amber-800 sm:text-[12px] dark:text-amber-200">
              <IconAlert size={14} />
              {[
                quaseAcabando > 0 && `${quaseAcabando} acabando`,
                esgotados > 0 && `${esgotados} ${esgotados === 1 ? 'acabou' : 'acabaram'}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>

        {lista.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <div className="opacity-60">
              <Desenho aba={aba} lista={[]} id="mapa-vazio" />
            </div>
            <p className="mt-3 text-[15px] text-faint sm:text-[13px]">
              Nenhum produto {aba === 'fronhas' ? 'de fronha' : `${nomeAba.toLowerCase()}`} cadastrado.
            </p>
            <Link href="/painel/produtos/novo" className="mt-2 text-[15px] font-semibold text-clay sm:text-[13px]">
              Cadastrar produto
            </Link>
          </div>
        ) : (
          <div key={aba}>
            {grupos.map((g, gi) => (
              <div key={g.cat} className="mt-5">
                {(grupos.length > 1 || aba !== 'fronhas') && (
                  <h3 className="mb-2 flex items-center gap-2 px-1.5 font-sans text-[15px] font-bold text-faint sm:text-[13px]">
                    {g.cat}
                    <span className="h-px flex-1 bg-mist" />
                    <span className="tabular-nums tracking-normal normal-case">
                      {plural(
                        g.lista.reduce((s, i) => s + livre(i), 0),
                        'peça',
                        'peças',
                      )}
                    </span>
                  </h3>
                )}
                <ul className="grid grid-cols-3 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
                  {g.lista.map((i, k) => (
                    <Pilha
                      key={i.id}
                      item={i}
                      ordem={gi * 3 + k}
                      onAbrir={() => setAberto(i)}
                      {...rotulo(i, aba === 'fronhas', g.repetidas.has(nomeCor(i)))}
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

      {aberto && (
        <Detalhe
          item={items.find(i => i.id === aberto.id) ?? aberto}
          onClose={() => setAberto(null)}
          onVender={onVender}
          onCorrigir={() => onCorrigir(aberto)}
        />
      )}
    </section>
  );
}
