import { IconHome, IconTruck } from '@/components/ui/Icon';

// ── Carrier icon ─────────────────────────────────────────────────────────────
export function CarrierIcon({ carrier }: { carrier: string }) {
  const cls = 'w-4 h-4 shrink-0';
  if (carrier === 'pickup') {
    return <IconHome strokeLinejoin="miter" className={cls} />;
  }
  if (carrier === 'uber_direct') {
    return (
      /* moto / scooter icon */
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cls}
      >
        <circle cx="5.5" cy="17.5" r="2.5" />
        <circle cx="18.5" cy="17.5" r="2.5" />
        <path d="M8 17.5h7M15 17.5V9l3 2 2-2" />
        <path d="M6 9l3-4h5l2 4" />
        <path d="M6 9h9" />
      </svg>
    );
  }
  if (carrier.startsWith('jadlog')) {
    return <IconTruck strokeLinejoin="miter" className={cls} />;
  }
  // correios_pac, correios_sedex, outros
  return <IconTruck strokeLinejoin="miter" className={cls} />;
}
