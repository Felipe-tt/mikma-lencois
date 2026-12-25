import type { ReactNode } from 'react';

type CardIcon = React.FC<{ size?: number; className?: string }>;

/**
 * Bloco com título que separa os assuntos de uma tela. Cada tela tinha o
 * seu Card; os três desenhos continuam, cada um num `variant`:
 *
 * - `painel` (Configurações): faixa de cabeçalho com ícone, explicação e,
 *   à direita, o botão de prévia (`aside`).
 * - `ficha` (detalhe do pedido no painel): título curto e uma dica à
 *   direita, como "2 peças".
 * - `loja` (Meu perfil): título na fonte da marca, sem ícone.
 */
export function Card({
  variant,
  title,
  desc,
  icon: IconComp,
  aside,
  children,
}: {
  variant: 'painel' | 'ficha' | 'loja';
  title: ReactNode;
  desc?: ReactNode;
  icon?: CardIcon;
  aside?: ReactNode;
  children: ReactNode;
}) {
  if (variant === 'loja') {
    return (
      <section className="border border-mist bg-paper rounded-3xl p-6 sm:p-7">
        <h2 className="font-display text-[1.35rem] leading-tight font-normal text-ink">{title}</h2>
        <p className="mt-1 mb-5 text-[13px] leading-relaxed text-mid">{desc}</p>
        {children}
      </section>
    );
  }

  if (variant === 'ficha') {
    return (
      <section className="bg-paper border border-mist overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2.5 px-5 pt-4 pb-1">
          {IconComp && <IconComp size={16} className="shrink-0 text-clay" />}
          <h2 className="font-sans text-[15px] font-semibold text-ink">{title}</h2>
          {aside && <span className="ml-auto text-[13px] text-faint sm:text-[12px]">{aside}</span>}
        </div>
        <div className="px-5 pb-3">{children}</div>
      </section>
    );
  }

  return (
    <div className="border border-mist bg-white overflow-hidden rounded-xl dark:bg-warm">
      <div className="bg-paper border-mist flex items-start justify-between gap-3 border-b px-5 py-4">
        <div className="flex items-start gap-3">
          {IconComp ? <IconComp size={18} className="mt-0.5 shrink-0 text-mid" /> : null}
          <div>
            <p className="text-[15px] font-bold text-ink">{title}</p>
            <p className="mt-0.5 text-[15px] leading-snug text-mid sm:text-[13px]">{desc}</p>
          </div>
        </div>
        {aside && <div className="shrink-0 pt-0.5">{aside}</div>}
      </div>
      <div className="flex flex-col gap-4 px-5 py-5">{children}</div>
    </div>
  );
}
