/**
 * Bandeiras aceitas no cartão (as que a AbacatePay processa), em selos
 * pequenos ao lado de "Cartão de crédito", como nos checkouts grandes.
 */

const BRANDS: { key: string; name: string; art: React.ReactNode }[] = [
  {
    key: 'VISA',
    name: 'Visa',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#fff" />
        <text x="16" y="13.6" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="8.6" fontStyle="italic" fontWeight="800" fill="#1A1F71" letterSpacing="-0.2">VISA</text>
      </svg>
    ),
  },
  {
    key: 'MASTERCARD',
    name: 'Mastercard',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#fff" />
        <circle cx="12.6" cy="10" r="5.6" fill="#EB001B" />
        <circle cx="19.4" cy="10" r="5.6" fill="#F79E1B" />
        <path d="M16 5.6a5.6 5.6 0 010 8.8 5.6 5.6 0 010-8.8z" fill="#FF5F00" />
      </svg>
    ),
  },
  {
    key: 'ELO',
    name: 'Elo',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#000" />
        <text x="16" y="13.8" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="9" fontWeight="700" fill="#fff">elo</text>
      </svg>
    ),
  },
  {
    key: 'AMEX',
    name: 'American Express',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#2E77BC" />
        <text x="16" y="12.9" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="6.4" fontWeight="800" fill="#fff" letterSpacing="0.2">AMEX</text>
      </svg>
    ),
  },
  {
    key: 'HIPERCARD',
    name: 'Hipercard',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#B3131B" />
        <text x="16" y="12.8" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="6" fontWeight="700" fill="#fff">Hiper</text>
      </svg>
    ),
  },
];

export function CardBrands({ className = '' }: { className?: string }) {
  return (
    <ul className={`flex items-center gap-1 ${className}`} aria-label="Bandeiras aceitas">
      {BRANDS.map(b => (
        <li key={b.name} title={b.name} className="border-mist border h-5 w-8 overflow-hidden rounded-[4px]">
          <span className="sr-only">{b.name}</span>
          <span aria-hidden="true" className="block h-full w-full">{b.art}</span>
        </li>
      ))}
    </ul>
  );
}

/** Nome da bandeira para o cliente ("Visa", "Mastercard"...). */
export function brandName(brand: string): string {
  return BRANDS.find(b => b.key === brand)?.name ?? 'Cartão';
}

/** Selo de uma bandeira (cartão salvo). Bandeira desconhecida: ícone de cartão. */
export function BrandMark({ brand, className = '' }: { brand: string; className?: string }) {
  const art = BRANDS.find(b => b.key === brand)?.art;
  return (
    <span aria-hidden="true" className={`border-mist border inline-block h-6 w-9 shrink-0 overflow-hidden rounded-[5px] ${className}`}>
      {art ?? (
        <svg viewBox="0 0 32 20" className="h-full w-full">
          <rect width="32" height="20" rx="3" fill="#E6DFD5" />
          <rect x="4" y="6" width="24" height="2.4" fill="#705A48" />
          <rect x="4" y="12" width="9" height="2" rx="1" fill="#705A48" />
        </svg>
      )}
    </span>
  );
}
