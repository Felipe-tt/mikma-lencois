// Abas da tela de configurações: as quatro de todo mundo e as duas do admin.
export type Tab = 'loja' | 'vitrine' | 'produto' | 'entrega' | 'fiscal' | 'equipe';

export const TABS: Array<{ id: Tab; icon: string; label: string; sub: string }> = [
  { id: 'loja', icon: 'loja', label: 'Minha loja', sub: 'Horário, férias, contato' },
  { id: 'vitrine', icon: 'vitrine', label: 'Vitrine', sub: 'Textos do site' },
  { id: 'produto', icon: 'produto', label: 'Produtos', sub: 'Preço e medidas' },
  { id: 'entrega', icon: 'entrega', label: 'Entrega', sub: 'Frete e pagamento' },
];

// Só admin vê essa aba, sellers não gerenciam quem tem acesso ao painel.
export const EQUIPE_TAB: { id: Tab; icon: string; label: string; sub: string } = {
  id: 'equipe',
  icon: 'shield',
  label: 'Equipe',
  sub: 'Quem acessa o painel',
};
// Nota fiscal: certificado A1 e dados fiscais, só admin (antes ficava no
// fim da aba Entrega, onde ninguém achava).
export const FISCAL_TAB: { id: Tab; icon: string; label: string; sub: string } = {
  id: 'fiscal',
  icon: 'receipt',
  label: 'Nota fiscal',
  sub: 'Certificado e NF-e',
};
