'use client';
import { ErrorScreen } from '@/components/ErrorScreen';

// Erro nas telas fora da loja e do painel (entrar, cadastro, montar junto):
// antes subia até o global-error, que troca o documento inteiro e perde o
// estado da página. Aqui fica dentro do layout raiz, com tema e fontes.
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} reset={reset} />;
}
