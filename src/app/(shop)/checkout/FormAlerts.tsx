import Link from 'next/link';

import { SessionExpiredLogin } from '@/components/auth/SessionExpiredLogin';
import { IconAlertSolid } from '@/components/ui/Icon';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';

// Preço que mudou e erro do servidor, no topo do formulário.
export function FormAlerts({ f }: { f: CheckoutModel }) {
  const { priceChanges, apiError, apiErrorRef, setApiErr } = f;
  return (
    <>
      {priceChanges.length > 0 && (
        <p
          role="status"
          className="border rounded-2xl border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {priceChanges.length === 1 ? (
            <>
              O preço de <strong>{priceChanges[0].productName}</strong> mudou de {formatCurrency(priceChanges[0].from)}{' '}
              para {formatCurrency(priceChanges[0].to)}. O total abaixo já está atualizado.
            </>
          ) : (
            <>
              Alguns preços mudaram desde que você adicionou:{' '}
              {priceChanges.map(c => `${c.productName} (agora ${formatCurrency(c.to)})`).join(', ')}. O total abaixo já
              está atualizado.
            </>
          )}
        </p>
      )}

      {apiError && (
        <div
          ref={apiErrorRef}
          role="alert"
          className="border flex animate-fade-in scroll-mt-36 items-start gap-3 rounded-2xl border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-700"
        >
          <IconAlertSolid viewBox="0 0 24 24" className="mt-px shrink-0 text-red-500" />
          <span>
            {apiError}
            {/* "Remova do carrinho", "Atualize o carrinho": o caminho fica no
                próprio aviso, sem a pessoa procurar o ícone lá em cima. */}
            {/carrinho|estoque/i.test(apiError) && (
              <>
                {' '}
                <Link
                  href="/carrinho"
                  className="relative font-semibold whitespace-nowrap text-red-800 underline underline-offset-2 after:absolute after:-inset-x-1 after:-inset-y-3"
                >
                  Abrir o carrinho
                </Link>
              </>
            )}
            {/* Sessão expirada no meio da compra: entra por cima do checkout
                e os dados preenchidos continuam aqui. */}{' '}
            <SessionExpiredLogin message={apiError} onDone={() => setApiErr('')} className="text-red-800" />
          </span>
        </div>
      )}
    </>
  );
}
