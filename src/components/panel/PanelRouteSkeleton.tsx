import {
  HomeSkeleton,
  MessagesSkeleton,
  OrderSkeleton,
  OrdersSkeleton,
  ReturnsSkeleton,
} from '@/components/panel/PanelAreaSkeletons';
import { PanelDashboardSkeleton, PanelFormSkeleton, PanelSkeleton } from '@/components/panel/PanelSkeleton';
import { panelSkeletonKind } from '@/components/panel/panelSkeletonKind';

/** O mesmo esqueleto do loading.tsx da rota, que é o que a tela mostra esperando os dados. */
export function PanelRouteSkeleton({ pathname }: { pathname: string }) {
  switch (panelSkeletonKind(pathname)) {
    case 'home':
      return <HomeSkeleton />;
    case 'orders':
      return <OrdersSkeleton />;
    case 'order':
      return <OrderSkeleton />;
    case 'returns':
      return <ReturnsSkeleton />;
    case 'messages':
      return <MessagesSkeleton />;
    case 'reports':
      return <PanelDashboardSkeleton />;
    case 'form':
      return <PanelFormSkeleton />;
    default:
      return <PanelSkeleton />;
  }
}
