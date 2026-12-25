import Link from 'next/link';

import { IconArrowLeft } from '@/components/ui/Icon';

// "Voltar" do painel, sempre igual: em cima do título, seta com texto ao
// lado e 48px de toque. Antes cada tela tinha o seu (só a seta, "Estoque",
// "Voltar ao pedido"), e a seta sozinha não dizia para onde ia.
const backClass =
  '-ml-2 mb-1 inline-flex min-h-12 items-center gap-2 rounded-xl px-2 text-[15px] font-semibold text-mid transition-[background-color,color] duration-150 hover:bg-warm hover:text-ink active:bg-warm';

export function PanelBackLink({
  href,
  children,
  onClick,
}: {
  href: string;
  children: React.ReactNode;
  /** Quando voltar precisa de lógica (ex.: voltar no histórico do navegador). */
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link href={href} onClick={onClick} className={backClass}>
      <IconArrowLeft size={18} />
      {children}
    </Link>
  );
}
