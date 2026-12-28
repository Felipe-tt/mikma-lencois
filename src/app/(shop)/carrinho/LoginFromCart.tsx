import { startNavigation } from '@/components/ui/NavigationProgress';
import { setReturnTo } from '@/lib/auth/returnTo';

import type { CartModel } from './cartModel';

/**
 * "Já tem conta? Entre": visitante e convidado (quem pôs no carrinho sem
 * login). Depois de entrar volta para o carrinho, não para a página
 * inicial, e os itens do convidado passam para a conta.
 */
export function LoginFromCart({
  f,
  className = '',
  children,
}: {
  f: CartModel;
  className?: string;
  children: React.ReactNode;
}) {
  const { user, router } = f;
  if (user && !user.isAnonymous) return null;
  return (
    <p className={`text-[13px] leading-relaxed text-mid ${className}`}>
      Já tem conta?{' '}
      <button
        type="button"
        onClick={() => {
          setReturnTo('/carrinho');
          startNavigation('/entrar');
          router.push('/entrar');
        }}
        className="relative font-semibold text-clay underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3 hover:text-clay-d hover:underline"
      >
        {children}
      </button>
    </p>
  );
}
