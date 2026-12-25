import type { Metadata } from 'next';

// Tela da contabilidade (link do e-mail): sem cabeçalho nem rodapé da loja,
// fora do Google.
export const metadata: Metadata = {
  title: 'Alíquotas da nota fiscal',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function ContabilidadeLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="conteudo" className="bg-paper min-h-screen">
      {children}
    </main>
  );
}
