import Image from 'next/image';

import { GoogleRatingBadge } from '@/components/layout/GoogleRatingBadge';
import { GoogleReviewsBadge } from '@/components/layout/GoogleReviewsBadge';
import { TrustpilotWidget } from '@/components/layout/TrustpilotWidget';
import type { GoogleRating } from '@/lib/content/types';

/**
 * Faixa de confiança do rodapé: as formas de pagamento aceitas e o selo
 * oficial do Google Avaliações do Consumidor, a nota do perfil no Google
 * Maps e o widget do Trustpilot. Só selo de verdade, dado por
 * quem verifica a loja: desenho de selo sem ninguém por trás é propaganda
 * enganosa (CDC, art. 37).
 */

/**
 * Marcas oficiais (vetores dos manuais de marca de cada bandeira; o
 * símbolo do Pix é o do manual do Banco Central), em public/pagamento.
 */
const PAYMENTS = [
  { file: 'pix', label: 'Pix' },
  { file: 'visa', label: 'Visa' },
  { file: 'mastercard', label: 'Mastercard' },
  // Só as bandeiras que a processadora aceita: Elo e outras eram recusadas
  // no pagamento, e mostrar o selo prometia o que a loja não aceita.
] as const;

function PaymentMarks() {
  return (
    <ul aria-label="Formas de pagamento" className="flex flex-wrap items-center justify-center gap-2">
      {PAYMENTS.map(p => (
        <li
          key={p.file}
          title={p.label}
          className="bg-white flex h-9 w-14 items-center justify-center rounded-md shadow-[0_1px_2px_rgb(0_0_0/0.25)]"
        >
          <Image
            src={`/pagamento/${p.file}.svg`}
            alt={p.label}
            width={40}
            height={24}
            unoptimized
            className="h-6 w-10 object-contain"
          />
        </li>
      ))}
    </ul>
  );
}

export function FooterTrust({ googleRating }: { googleRating?: GoogleRating | null }) {
  return (
    <div className="flex flex-col items-center gap-7 border-b border-paper/[0.07] py-8 lg:flex-row lg:justify-between">
      <PaymentMarks />
      <div className="flex flex-wrap items-center justify-center gap-3">
        <TrustpilotWidget />
        {googleRating && <GoogleRatingBadge rating={googleRating} />}
        <GoogleReviewsBadge />
      </div>
    </div>
  );
}
