/**
 * Links da loja editados nas Configurações (Instagram, WhatsApp, perfil do
 * Google). O painel grava direto no Firestore pelo navegador, então a mesma
 * conferência fica em firestore.rules (settings): só https e só o domínio
 * esperado. Antes só o React barrava "javascript:" no href; um link
 * qualquer (golpe, http, data:) ia para o rodapé, a página de manutenção,
 * os dados da loja para o Google e o e-mail.
 *
 * As expressões abaixo são as MESMAS de firestore.rules (função storeLinkOk):
 * mudou uma, muda a outra. Caminho só com caracteres de URL (sem espaço,
 * aspas, < > ou barra invertida).
 */
const PATH = "(/[A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?";

export const STORE_LINK_PATTERNS = {
  instagramUrl: `https://(www\\.)?instagram\\.com${PATH}`,
  whatsappUrl: `https://(wa\\.me|api\\.whatsapp\\.com|chat\\.whatsapp\\.com)${PATH}`,
  googleReviewUrl: `https://([a-z0-9-]+\\.)*(google\\.com(\\.[a-z]{2})?|google\\.[a-z]{2}|g\\.page|goo\\.gl)${PATH}`,
  googleBusinessUrl: `https://([a-z0-9-]+\\.)*(google\\.com(\\.[a-z]{2})?|google\\.[a-z]{2}|g\\.page|goo\\.gl)${PATH}`,
} as const;

export type StoreLinkField = keyof typeof STORE_LINK_PATTERNS;
export const STORE_LINK_FIELDS = Object.keys(STORE_LINK_PATTERNS) as StoreLinkField[];
export const STORE_LINK_MAX = 500;

const LABEL: Record<StoreLinkField, string> = {
  instagramUrl: 'O link do Instagram precisa começar com https://instagram.com/',
  whatsappUrl: 'O link do WhatsApp precisa começar com https://wa.me/ ou https://api.whatsapp.com/',
  googleReviewUrl: 'O link de avaliação precisa ser um link https do Google (g.page, google.com)',
  googleBusinessUrl: 'O link do Google Maps precisa ser um link https do Google (maps.app.goo.gl, google.com)',
};

const REGEX = Object.fromEntries(
  STORE_LINK_FIELDS.map(f => [f, new RegExp(`^(?:${STORE_LINK_PATTERNS[f]})$`)]),
) as Record<StoreLinkField, RegExp>;

/** Vazio vale (campo opcional). */
export function isValidStoreLink(field: StoreLinkField, value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  return typeof value === 'string' && value.length <= STORE_LINK_MAX && REGEX[field].test(value);
}

/**
 * Como a equipe cola: tira espaços e põe esquema e domínio em minúsculas
 * ("Https://Instagram.com/x" do teclado do celular). O resto fica igual.
 */
export function normalizeStoreLink(value: string): string {
  const v = value.trim();
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/i.exec(v);
  return m ? m[1].toLowerCase() + m[2].toLowerCase() + m[3] : v;
}

/** Mensagem do primeiro link inválido, ou null. */
export function storeLinksError(s: Partial<Record<StoreLinkField, unknown>>): string | null {
  for (const f of STORE_LINK_FIELDS) {
    if (!isValidStoreLink(f, s[f])) return `${LABEL[f]}. Confira antes de salvar.`;
  }
  return null;
}

/** O link para mostrar no site: o salvo, se passar na conferência; senão, vazio. */
export function storeLink(field: StoreLinkField, value: unknown): string {
  return typeof value === 'string' && value !== '' && isValidStoreLink(field, value) ? value : '';
}
