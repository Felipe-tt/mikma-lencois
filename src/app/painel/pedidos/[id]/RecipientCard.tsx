import { Card } from '@/components/ui/Card';
import { IconUser, IconChevronDown } from '@/components/ui/Icon';
import { InfoRow } from '@/components/ui/InfoRow';
import { maskCep, maskPhone } from '@/lib/shared/masks';
import type { Order } from '@/types';

import { formatDateTime, ARROW } from './orderLabels';
import type { OrderPageModel } from './orderModel';

// Para quem vai: cliente e endereço juntos, como na etiqueta do pacote.
export function RecipientCard({ f }: { f: OrderPageModel }) {
  const { order, customer, copied, piiFailed, copy, customerPhone, isPickupOrder } = f;
  return (
    <Card variant="ficha" title={isPickupOrder ? 'Quem vai buscar' : 'Para quem vai'} icon={IconUser}>
      <div className="py-2">
        <p className="text-[16px] font-semibold text-ink">
          {customer?.name || (order as Order & { customerName?: string }).customerName || 'Cliente'}
        </p>
        {isPickupOrder ? (
          <p className="mt-1 text-[15px] text-mid sm:text-[13px]">Vai buscar o pedido na loja.</p>
        ) : (
          <address className="mt-1 text-[15px] leading-relaxed text-ink not-italic sm:text-[14px]">
            {order.address.street}, {order.address.number}
            {order.address.complement ? ` (${order.address.complement})` : ''}
            <br />
            {order.address.neighborhood}, {order.address.city} / {order.address.state}
            <br />
            CEP {maskCep(order.address.cep)}
          </address>
        )}
      </div>
      <div className="flex flex-wrap gap-2 pt-1 pb-2">
        {customerPhone && (
          <>
            <a
              href={`https://wa.me/55${customerPhone}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center rounded-full bg-emerald-50 px-4 text-[15px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 sm:text-[13px] dark:bg-emerald-500/10 dark:text-emerald-300"
            >
              WhatsApp
            </a>
            <a
              href={`tel:+55${customerPhone}`}
              className="border border-mist inline-flex min-h-12 items-center rounded-full px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
            >
              Ligar {maskPhone(customerPhone)}
            </a>
          </>
        )}
        {!isPickupOrder && (
          <button
            onClick={() =>
              copy(
                `${order.address.street}, ${order.address.number}${order.address.complement ? `, ${order.address.complement}` : ''}, ${order.address.neighborhood}, ${order.address.city} - ${order.address.state}, CEP ${maskCep(order.address.cep)}`,
                'address',
              )
            }
            className="border border-mist inline-flex min-h-12 items-center rounded-full px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
          >
            {copied === 'address' ? 'Endereço copiado!' : 'Copiar endereço'}
          </button>
        )}
      </div>
      <details className="group border-t border-warm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[15px] font-medium text-mid sm:text-[13px]">
          Mais dados do cliente
          <IconChevronDown size={14} strokeWidth={2} className={ARROW} />
        </summary>
        {customer ? (
          <>
            <InfoRow label="E-mail" value={customer.email} />
            {/* Comprou sem cadastro: não tem senha. Para ver o pedido em
                    outro aparelho, usa "Receber link por e-mail" na página dele. */}
            <InfoRow
              label="Cadastro"
              value={(customer as { guest?: boolean }).guest ? 'Sem cadastro (link de acesso por e-mail)' : null}
            />
            <InfoRow
              label="CPF"
              value={customer.cpf ? customer.cpf : piiFailed ? 'Indisponível agora, tente mais tarde' : 'Não informado'}
            />
            <InfoRow label="Cliente desde" value={formatDateTime(customer.createdAt)} />
            {isPickupOrder && (
              <InfoRow
                label="Endereço cadastrado"
                value={`${order.address.street}, ${order.address.number}, ${order.address.city}/${order.address.state}`}
              />
            )}
          </>
        ) : (
          <InfoRow label="ID do cliente" value={order.userId} mono />
        )}
      </details>
    </Card>
  );
}
