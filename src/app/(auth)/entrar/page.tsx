import { FluxoConta } from '../_conta/FluxoConta';

/** Entrar ou criar conta: começa pelo e-mail (ver _conta/FluxoConta). */
export default function EntrarPage() {
  return <FluxoConta inicio="email" />;
}
