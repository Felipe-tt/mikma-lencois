import { BackLink } from '@/components/ui/BackLink';

import { CardsPanel } from './CardsPanel';

/**
 * Cartões salvos da conta: apelido, cartão padrão e remover. O número do
 * cartão nunca passa pela loja (fica com a AbacatePay); por isso não dá
 * para "editar" o cartão em si: para trocar, salva-se outro no checkout.
 */
export default function CardsPage() {
  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <BackLink href="/conta">Área do cliente</BackLink>
          <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
            Cartões salvos
          </h1>
          <p className="mt-2 max-w-[56ch] text-[13px] leading-relaxed text-mid">
            Para pagar com um toque nas próximas compras. O número do cartão não fica com a Mikma: guardamos só a
            bandeira e o final.
          </p>
        </div>
      </div>

      <CardsPanel />
    </div>
  );
}
