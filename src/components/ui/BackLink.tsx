import Link from 'next/link';

/**
 * "← Voltar" pequeno do topo das páginas da conta. O ::before aumenta a
 * área de toque sem mudar o desenho.
 */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="group relative mb-5 inline-flex items-center gap-1.5 text-[12px] font-medium text-mid transition-colors duration-150 before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:text-ink"
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className="transition-transform duration-200 group-hover:-translate-x-0.5"
        aria-hidden="true"
      >
        <path d="M19 12H5M11 18l-6-6 6-6" />
      </svg>
      {children}
    </Link>
  );
}
