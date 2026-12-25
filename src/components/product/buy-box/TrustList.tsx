import Link from 'next/link';

import { WhatsAppInline } from '@/components/contact/WhatsApp';

import type { BuyBoxModel } from './buyBoxModel';

// Confiança logo abaixo da compra e a dúvida pelo WhatsApp.
export function TrustList({ f }: { f: BuyBoxModel }) {
  const { product } = f;
  return (
    <>
      {/* Confiança logo abaixo da compra. A política de trocas fica no rodapé
            e na página do pedido, sem selo de destaque aqui. */}
      <ul className="-mt-1 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-mid">
        {[
          {
            href: null,
            label: 'Envio com rastreio',
            icon: (
              <>
                <rect x="1" y="3" width="15" height="13" />
                <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                <circle cx="5.5" cy="18.5" r="2.5" />
                <circle cx="18.5" cy="18.5" r="2.5" />
              </>
            ),
          },
          {
            href: null,
            label: 'Compra segura',
            icon: (
              <>
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0110 0v4" />
              </>
            ),
          },
        ].map(t => {
          const inner = (
            <>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="shrink-0 text-clay"
              >
                {t.icon}
              </svg>
              {t.label}
            </>
          );
          return (
            <li key={t.label}>
              {t.href ? (
                <Link
                  href={t.href}
                  className="-my-2 inline-flex items-center gap-1.5 py-2 underline-offset-4 hover:text-ink hover:underline"
                >
                  {inner}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1.5">{inner}</span>
              )}
            </li>
          );
        })}
      </ul>

      {/* Dúvida antes de comprar: conversa já abre com o produto. */}
      <WhatsAppInline
        className="-mt-2 self-start"
        message={`Olá! Tenho uma dúvida sobre o ${product.name}: ${process.env.NEXT_PUBLIC_APP_URL ?? 'https://mikma.com.br'}/produtos/${product.id}`}
      />
    </>
  );
}
