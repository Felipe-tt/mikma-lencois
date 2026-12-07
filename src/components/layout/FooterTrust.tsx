import Link from 'next/link';

/**
 * Faixa de confiança do rodapé: as formas de pagamento aceitas e os selos.
 * Só selos verdadeiros: cada um diz o que é e leva para a prova (o
 * Google Safe Browsing abre a consulta do próprio Google para o domínio;
 * o canal LGPD abre a parte da política sobre os direitos do titular).
 * Nada de selo pago que a loja não tem (Norton, "site blindado" etc.):
 * selo falso é propaganda enganosa (CDC, art. 37).
 */

const SITE = 'mikma.com.br';
const SAFE_BROWSING = `https://transparencyreport.google.com/safe-browsing/search?url=${SITE}&hl=pt_BR`;

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <li title={label} className="bg-white flex h-8 w-12 items-center justify-center rounded-md shadow-[0_1px_2px_rgb(0_0_0/0.25)]">
      <span className="sr-only">{label}</span>
      {children}
    </li>
  );
}

function PaymentMarks() {
  return (
    <ul aria-label="Formas de pagamento" className="flex flex-wrap items-center justify-center gap-2">
      <Card label="Pix">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <g transform="translate(9 10) rotate(45)" fill="#32BCAD">
            <rect x="-6.5" y="-6.5" width="5.5" height="5.5" rx="1.2" />
            <rect x="1" y="-6.5" width="5.5" height="5.5" rx="1.2" />
            <rect x="-6.5" y="1" width="5.5" height="5.5" rx="1.2" />
            <rect x="1" y="1" width="5.5" height="5.5" rx="1.2" />
          </g>
          <text x="20" y="14.5" fontFamily="Arial, sans-serif" fontSize="12" fontWeight="700" fill="#5E6B6A">pix</text>
        </svg>
      </Card>
      <Card label="Visa">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <text x="24" y="15.5" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="15" fontStyle="italic" fontWeight="900" fill="#1A1F71">VISA</text>
        </svg>
      </Card>
      <Card label="Mastercard">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <circle cx="19" cy="10" r="8" fill="#EB001B" />
          <circle cx="29" cy="10" r="8" fill="#F79E1B" />
          <path d="M24 3.8a8 8 0 0 1 0 12.4 8 8 0 0 1 0-12.4z" fill="#FF5F00" />
        </svg>
      </Card>
      <Card label="Elo">
        <svg aria-hidden="true" viewBox="0 0 48 20" className="h-5 w-10">
          <text x="24" y="15.5" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="15" fontWeight="800" fill="#000">elo</text>
          <circle cx="12" cy="10" r="2" fill="#FFCB05" />
          <circle cx="36" cy="10" r="2" fill="#EF4123" />
        </svg>
      </Card>
    </ul>
  );
}

const SEAL = 'group flex items-center gap-2.5 rounded-xl border border-paper/[0.12] px-3 py-2 text-left transition-colors hover:border-paper/30 hover:bg-paper/[0.04]';

function Seal({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
  return (
    <>
      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper/[0.08] text-paper/85">{icon}</span>
      <span className="leading-tight">
        <span className="block text-[12px] font-semibold text-paper/90">{title}</span>
        <span className="block text-[10.5px] text-paper/55">{sub}</span>
      </span>
    </>
  );
}

const ICON = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function FooterTrust() {
  return (
    <div className="flex flex-col items-center gap-6 border-b border-paper/[0.07] py-8 lg:flex-row lg:justify-between">
      <PaymentMarks />
      <div className="grid w-full max-w-sm grid-cols-1 gap-2.5 sm:flex sm:w-auto sm:max-w-none sm:flex-wrap sm:items-center sm:justify-center sm:gap-3">
        <div className={SEAL}>
          <Seal title="Conexão segura" sub="Dados criptografados (HTTPS)"
            icon={<svg {...ICON}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>} />
        </div>
        <a href={SAFE_BROWSING} target="_blank" rel="noopener noreferrer" className={SEAL}>
          <Seal title="Site verificado" sub="Google Safe Browsing"
            icon={<svg {...ICON}><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></svg>} />
        </a>
        <Link href="/privacidade#seus-direitos" className={SEAL}>
          <Seal title="Canal LGPD" sub="Seus dados, seus direitos"
            icon={<svg {...ICON}><circle cx="12" cy="8" r="3.5" /><path d="M5 20c1.2-3.6 3.8-5.5 7-5.5s5.8 1.9 7 5.5" /></svg>} />
        </Link>
      </div>
    </div>
  );
}
