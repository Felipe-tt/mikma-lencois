import {
  IconCard,
  IconCheck,
  IconClock,
  IconInfo,
  IconProducts,
  IconTruck,
  IconX,
  IconCube,
  IconPackage,
  IconDot,
} from '@/components/ui/Icon';
import type { OrderStatus } from '@/types';

// ─── Status steps ─────────────────────────────────────────────────────────────

// SVG ícones para cada step do progresso (sem emojis)
export function StepIcon({ status, active }: { status: OrderStatus; active: boolean }) {
  const cls = `w-4 h-4 ${active ? 'stroke-clay-l' : 'stroke-faint-l'}`;
  const base = {
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (status === 'pending_payment') {
    return <IconClock className={cls} {...base} />;
  }
  if (status === 'paid') {
    return <IconCard className={cls} {...base} />;
  }
  if (status === 'preparing') {
    return <IconPackage className={cls} {...base} />;
  }
  if (status === 'shipped') {
    return <IconTruck className={cls} {...base} />;
  }
  if (status === 'delivered') {
    return <IconCheck className={cls} {...base} />;
  }
  return null;
}

// SVG ícones para timeline interna — sempre currentColor, a cor vem do
// badge (mesmo padrão da timeline do painel, ver TIMELINE_ICON_COMP em
// /painel/pedidos/[id]/page.tsx).
export function TimelineIcon({ status }: { status: string }) {
  const base = {
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  const cls = 'w-4 h-4';
  if (status === 'created') {
    return <IconProducts className={cls} {...base} />;
  }
  if (status === 'payment_initiated' || status === 'pending_payment') {
    return <IconClock className={cls} {...base} />;
  }
  if (status === 'payment_confirmed' || status === 'paid') {
    return <IconCard className={cls} {...base} />;
  }
  if (status === 'payment_expired') {
    return <IconInfo className={cls} {...base} />;
  }
  if (status === 'payment_failed') {
    return <IconX className={cls} {...base} />;
  }
  if (status === 'preparing') {
    return <IconCube className={cls} {...base} />;
  }
  if (status === 'shipped') {
    return <IconTruck className={cls} {...base} />;
  }
  if (status === 'delivered' || status === 'ready_for_pickup') {
    return <IconCheck className={cls} {...base} />;
  }
  if (status === 'cancelled') {
    return <IconX className={cls} {...base} />;
  }
  return <IconDot className={cls} />;
}

// Mesma paleta usada na timeline do painel (TIMELINE_TONE em
// /painel/pedidos/[id]/page.tsx) — fundo pastel + texto colorido, não
// círculo sólido. Só o evento mais recente usa a cor do status; os
