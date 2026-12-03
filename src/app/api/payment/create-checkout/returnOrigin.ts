const SITE = 'https://mikma.com.br';

// Origens aceitas para o link de volta do pagamento: o site, o www e o
// servidor local de testes. Qualquer outra (ou nenhuma) vira o site.
export function returnOrigin(origin: string | null): string {
  if (!origin) return SITE;
  if (origin === SITE || origin === 'https://www.mikma.com.br') return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin)) return origin;
  return SITE;
}
