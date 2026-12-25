'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { IconAlert, IconEdit, IconPlusCircle, IconPrint } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { plural } from '@/lib/shared/plural';

import {
  CATEGORY_ORDER,
  Drawing,
  type MapItem,
  Stack,
  TABS,
  type Tab,
  colorName,
  colorOrder,
  freeQty,
  label,
  runningLow,
  tabOf,
  validColor,
} from './StockMapDrawing';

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
