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

/** Selo branco, sem caixa, como os selos de loja: ícone grande e nome ao lado. */
const SEAL = 'flex items-center gap-2.5 text-white opacity-90 transition-opacity hover:opacity-100';

/** "Google Site Seguro": a prova é a consulta do Google Safe Browsing para o domínio. */
function GoogleSafeSeal() {
  return (
    <a href={SAFE_BROWSING} target="_blank" rel="noopener noreferrer" className={SEAL}
      aria-label="Google Site Seguro: ver a verificação do Google Safe Browsing para mikma.com.br">
      <svg aria-hidden="true" viewBox="0 0 40 46" className="h-11 w-auto">
        <path d="M20 1 38 7.5v14C38 33 30.5 41.5 20 45 9.5 41.5 2 33 2 21.5v-14z" fill="#fff" />
        <path d="M11.5 23.5l6 6 11.5-12.5" fill="none" stroke="#1C120D" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span aria-hidden="true" className="leading-none">
        <span className="block font-sans text-[25px] font-medium tracking-[-0.02em]">Google</span>
        <span className="mt-0.5 block text-[14px] font-medium">Site Seguro</span>
      </span>
    </a>
  );
}

/** Compra segura: o site só abre com conexão criptografada (HTTPS/SSL). */
function SecureSeal() {
  return (
    <div className={SEAL} role="img" aria-label="Compra segura: conexão criptografada com SSL">
      <svg aria-hidden="true" viewBox="0 0 44 44" className="h-11 w-11">
        <circle cx="22" cy="22" r="19.5" fill="none" stroke="#fff" strokeWidth="4" />
        <rect x="13.5" y="20" width="17" height="12.5" rx="2.5" fill="#fff" />
        <path d="M16.5 20v-3.5a5.5 5.5 0 0 1 11 0V20" fill="none" stroke="#fff" strokeWidth="3.2" />
      </svg>
      <span aria-hidden="true" className="flex flex-col items-start leading-none">
        <span className="text-[19px] font-bold tracking-[-0.01em]">Compra</span>
        <span className="mt-1 rounded-full border-2 border-white px-2 py-[2px] text-[10.5px] font-bold tracking-[0.14em]">SEGURA SSL</span>
      </span>
    </div>
  );
}

/** Canal de comunicação LGPD: abre os direitos do titular na política de privacidade. */
function LgpdSeal() {
  return (
    <Link href="/privacidade#seus-direitos" className={SEAL} aria-label="Canal de comunicação LGPD: seus direitos sobre os seus dados">
      <svg aria-hidden="true" viewBox="0 0 44 48" className="h-11 w-auto">
        <path d="M22 1.5 41 12.5v23L22 46.5 3 35.5v-23z" fill="#fff" />
        <circle cx="22" cy="19" r="5.2" fill="#1C120D" />
        <path d="M12.5 35c1.6-5.4 5-8.2 9.5-8.2s7.9 2.8 9.5 8.2z" fill="#1C120D" />
      </svg>
      <span aria-hidden="true" className="text-[12.5px] leading-[1.05] font-extrabold tracking-[0.01em] uppercase">
        Canal de<br />comunicação<br />LGPD
      </span>
    </Link>
  );
}

export function FooterTrust() {
  return (
    <div className="flex flex-col items-center gap-7 border-b border-paper/[0.07] py-8 lg:flex-row lg:justify-between">
      <PaymentMarks />
      <div className="flex flex-wrap items-center justify-center gap-x-9 gap-y-6">
        <GoogleSafeSeal />
        <SecureSeal />
        <LgpdSeal />
      </div>
    </div>
  );
}
