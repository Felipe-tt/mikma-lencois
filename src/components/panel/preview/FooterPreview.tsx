'use client';

import { parseBusinessHours, getOpenStatus } from '@/lib/content/businessHours';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import type { StoreSettings } from '@/lib/settings/storeSettings';

/** Espelha src/components/layout/Footer.tsx */
export function FooterPreview({ s }: { s: StoreSettings }) {
  const year = new Date().getFullYear();
  const storeName = s.storeName || 'Mikma Lençóis';
  const wa = storeWhatsapp(s);
  const socialLabels = [s.instagramUrl && 'Instagram', wa && 'WhatsApp'].filter(Boolean) as string[];
  const status = s.businessHours ? getOpenStatus(parseBusinessHours(s.businessHours), s.businessHoursTimezone) : null;

  return (
    <footer className="bg-ink text-paper">
      <div className="border-t border-paper/[0.07] px-6 py-10 sm:px-10">
        <div className="grid grid-cols-2 gap-8 border-b border-paper/[0.07] pb-9 sm:grid-cols-4">
          <div className="col-span-2 flex flex-col gap-4 sm:col-span-1">
            <div className="h-5 w-24 rounded-sm bg-paper/15" />
            <p className="max-w-[20ch] text-[12px] leading-relaxed text-paper/45">{s.storeSlogan}</p>
            {socialLabels.length > 0 && (
              <div className="mt-1 flex items-center gap-3">
                {socialLabels.map(label => (
                  <span key={label} className="text-[10px] font-semibold tracking-[0.12em] text-paper/40 uppercase">
                    {label}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="mb-4 text-[8px] font-bold tracking-[0.24em] text-paper/30 uppercase">Loja</p>
            <ul className="flex flex-col gap-2.5">
              <li className="text-[12px] text-paper/50">Produtos</li>
              <li className="text-[12px] text-paper/50">Sobre nós</li>
            </ul>
          </div>

          <div>
            <p className="mb-4 text-[8px] font-bold tracking-[0.24em] text-paper/30 uppercase">Conta</p>
            <ul className="flex flex-col gap-2.5">
              <li className="text-[12px] text-paper/50">Meus pedidos</li>
              <li className="text-[12px] text-paper/50">Minha conta</li>
            </ul>
          </div>

          <div>
            <p className="mb-4 text-[8px] font-bold tracking-[0.24em] text-paper/30 uppercase">Contato</p>
            <ul className="flex flex-col gap-2.5">
              {status && (
                <li className="flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.isOpen ? 'bg-green-400' : 'bg-paper/25'}`}
                  />
                  <span className={`text-[12px] ${status.isOpen ? 'text-green-400/90' : 'text-paper/50'}`}>
                    {status.isOpen ? 'Aberto agora' : 'Fechado agora'}
                  </span>
                </li>
              )}
              {s.storeEmail && <li className="text-[12px] text-paper/50">{s.storeEmail}</li>}
              <li className="text-[12px] text-paper/50">Privacidade</li>
              <li className="text-[12px] text-paper/50">Termos de uso</li>
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-6">
          <p className="text-[10px] text-paper/35">
            © {year} {storeName} · Todos os direitos reservados
          </p>
          <div className="flex items-center gap-3">
            <span className="text-paper/10">·</span>
            <span className="text-[9px] font-semibold tracking-[0.1em] text-paper/25 uppercase">PIX</span>
            <span className="text-paper/10">·</span>
            <span className="text-[9px] tracking-[0.16em] text-paper/25 uppercase">
              {(s.storeCity || '').toUpperCase().replace(', ', '\u00a0·\u00a0')}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
