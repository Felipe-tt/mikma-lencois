import { IconTruck, IconPackage } from '@/components/ui/Icon';
// Ícones dos três selos de confiança da página do produto (e da prévia no painel).
export function TruckIcon() {
  return <IconTruck size={15} strokeWidth={1.6} strokeLinejoin="miter" />;
}
export function PackageIcon() {
  return <IconPackage size={15} strokeWidth={1.6} strokeLinejoin="miter" />;
}
// Selo "pagamento PIX" (quadro com +); a marca do Pix é o ui/PixIcon.
export function PixSealIcon() {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M12 7v10M7 12h10" />
    </svg>
  );
}
