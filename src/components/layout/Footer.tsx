'use client';
import Image from 'next/image';
import Link from 'next/link';

import { NeveAcumulada, PontoCruz } from '@/components/christmas/NatalDecor';
import { CookiePreferencesButton } from '@/components/layout/CookiePreferencesButton';
import { FooterTrust } from '@/components/layout/FooterTrust';
import { WithPathname } from '@/components/ui/Pathname';
import { parseBusinessHours, getOpenStatus } from '@/lib/business-hours';
import type { GoogleRating } from '@/lib/googleRating';
import { useNow } from '@/lib/hooks/useClientOnly';
import { MARCA_AVISO } from '@/lib/legal';
import { displayPhone } from '@/lib/masks';
import { storeWhatsapp } from '@/lib/whatsapp';

const BUILD_YEAR = Number(process.env.NEXT_PUBLIC_BUILD_YEAR) || 2026;

interface Props {
  storeName?: string;
  storeCity?: string;
  storePhone?: string;
  storeEmail?: string;
  instagramUrl?: string;
  whatsappUrl?: string;
  reclameAquiUrl?: string;
  tagline?: string;
  /** Identificação do vendedor (Decreto 7.962/2013): razão social, CNPJ e endereço. */
  legalName?: string;
  cnpj?: string;
  address?: string;
  businessHours?: string;
  businessHoursTimezone?: string;
  holidayHours?: string;
  /** Vendas pausadas no painel: não promete "pedidos 24h". */
  salesPaused?: boolean;
  /** Modo natalino (settings.christmasMode). */
  christmas?: boolean;
  /** Nota da loja no Google Maps (settings/googleRating), se houver. */
  googleRating?: GoogleRating | null;
}

const FOOTER_LINK =
  'inline-block py-3 text-[13px] leading-5 text-paper/70 transition-colors duration-150 hover:text-paper';

function FooterColumn({
  title,
  links,
  children,
}: {
  title: string;
  links: Array<{ href: string; label: string }>;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <p className="mb-5 text-[10.5px] font-bold tracking-[0.18em] text-paper/55 uppercase">{title}</p>
      <ul className="-my-3 flex flex-col">
        {links.map(({ href, label }) => (
          <li key={href}>
            <Link href={href} className={FOOTER_LINK}>
              {label}
            </Link>
          </li>
        ))}
        {children}
      </ul>
    </div>
  );
}

export function Footer(props: Props) {
  return <WithPathname>{pathname => <FooterView {...props} pathname={pathname} />}</WithPathname>;
}

function FooterView({
  pathname,
  storeName: storeNameRaw,
  storeCity = 'Blumenau, SC',
  storePhone,
  storeEmail,
  instagramUrl,
  whatsappUrl,
  reclameAquiUrl,
  tagline = '',
  legalName,
  cnpj,
  address,
  businessHours,
  businessHoursTimezone,
  holidayHours,
  salesPaused = false,
  christmas = false,
  googleRating = null,
}: Props & { pathname: string }) {
  // Ano e "aberto agora" dependem da hora: calculados só no navegador.
  // Ler a hora durante o prerender abre um trecho dinâmico no HTML estático
  // e, dentro do fallback do WithPathname, quebrava a retomada da página
  // ("Couldn't find all resumable slots" no Sentry). Até montar, o ano é o
  // do build.
  const now = useNow();
  const year = now !== null ? new Date(now).getFullYear() : BUILD_YEAR;
  // Nome vazio nas configurações virava "© 2026 · Todos os direitos...".
  const storeName = storeNameRaw?.trim() || 'Mikma Lençóis';
  // Nome empresarial e CNPJ juntos, como pede o Decreto 7.962/2013.
  const legal = `${legalName ? ` · ${legalName}` : ''}${cnpj ? ` · CNPJ ${cnpj}` : ''}`;
  // Número sem o 55 virava outro país no WhatsApp (47... é a Noruega).
  const wa = storeWhatsapp({ whatsappUrl, storePhone });
  const status =
    businessHours && now !== null
      ? getOpenStatus(parseBusinessHours(businessHours, holidayHours), businessHoursTimezone)
      : null;

  // No checkout, só uma linha discreta: o rodapé completo (categorias,
  // links institucionais) tira a atenção de quem está pagando.
  if (pathname.startsWith('/checkout')) {
    return (
      <footer className="border-mist border-t">
        <div className="container-shop flex flex-col items-center justify-between gap-2 py-6 text-[12px] text-faint sm:flex-row">
          <p>
            © {year} {storeName}
            {legal}
          </p>
          <nav aria-label="Ajuda" className="flex gap-4">
            <Link
              href="/trocas-e-devolucoes"
              className="relative transition-colors before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:text-ink"
            >
              Trocas e devoluções
            </Link>
            <Link
              href="/privacidade"
              className="relative transition-colors before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:text-ink"
            >
              Privacidade
            </Link>
            <Link
              href="/termos"
              className="relative transition-colors before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:text-ink"
            >
              Termos
            </Link>
          </nav>
        </div>
      </footer>
    );
  }

  return (
    <footer className="theme-locked relative mt-auto overflow-hidden bg-ink text-paper">
      {christmas && <NeveAcumulada />}

      {/* ── Corpo ── */}
      <div className="container-shop py-14">
        <div className="grid grid-cols-2 gap-10 border-b border-paper/[0.07] pb-12 md:grid-cols-[1.6fr_1fr_1fr_1fr] md:gap-8 lg:gap-12">
          {/* Col 1, Marca */}
          <div className="col-span-2 flex flex-col gap-5 md:col-span-1">
            <Image
              src="/logo-white.png"
              alt={storeName}
              width={800}
              height={242}
              sizes="120px"
              className="h-7 w-auto self-start object-contain object-left opacity-80"
            />
            <p className="max-w-[28ch] text-[13px] leading-relaxed text-paper/60">
              {tagline ||
                (storeCity?.split(',')[0].trim()
                  ? `Lençóis direto da fábrica em ${storeCity.split(',')[0].trim()}.`
                  : 'Lençóis direto da fábrica.')}
            </p>

            {/* Contato: antes a coluna "Contato" só tinha status e links legais. */}
            <ul className="mt-1 flex flex-col gap-2.5">
              {salesPaused ? (
                <li>
                  <span className="inline-flex items-center gap-2 rounded-full bg-amber-400/10 px-3 py-1 text-[12px] text-amber-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
                    Compras pausadas no momento
                  </span>
                </li>
              ) : (
                businessHours && (
                  // O lugar do selo existe desde o HTML: a hora só é lida no
                  // navegador e, antes, o selo surgia depois e empurrava o
                  // WhatsApp e o e-mail 36 px para baixo. Agora ele só aparece
                  // no lugar dele, com um fade curto.
                  <li aria-hidden={status ? undefined : true}>
                    <span
                      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] transition-opacity duration-200 ease-out ${status?.isOpen ? 'bg-green-400/10 text-green-300' : 'bg-paper/[0.06] text-paper/60'} ${status ? '' : 'opacity-0'}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${status?.isOpen ? 'bg-green-400' : 'bg-paper/35'}`}
                        aria-hidden="true"
                      />
                      {/* Loja online não "fecha": o horário é do atendimento. */}
                      {status?.isOpen ? 'Atendimento aberto agora' : 'Atendimento fechado · pedidos 24h'}
                    </span>
                  </li>
                )
              )}
              {wa && (
                <li>
                  <a
                    href={wa}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[13px] text-paper/75 transition-colors duration-150 hover:text-paper"
                  >
                    WhatsApp{storePhone ? ` · ${displayPhone(storePhone)}` : ''}
                  </a>
                </li>
              )}
              {storeEmail && (
                <li>
                  <a
                    href={`mailto:${storeEmail}`}
                    className="text-[13px] break-all text-paper/75 transition-colors duration-150 hover:text-paper"
                  >
                    {storeEmail}
                  </a>
                </li>
              )}
            </ul>

            {(instagramUrl || wa) && (
              <div className="mt-1 flex items-center gap-2">
                {instagramUrl && (
                  <a
                    href={instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Instagram"
                    className="border flex h-11 w-11 items-center justify-center rounded-full border-paper/15 text-paper/70 transition-colors duration-150 hover:border-paper/40 hover:bg-paper/[0.06] hover:text-paper"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="3" y="3" width="18" height="18" rx="5" />
                      <circle cx="12" cy="12" r="4" />
                      <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
                    </svg>
                  </a>
                )}
                {wa && (
                  <a
                    href={wa}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="WhatsApp"
                    className="border flex h-11 w-11 items-center justify-center rounded-full border-paper/15 text-paper/70 transition-colors duration-150 hover:border-paper/40 hover:bg-paper/[0.06] hover:text-paper"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3.5 20.5l1.3-4A8.5 8.5 0 1 1 8 19.6z" />
                      <path d="M9 9.5c.3 1.7 1.8 3.8 4 4.8l1.2-1.1 1.8.8-.4 1.7c-3.6.2-7.3-3.4-7.3-7.1l1.7-.4.8 1.8z" />
                    </svg>
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Col 2, Loja */}
          <FooterColumn
            title="Loja"
            links={[
              { href: '/produtos', label: 'Produtos' },
              { href: '/guia-de-tamanhos', label: 'Guia de tamanhos' },
              { href: '/sobre', label: 'Sobre nós' },
            ]}
          />

          {/* Col 3, Conta */}
          <FooterColumn
            title="Conta"
            links={[
              { href: '/conta/pedidos', label: 'Meus pedidos' },
              { href: '/conta', label: 'Minha conta' },
            ]}
          />

          {/* Col 4, Ajuda (legal) */}
          <FooterColumn
            title="Ajuda"
            links={[
              { href: '/trocas-e-devolucoes', label: 'Trocas e devoluções' },
              { href: '/privacidade', label: 'Privacidade' },
              { href: '/termos', label: 'Termos de uso' },
              { href: '/politica-de-cookies', label: 'Política de cookies' },
            ]}
          >
            <li>
              <CookiePreferencesButton className={FOOTER_LINK} />
            </li>
            {reclameAquiUrl && (
              <li>
                <a href={reclameAquiUrl} target="_blank" rel="noopener noreferrer" className={FOOTER_LINK}>
                  ReclameAqui
                </a>
              </li>
            )}
          </FooterColumn>
        </div>

        {/* ── Pagamento e selos ── */}
        <FooterTrust googleRating={googleRating} />

        {/* ── Rodapé legal ── */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-7">
          <div className="text-[11px] leading-relaxed text-paper/55">
            {christmas && (
              <p className="mb-2 flex items-center gap-2 text-[12.5px] text-paper/80">
                <PontoCruz desenho="floco" className="h-3 w-3 shrink-0 text-paper/55" />
                Boas festas da família Mikma
              </p>
            )}
            <p>
              © {year} {storeName}
              {legal} · Todos os direitos reservados
            </p>
            <p>{MARCA_AVISO}</p>
            {address && <p>{address}</p>}
          </div>
          <div className="flex items-center gap-4">
            {storeCity && (
              <span className="text-[10px] tracking-[0.16em] text-paper/55 uppercase">
                {storeCity.toUpperCase().replace(', ', '\u00a0·\u00a0')}
              </span>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
