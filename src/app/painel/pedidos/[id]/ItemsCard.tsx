import Link from 'next/link';

import { PackagePieces } from '@/components/panel/PackagePieces';
import { SwappedPillowcase } from '@/components/panel/SwappedPillowcase';
import { Card } from '@/components/ui/Card';
import { IconProducts, IconPrint } from '@/components/ui/Icon';
import { Thumb } from '@/components/ui/Thumb';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { plural } from '@/lib/shared/plural';
import { formatCurrency } from '@/lib/utils/format';

import type { OrderPageModel } from './orderModel';

// Itens: o que pegar na prateleira, com foto grande e a quantidade em destaque.
export function ItemsCard({ f }: { f: OrderPageModel }) {
  const { order, pecas } = f;
  return (
    <>
      {/* ── Itens: o que pegar na prateleira, com foto grande e a quantidade em destaque ── */}
      <Card
        variant="ficha"
        title={order.status === 'paid' || order.status === 'preparing' ? 'O que separar' : 'Peças do pedido'}
        icon={IconProducts}
        aside={plural(pecas, 'peça', 'peças')}
      >
        <ul className="divide-y divide-mist">
          {order.items.map((item, i) => {
            const details = [
              SIZE_LABEL[item.variant.size] ?? item.variant.size,
              item.variant.colorName || item.variant.color,
              item.variant.fabric,
            ].filter(Boolean);
            return (
              <li key={i} className="flex items-center gap-3.5 py-3">
                <div className="border border-mist relative h-20 w-16 shrink-0 overflow-hidden rounded-xl bg-warm">
                  {item.image && <Thumb src={item.image} alt={item.productName} sizes="64px" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-snug font-semibold text-ink sm:text-[14px]">{item.productName}</p>
                  {details.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {details.map(d => (
                        <span
                          key={d}
                          className="rounded-full bg-warm px-2.5 py-0.5 text-[15px] font-medium text-ink sm:text-[12px]"
                        >
                          {d}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="mt-1.5 text-[14px] text-faint sm:text-[12px]">
                    {formatCurrency(item.unitPrice)} cada · <span className="font-mono">{item.sku}</span>
                  </p>
                  {(item.note || item.swapSku) && <SwappedPillowcase item={item} />}
                </div>
                <span
                  className={`tabular-nums flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl px-2 text-[16px] font-bold ${item.quantity > 1 ? 'bg-clay text-paper' : 'bg-warm text-ink'}`}
                >
                  <span aria-hidden="true">{item.quantity}x</span>
                  <span className="sr-only">
                    {item.quantity} {item.quantity === 1 ? 'unidade' : 'unidades'}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
        {(order.status === 'paid' || order.status === 'preparing') && (
          <Link
            href={`/painel/pedidos/${order.id}/etiqueta`}
            className="border border-mist mt-1 flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
          >
            <IconPrint size={14} /> Imprimir lista para separar
          </Link>
        )}
      </Card>

      <PackagePieces order={order} />
    </>
  );
}
