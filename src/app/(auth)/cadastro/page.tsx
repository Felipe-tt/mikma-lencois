import { FluxoConta } from '../_conta/FluxoConta';

/**
 * Criar conta: o mesmo fluxo de /entrar, aberto no passo do nome. A volta do
 * link de confirmação (?step=password&email&token, vindo de /confirmar-email)
 * abre direto na senha.
 */
export default function CadastroPage() {
  return <FluxoConta inicio="nome" />;
}
