'use client';

import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';

import { getOpenStatus, parseBusinessHours } from '@/lib/content/businessHours';
import { whatsappWithText } from '@/lib/content/whatsapp';
import { useNow } from '@/lib/hooks/useClientOnly';

/**
 * Contato pelo WhatsApp em pontos discretos da loja: link de texto na
 * compra e no checkout, item no menu do celular e um botão pequeno no
 * canto das páginas de navegação. O número vem das Configurações.
 */

interface Ctx {
  href: string | null;
  hours?: string;
  holiday?: string;
  timeZone?: string;
}
const WhatsAppContext = createContext<Ctx>({ href: null });

export function WhatsAppProvider({ href, hours, holiday, timeZone, children }: Ctx & { children: React.ReactNode }) {
  return <WhatsAppContext.Provider value={{ href, hours, holiday, timeZone }}>{children}</WhatsAppContext.Provider>;
}

export function useWhatsApp() {
  return useContext(WhatsAppContext);
}

/** "respondemos a partir das 8h" fora do horário (só depois de montar: o horário é do aparelho). */
function useClosedHint(hours?: string, timeZone?: string, holiday?: string) {
  const now = useNow();
  if (!hours || now === null) return '';
  try {
    const st = getOpenStatus(parseBusinessHours(hours, holiday), timeZone);
    if (st.isOpen) return '';
    const label = st.nextChangeLabel ?? '';
    const today = label.match(/^Abre hoje às (.+)$/);
    if (today) return `Respondemos a partir das ${today[1]}`;
    return label ? `Respondemos quando abrir (${label.charAt(0).toLowerCase()}${label.slice(1)})` : '';
  } catch {
    return '';
  }
}

export function WhatsAppIcon({ size = 15, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.4z" />
      <path d="M9 8.6c.2-.5.5-.6.9-.6h.4c.2 0 .4.1.5.4l.6 1.5c.1.3 0 .5-.1.7l-.5.6c.6 1.2 1.6 2.1 2.8 2.7l.6-.6c.2-.2.5-.2.7-.1l1.5.7c.3.1.4.3.4.6v.4c0 .4-.2.7-.6.9-.6.3-1.4.4-2.2.1-2.3-.8-4.2-2.7-5-5-.2-.8-.2-1.6 0-2.2z" />
    </svg>
  );
}

/** Link de texto pequeno: "Dúvida? Fale no WhatsApp". */
export function WhatsAppInline({
  label = 'Dúvida? Fale no WhatsApp',
  message,
  className = '',
}: {
  label?: string;
  message: string;
  className?: string;
}) {
  const { href } = useWhatsApp();
  if (!href) return null;
  return (
    <a
      href={whatsappWithText(href, message)}
      target="_blank"
      rel="noopener noreferrer"
      className={`relative inline-flex items-center gap-1.5 text-[12.5px] text-mid underline-offset-4 transition-colors after:absolute after:-inset-x-1 after:-inset-y-3 hover:text-ink hover:underline ${className}`}
    >
      <WhatsAppIcon size={14} />
      {label}
    </a>
  );
}

// Só nas páginas de navegação. Produto já tem o link perto da compra e a
// barra fixa; checkout tem o próprio link; painel, conta e login não.
const FLOAT_PATHS = [
  /^\/$/,
  /^\/produtos\/?$/,
  /^\/carrinho\/?$/,
  /^\/guia-de-tamanhos\/?$/,
  /^\/sobre\/?$/,
  /^\/favoritos\/?$/,
];

/** Botão pequeno no canto, que só aparece depois de rolar um pouco. */
export function WhatsAppFloat() {
  const { href, hours, holiday, timeZone } = useWhatsApp();
  const pathname = usePathname() ?? '';
  const [shown, setShown] = useState(false);
  const hint = useClosedHint(hours, timeZone, holiday);
  const allowed = FLOAT_PATHS.some(r => r.test(pathname));

  useEffect(() => {
    if (!allowed) return;
    const onScroll = () => setShown(window.scrollY > 360);
    // No quadro seguinte: ler a rolagem durante a abertura força o cálculo da página.
    const first = requestAnimationFrame(onScroll);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener('scroll', onScroll);
    };
  }, [allowed]);

  if (!href || !allowed) return null;
  const label = hint ? `Falar no WhatsApp. ${hint}` : 'Falar no WhatsApp';
  // Região com nome (leitor de tela acha o atendimento) e, escondido, fora
  // do Tab: antes o foco caía num botão invisível.
  return (
    <aside aria-label="Atendimento pelo WhatsApp">
      <a
        href={whatsappWithText(href, 'Olá! Vim pelo site da Mikma e tenho uma dúvida.')}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        aria-hidden={!shown}
        tabIndex={shown ? undefined : -1}
        data-no-print
        className={`border border-mist wa-float group fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 flex h-11 items-center rounded-full bg-paper/90 text-mid shadow-[0_6px_20px_-10px_rgba(40,24,12,0.45)] backdrop-blur-md transition-[opacity,translate,color] hover:text-ink sm:right-6 sm:bottom-6 ${shown ? 'translate-y-0 opacity-100 duration-toast ease-enter' : 'pointer-events-none translate-y-3 opacity-0 duration-exit ease-exit motion-reduce:translate-y-0'}`}
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center">
          <WhatsAppIcon size={19} />
        </span>
        {/* No computador, o texto abre ao passar o mouse. */}
        <span className="hidden max-w-0 overflow-hidden text-[12.5px] whitespace-nowrap transition-[max-width] duration-300 ease-out group-hover:max-w-[16rem] group-focus-visible:max-w-[16rem] sm:block">
          <span className="block pr-4">{hint || 'Falar no WhatsApp'}</span>
        </span>
      </a>
    </aside>
  );
}
