'use client';
import { getOpenStatus, parseBusinessHours } from '@/lib/content/businessHours';
import { useNow } from '@/lib/hooks/useClientOnly';

/**
 * Selo "Atendimento aberto agora" do rodapé. A hora só é lida no navegador:
 * ler durante o prerender abre um trecho dinâmico no HTML estático. O lugar
 * do selo existe desde o HTML (antes ele surgia depois e empurrava o WhatsApp
 * e o e-mail 36 px para baixo); ele só aparece no lugar, com um fade curto.
 */
export function OpenNowStatus({
  businessHours,
  holidayHours,
  timeZone,
}: {
  businessHours: string;
  holidayHours?: string;
  timeZone?: string;
}) {
  const now = useNow();
  const status = now !== null ? getOpenStatus(parseBusinessHours(businessHours, holidayHours), timeZone) : null;
  return (
    <li aria-hidden={status ? undefined : true}>
      <span
        className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] whitespace-nowrap transition-opacity duration-200 ease-out ${status?.isOpen ? 'bg-green-400/10 text-green-300' : 'bg-paper/[0.06] text-paper/60'} ${status ? '' : 'opacity-0'}`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${status?.isOpen ? 'bg-green-400' : 'bg-paper/35'}`}
          aria-hidden="true"
        />
        {/* Loja online não "fecha": o horário é do atendimento. */}
        {status?.isOpen ? 'Atendimento aberto agora' : 'Atendimento fechado · pedidos 24h'}
      </span>
    </li>
  );
}
