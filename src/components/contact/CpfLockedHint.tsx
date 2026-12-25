'use client';
import { useWhatsApp } from '@/components/contact/WhatsApp';
import { whatsappWithText } from '@/lib/content/whatsapp';

/**
 * Aviso do CPF travado depois da primeira compra (lib/orders/cpfLock.ts),
 * com o WhatsApp da loja quando houver.
 */
export function CpfLockedHint({ id, className = '' }: { id?: string; className?: string }) {
  const { href } = useWhatsApp();
  return (
    <p id={id} className={`mt-1.5 text-[11.5px] text-faint ${className}`}>
      Para trocar o CPF,{' '}
      {href ? (
        <a
          href={whatsappWithText(href, 'Olá! Preciso corrigir o CPF da minha conta.')}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-ink"
        >
          fale com a loja
        </a>
      ) : (
        'fale com a loja'
      )}
      .
    </p>
  );
}
