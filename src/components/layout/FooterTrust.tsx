import { GoogleReviewsBadge } from '@/components/layout/GoogleReviewsBadge';
import { TrustpilotWidget } from '@/components/layout/TrustpilotWidget';

/**
 * Faixa de confiança do rodapé: as formas de pagamento aceitas e o selo
 * oficial do Google Avaliações do Consumidor e o widget do Trustpilot. Só selo de verdade, dado por
 * quem verifica a loja: desenho de selo sem ninguém por trás é propaganda
 * enganosa (CDC, art. 37).
 */

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <li title={label} className="bg-white flex h-8 w-12 items-center justify-center rounded-md shadow-[0_1px_2px_rgb(0_0_0/0.25)]">
      <span className="sr-only">{label}</span>
      {children}
    </li>
  );
}

function PaymentMarks() {
  return (
    <ul aria-label="Formas de pagamento" className="flex flex-wrap items-center justify-center gap-2">
      <Card label="Pix">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <g transform="translate(9 10) rotate(45)" fill="#32BCAD">
            <rect x="-6.5" y="-6.5" width="5.5" height="5.5" rx="1.2" />
            <rect x="1" y="-6.5" width="5.5" height="5.5" rx="1.2" />
            <rect x="-6.5" y="1" width="5.5" height="5.5" rx="1.2" />
            <rect x="1" y="1" width="5.5" height="5.5" rx="1.2" />
          </g>
          <text x="20" y="14.5" fontFamily="Arial, sans-serif" fontSize="12" fontWeight="700" fill="#5E6B6A">pix</text>
        </svg>
      </Card>
      <Card label="Visa">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <text x="24" y="15.5" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="15" fontStyle="italic" fontWeight="900" fill="#1A1F71">VISA</text>
        </svg>
      </Card>
      <Card label="Mastercard">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <circle cx="19" cy="10" r="8" fill="#EB001B" />
          <circle cx="29" cy="10" r="8" fill="#F79E1B" />
          <path d="M24 3.8a8 8 0 0 1 0 12.4 8 8 0 0 1 0-12.4z" fill="#FF5F00" />
        </svg>
      </Card>
      <Card label="Elo">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <text x="24" y="15.5" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="15" fontWeight="800" fill="#000">elo</text>
          <circle cx="12" cy="10" r="2" fill="#FFCB05" />
          <circle cx="36" cy="10" r="2" fill="#EF4123" />
        </svg>
      </Card>
    </ul>
  );
}

export function FooterTrust() {
  return (
    <div className="flex flex-col items-center gap-7 border-b border-paper/[0.07] py-8 lg:flex-row lg:justify-between">
      <PaymentMarks />
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
        <TrustpilotWidget />
        <GoogleReviewsBadge />
      </div>
    </div>
  );
}
