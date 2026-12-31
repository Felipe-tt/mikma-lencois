'use client';

import Link from 'next/link';

import { IconCheckSmall, IconClose } from '@/components/ui/Icon';
import { withoutColor } from '@/lib/catalog/catalogUrl';
import { useFilterLink, usePick } from '@/lib/hooks/useCatalogPick';

interface Option {
  key: string;
  label: string;
  /** Link com esta opção marcada; tocar na marcada tira o filtro. */
  href: string;
  offHref: string;
  on: boolean;
}

const rowLabel = 'w-[4.75rem] shrink-0 text-[12.5px] leading-tight text-mid sm:w-auto sm:pr-1';

/** Faixas de preço no PIX: pílulas, como o preço verde do cartão. */
export function PriceFilter({ items }: { items: Option[] }) {
  const { active, pick } = usePick<string | null>(items.find(i => i.on)?.key ?? null, 'preco');
  return (
    <div className="flex items-center gap-2">
      <span className={rowLabel}>Preço no PIX</span>
      <ul className="flex w-max gap-2">
        {items.map(o => {
          const on = active === o.key;
          return (
            <li key={o.key}>
              <Link
                href={o.on ? o.offHref : o.href}
                scroll={false}
                onClick={e => pick(e, on ? null : o.key, on ? null : o.key)}
                aria-current={o.on ? 'page' : undefined}
                className={`border tabular-nums flex h-11 items-center gap-1.5 rounded-full px-4 text-[13px] whitespace-nowrap transition-[border-color,background-color,color,scale] duration-150 ease-out active:scale-[0.97] active:duration-100 motion-reduce:active:scale-100 ${on ? 'border-ink bg-ink text-paper' : 'bg-paper border-mist-d text-ink hover:border-ink/50 hover:bg-warm/60'}`}
              >
                {on && <IconCheckSmall size={14} strokeWidth={2.2} />}
                {o.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Cores do catálogo em bolinhas, da mais clara para a mais escura. Dá para
 * marcar mais de uma (Areia e Branco mostra as duas); tocar numa marcada
 * tira só ela. O nome vai para o leitor de tela e na dica do mouse.
 */
export function ColorFilter({ items }: { items: Array<Omit<Option, 'offHref'> & { hex: string; light: boolean }> }) {
  const { active, pick } = usePick(
    items.filter(i => i.on).map(i => i.key),
    'cor',
  );
  const toggled = (key: string) =>
    items.map(i => i.key).filter(k => (k === key ? !active.includes(k) : active.includes(k)));
  const shown = items.filter(i => active.includes(i.key));
  return (
    <div className="flex items-center gap-2">
      <span className={rowLabel}>
        Cor
        {/* O nome da cor marcada, à vista: a bolinha sozinha não diz se é
            Areia ou Bege. Com mais de uma, quantas (os nomes vão nos filtros
            ligados, logo abaixo). */}
        {shown.length > 0 && (
          <span className="block truncate font-semibold text-ink sm:ml-1 sm:inline">
            {shown.length === 1 ? shown[0].label : `${shown.length} cores`}
          </span>
        )}
      </span>
      <ul className="flex w-max gap-0.5">
        {items.map(o => {
          const on = active.includes(o.key);
          return (
            <li key={o.key}>
              <Link
                href={o.href}
                scroll={false}
                onClick={e => pick(e, toggled(o.key), toggled(o.key).join(','))}
                aria-current={o.on ? 'true' : undefined}
                aria-label={o.label}
                title={o.on ? `${o.label} (toque para tirar)` : o.label}
                className="group grid size-11 place-items-center rounded-full"
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: o.hex }}
                  className={`grid size-7 place-items-center rounded-full transition-[box-shadow,scale] duration-150 ease-out group-active:scale-90 group-active:duration-100 motion-reduce:group-active:scale-100 ${o.light ? 'shadow-[inset_0_0_0_1px_rgba(40,24,12,0.22)]' : ''} ${on ? 'ring-2 ring-ink ring-offset-2 ring-offset-paper' : 'group-hover:ring-1 group-hover:ring-mist-d group-hover:ring-offset-2 group-hover:ring-offset-paper'}`}
                >
                  {on && <IconCheckSmall size={14} strokeWidth={2.4} className={o.light ? 'text-ink' : 'text-paper'} />}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Filtros ligados, cada um com o X para tirar só ele, e "Limpar filtros" para tirar todos. */
export function ActiveFilters({
  chips,
  clearHref,
}: {
  chips: Array<{ label: string; href: string; param: string; color?: string }>;
  clearHref: string;
}) {
  const follow = useFilterLink();
  if (!chips.length) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 sm:mb-6">
      <span className="sr-only">Filtros ligados:</span>
      {chips.map(c => (
        <Link
          key={c.label}
          href={c.href}
          scroll={false}
          onClick={e => follow(e, c.param, search => c.color && withoutColor(search, c.color))}
          aria-label={`Tirar filtro ${c.label}`}
          className="border border-mist relative flex h-9 items-center gap-1.5 rounded-full bg-warm/70 pr-2.5 pl-3.5 text-[12.5px] text-ink transition-colors duration-150 before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hover:border-mist-d hover:bg-warm"
        >
          {c.label}
          <IconClose size={13} strokeWidth={2} className="text-mid" />
        </Link>
      ))}
      <Link
        href={clearHref}
        scroll={false}
        className="relative ml-1 text-[12.5px] font-medium text-clay underline-offset-4 before:absolute before:-inset-x-2 before:-inset-y-3.5 before:content-[''] hover:text-clay-d hover:underline"
      >
        Limpar filtros
      </Link>
    </div>
  );
}
