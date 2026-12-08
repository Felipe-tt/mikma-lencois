/**
 * Bandeiras aceitas no cartão (as que a AbacatePay processa), em selos
 * pequenos ao lado de "Cartão de crédito", como nos checkouts grandes.
 */

const BRANDS: { name: string; art: React.ReactNode }[] = [
  {
    name: 'Visa',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#fff" />
        <text x="16" y="13.6" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="8.6" fontStyle="italic" fontWeight="800" fill="#1A1F71" letterSpacing="-0.2">VISA</text>
      </svg>
    ),
  },
  {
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
    name: 'Elo',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#000" />
        <text x="16" y="13.8" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="9" fontWeight="700" fill="#fff">elo</text>
      </svg>
    ),
  },
  {
    name: 'American Express',
    art: (
      <svg viewBox="0 0 32 20" className="h-full w-full">
        <rect width="32" height="20" rx="3" fill="#2E77BC" />
        <text x="16" y="12.9" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="6.4" fontWeight="800" fill="#fff" letterSpacing="0.2">AMEX</text>
      </svg>
    ),
  },
  {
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
