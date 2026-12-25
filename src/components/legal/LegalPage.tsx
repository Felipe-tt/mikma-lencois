import Link from 'next/link';
import type { ReactNode } from 'react';

import { LEGAL_PAGES, LEGAL_UPDATED_LABEL, type StoreIdentity } from '@/lib/content/legal';

import { LegalToc } from './LegalToc';

/** Um parágrafo da seção, com uma lista opcional de tópicos logo abaixo. */
export interface Clause {
  text: ReactNode;
  items?: ReactNode[];
}

export interface LegalSection {
  id: string;
  title: string;
  clauses: Clause[];
  /** Conteúdo extra depois das cláusulas (ex.: tabela). */
  after?: ReactNode;
}

export const clause = (text: ReactNode, items?: ReactNode[]): Clause => ({ text, items });

const linkCls = 'text-clay underline underline-offset-2 hover:text-clay-d transition-colors';

export function LegalPage({
  title,
  current,
  intro,
  summary,
  sections,
}: {
  title: string;
  /** Rota desta página, para destacar no menu lateral. */
  current: string;
  intro: ReactNode;
  /** "Em poucas palavras": o essencial, antes do texto completo. */
  summary?: ReactNode[];
  sections: LegalSection[];
}) {
  return (
    <div>
      <div className="container-shop pt-8 pb-8 sm:pt-12 sm:pb-10">
        <nav aria-label="Você está em" className="mb-6">
          <ol className="flex items-center gap-2 text-[12px] text-faint">
            <li>
              <Link href="/" className="transition-colors hover:text-ink">
                Início
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li aria-current="page" className="text-mid">
              {title}
            </li>
          </ol>
        </nav>
        <h1 className="font-display text-4xl leading-tight font-normal text-ink sm:text-5xl">{title}</h1>
        <p className="mt-3 text-[13px] text-faint">Última atualização: {LEGAL_UPDATED_LABEL}</p>
      </div>

      <div className="border-mist border-t">
        <div className="container-shop grid gap-8 py-10 pb-20 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          {/* Mobile: atalhos para as outras políticas */}
          <nav aria-label="Políticas e termos" className="flex flex-wrap gap-2 lg:hidden">
            {LEGAL_PAGES.map(p => {
              const active = p.href === current;
              return (
                <Link
                  key={p.href}
                  href={p.href}
                  aria-current={active ? 'page' : undefined}
                  className={`border inline-flex min-h-11 items-center rounded-full px-4 py-2 text-[13px] transition-colors ${
                    active ? 'border-ink bg-ink text-paper' : 'border-mist text-mid hover:border-ink hover:text-ink'
                  }`}
                >
                  {p.label}
                </Link>
              );
            })}
          </nav>

          {/* Desktop: menu lateral fixo */}
          <aside className="hidden lg:block">
            <div className="sticky top-24 flex flex-col gap-8">
              <nav aria-label="Políticas e termos">
                <p className="eyebrow mb-3">Políticas</p>
                <ul className="flex flex-col">
                  {LEGAL_PAGES.map(p => {
                    const active = p.href === current;
                    return (
                      <li key={p.href}>
                        <Link
                          href={p.href}
                          aria-current={active ? 'page' : undefined}
                          className={`block border-l-2 py-1.5 pl-3 text-[14px] transition-colors ${
                            active ? 'border-clay font-medium text-ink' : 'border-transparent text-mid hover:text-ink'
                          }`}
                        >
                          {p.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>

              <nav aria-label="Nesta página">
                <p className="eyebrow mb-3">Nesta página</p>
                <LegalToc sections={sections.map(({ id, title }) => ({ id, title }))} />
              </nav>
            </div>
          </aside>

          <article className="flex max-w-3xl min-w-0 flex-col gap-10">
            <p className="text-[16px] leading-[1.75] text-mid">{intro}</p>

            {summary && summary.length > 0 && (
              <aside aria-label="Em poucas palavras" className="border border-mist rounded-3xl bg-warm/50 p-5 sm:p-7">
                <p className="eyebrow mb-4">Em poucas palavras</p>
                <ul className="flex flex-col gap-3">
                  {summary.map((it, k) => (
                    <li key={k} className="flex gap-3 text-[15px] leading-relaxed text-ink/85">
                      <svg
                        aria-hidden="true"
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="mt-[3px] shrink-0 text-clay"
                      >
                        <path d="M5 12l5 5 9-10" />
                      </svg>
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </aside>
            )}

            {sections.map(s => (
              <section key={s.id} id={s.id} tabIndex={-1} className="scroll-mt-24 focus:outline-none">
                <h2 className="font-display mb-4 text-[24px] leading-snug font-normal text-ink">{s.title}</h2>
                <div className="flex flex-col gap-4">
                  {s.clauses.map((c, j) => (
                    <div key={j} className="flex flex-col gap-2.5 text-[15.5px] leading-[1.75] text-mid">
                      <p>{c.text}</p>
                      {c.items && c.items.length > 0 && (
                        <ul className="flex flex-col gap-2">
                          {c.items.map((it, k) => (
                            <li key={k} className="flex gap-3">
                              <span
                                aria-hidden="true"
                                className="mt-[0.7em] h-1.5 w-1.5 shrink-0 rounded-full bg-clay/70"
                              />
                              <span>{it}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
                {s.after && <div className="mt-5">{s.after}</div>}
              </section>
            ))}
          </article>
        </div>
      </div>
    </div>
  );
}

export function B({ children }: { children: ReactNode }) {
  return <strong className="font-medium text-ink">{children}</strong>;
}

/** Link no estilo do site, para uso dentro das cláusulas. */
export function A({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:\/\//.test(href);
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={linkCls}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={linkCls}>
      {children}
    </Link>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    // Rola para o lado no celular: com foco, dá para rolar pelo teclado.
    <div
      role="region"
      aria-label={`Tabela: ${head.join(', ')}`}
      tabIndex={0}
      className="border border-mist overflow-x-auto rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay"
    >
      <table className="w-full min-w-[34rem] text-left text-[13.5px] leading-snug">
        <thead className="bg-warm/60 text-ink">
          <tr>
            {head.map(h => (
              <th key={h} className="px-4 py-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-mist border-t align-top">
              {r.map((cell, j) => (
                <td key={j} className="px-4 py-3 text-mid">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Itens de contato preenchidos no painel (e-mail, telefone, WhatsApp). */
function contactItems(id: StoreIdentity): ReactNode[] {
  const items: ReactNode[] = [];
  if (id.email) {
    items.push(
      <>
        E-mail: <A href={`mailto:${id.email}`}>{id.email}</A>
      </>,
    );
  }
  if (id.phone) items.push(<>Telefone: {id.phone}</>);
  if (id.whatsappUrl) {
    items.push(
      <>
        WhatsApp: <A href={id.whatsappUrl}>falar com a gente</A>
      </>,
    );
  }
  return items;
}

/** Cláusula padrão de contato; cai num texto neutro se nada foi preenchido. */
export function contactClause(id: StoreIdentity, lead: string): Clause {
  const items = contactItems(id);
  return items.length ? clause(lead, items) : clause('Os nossos contatos estão no rodapé do site.');
}
