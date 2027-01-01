import { EmptyState } from '@/components/ui/EmptyState';
import { IconCard } from '@/components/ui/Icon';

/** O banco recusou enquanto a pessoa esperava na página do pedido. */
export function CardRefused() {
  return (
    <div role="status" className="container-shop py-10 sm:py-16">
      <EmptyState
        icon={<IconCard />}
        title="O cartão não foi aprovado"
        description="Nada foi cobrado, e o seu carrinho continua como estava. Tente outro cartão ou pague com PIX."
        actions={[
          { label: 'Voltar ao pagamento', href: '/checkout' },
          { label: 'Ver carrinho', href: '/carrinho' },
        ]}
      />
    </div>
  );
}
