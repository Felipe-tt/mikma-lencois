'use client';

import Link from 'next/link';

import { IconArrowRight, IconCalendar, IconCard, IconProducts, IconReceipt } from '@/components/ui/Icon';
import { Thumb } from '@/components/ui/Thumb';
import {
  shiftPeriod,
  daysBetween,
  isYearPeriod,
  paymentMethods,
  bestSlice,
  findTopPiece,
  type Period,
  type salesBySlice,
} from '@/lib/orders/periodSales';
import { saleMs, type SalesSummary } from '@/lib/orders/report';
import { plural } from '@/lib/shared/plural';
import { dayBr, formatCurrency } from '@/lib/utils/format';
import type { Order } from '@/types';

import { dayInWords, howLongAgo, capitalize, monthName, periodName, ordersAndValue } from './texts';

const STORE_LINK = process.env.NEXT_PUBLIC_APP_URL || 'https://mikma.com.br';
const WHATSAPP = `https://wa.me/?text=${encodeURIComponent(`Oi! Os lençóis da Mikma estão aqui, se quiser dar uma olhada: ${STORE_LINK}`)}`;

interface HighlightsProps {
  pedidos: Order[];
  fatias: ReturnType<typeof salesBySlice>;
  resumo: SalesSummary;
  periodo: Period;
  ehAtual: boolean;
  ultima: Order | null;
  dia: string;
  anoPassado: SalesSummary | null;
}

/**
 * Coluna dos destaques, cada um com uma frase: a peça que mais saiu, o
 * melhor dia, a média e como pagaram. Com pouca venda, entram os dados que
 * ainda ajudam: a última venda, o mesmo mês do ano passado e uma dica.
 */
export function Highlights({ pedidos, fatias, resumo, periodo, ehAtual, ultima, dia, anoPassado }: HighlightsProps) {
  const isYear = isYearPeriod(periodo);
  const topPiece = findTopPiece(pedidos);
  const daysWithSales = fatias.filter(f => f.orders > 0).length;
  const best = daysWithSales >= 2 ? bestSlice(fatias) : null;
  const payment = resumo.orders >= 2 ? paymentMethods(pedidos) : null;
  const few = resumo.orders < 3;
  const daysSinceLast = ultima ? daysBetween(new Date(saleMs(ultima)), new Date(`${dia}T12:00:00-03:00`)) : null;
  const periodLabel = periodName(periodo, !ehAtual);

  return (
    <>
      <h3 className="font-display px-5 pt-5 pb-1 text-[17px] text-ink">
        {resumo.orders > 0 ? `Destaques de ${periodLabel}` : 'Para você saber'}
      </h3>
      <ul className="divide-y divide-mist/70">
        {topPiece && (
          <Item
            icone={
              topPiece.image ? (
                <span className="relative block size-12 overflow-hidden rounded-xl bg-warm">
                  <Thumb src={topPiece.image} alt="" sizes="48px" />
                </span>
              ) : (
                <RoundIcon>
                  <IconProducts size={18} />
                </RoundIcon>
              )
            }
            rotulo="A peça que mais saiu"
            titulo={topPiece.name}
            frase={`${plural(topPiece.qty, 'unidade vendida', 'unidades vendidas')}, ${formatCurrency(topPiece.revenue)}.`}
          />
        )}
        {best && (
          <Item
            icone={
              <RoundIcon>
                <IconCalendar size={18} />
              </RoundIcon>
            }
            rotulo={isYear ? 'O melhor mês' : 'O melhor dia'}
            titulo={isYear ? capitalize(monthName(best.chave)) : capitalize(dayInWords(best.chave))}
            frase={`${capitalize(ordersAndValue(best.orders, best.revenue))}.`}
          />
        )}
        {resumo.orders >= 2 && (
          <Item
            icone={
              <RoundIcon>
                <IconReceipt size={18} />
              </RoundIcon>
            }
            rotulo="Média por pedido"
            titulo={formatCurrency(resumo.avgTicket)}
            frase="É quanto cada cliente gastou, em média."
          />
        )}
        {payment && (
          <Item
            icone={
              <RoundIcon>
                <IconCard size={18} />
              </RoundIcon>
            }
            rotulo="Como pagaram"
            titulo={[payment.pix && `${payment.pix} no PIX`, payment.cartao && `${payment.cartao} no cartão`]
              .filter(Boolean)
              .join(', ')}
            frase={
              payment.cartao === 0
                ? 'Todos pagaram no PIX.'
                : payment.pix === 0
                  ? 'Todos pagaram no cartão.'
                  : payment.pix >= payment.cartao
                    ? 'A maioria preferiu o PIX.'
                    : 'A maioria preferiu o cartão.'
            }
            extra={
              payment.pix > 0 &&
              payment.cartao > 0 && (
                <span aria-hidden="true" className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full">
                  <span className="rounded-full bg-clay" style={{ flex: payment.pix }} />
                  <span className="rounded-full bg-faint/40" style={{ flex: payment.cartao }} />
                </span>
              )
            }
          />
        )}

        {few && ultima && daysSinceLast !== null && (ehAtual || resumo.orders === 0) && (
          <li>
            <Link href={`/painel/pedidos/${ultima.id}`} className="panel-row group flex items-center gap-3.5 !py-4">
              <RoundIcon>
                <IconProducts size={18} />
              </RoundIcon>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] text-mid">A última venda</span>
                <span className="block text-[16px] font-semibold text-ink">
                  {capitalize(howLongAgo(daysSinceLast))}
                  {daysSinceLast > 1 ? `, em ${dayInWords(dayBr(new Date(saleMs(ultima))), false)}` : ''}
                </span>
                <span className="block truncate text-[15px] text-mid">
                  {ultima.items[0]?.productName}
                  {ultima.items.length > 1 ? ` e mais ${plural(ultima.items.length - 1, 'peça', 'peças')}` : ''},{' '}
                  {formatCurrency(ultima.totalCents)}
                </span>
              </span>
              <IconArrowRight
                size={16}
                className="shrink-0 text-faint transition-transform duration-150 group-hover:translate-x-0.5"
              />
            </Link>
          </li>
        )}
        {few && anoPassado && anoPassado.orders > 0 && !isYear && (
          <Item
            icone={
              <RoundIcon>
                <IconCalendar size={18} />
              </RoundIcon>
            }
            rotulo="Um ano atrás"
            titulo={`${capitalize(periodName(shiftPeriod(periodo, -12)))}: ${formatCurrency(anoPassado.revenue)}`}
            frase={`${anoPassado.orders === 1 ? 'Foi 1 pedido' : `Foram ${anoPassado.orders} pedidos`} nesse mês.`}
          />
        )}
        {few && ehAtual && (
          <li className="px-5 py-4">
            <p className="text-[14px] text-mid">Uma ideia</p>
            <p className="mt-0.5 text-[16px] leading-snug text-ink">
              Mande o link da loja para quem já comprou. Cliente antiga costuma voltar.
            </p>
            <a
              href={WHATSAPP}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline mt-3 inline-flex min-h-12 items-center gap-2 !rounded-full px-4 text-[15px]"
            >
              Mandar no WhatsApp
              <IconArrowRight size={15} />
            </a>
          </li>
        )}
        {!topPiece && !(few && ehAtual) && !(few && ultima) && (
          <li className="px-5 py-4 text-[15px] text-mid">Nenhuma venda em {periodName(periodo)}.</li>
        )}
      </ul>
    </>
  );
}

function RoundIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-warm text-mid">
      {children}
    </span>
  );
}

function Item({
  icone,
  rotulo,
  titulo,
  frase,
  extra,
}: {
  icone: React.ReactNode;
  rotulo: string;
  titulo: string;
  frase: string;
  extra?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3.5 px-5 py-4">
      <span className="shrink-0">{icone}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] text-mid">{rotulo}</span>
        <span className="block text-[16px] leading-snug font-semibold text-ink">{titulo}</span>
        <span className="block text-[15px] leading-snug text-mid">{frase}</span>
        {extra}
      </span>
    </li>
  );
}
