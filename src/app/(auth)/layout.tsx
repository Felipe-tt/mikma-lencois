import { SCRIPT_CEU } from '@/lib/auth/ceu';
import { SCRIPT_PERIODO } from '@/lib/auth/saudacao';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { getStoreSettings } from '@/lib/settings/settings';

import { AjudaProvider } from './_conta/Moldura';
import './auth.css';

// Antes da primeira pintura: a saudação pela hora ("Bom dia."), o céu de agora e, quando a
// página abre num passo vindo de um link de e-mail (?esqueci=1,
// ?step=password), o formulário fica escondido até o passo certo montar
// (sem mostrar o passo 1 por um instante). O CSS mostra de novo em 3 s se o
// JavaScript não chegar.
const SCRIPT = `${SCRIPT_PERIODO}${SCRIPT_CEU}(function(){try{if(/[?&](esqueci=1|step=password)/.test(location.search))document.documentElement.classList.add('aut-retoma')}catch(e){}})();`;

// Sem force-dynamic: manutenção é verificada no middleware (Edge). As
// configurações (WhatsApp da ajuda) vêm do cache, como na loja.
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const s = await getStoreSettings();
  return (
    <main>
      {/* Extensões que escurecem páginas: o login já escurece sozinho à noite. */}
      <meta name="darkreader-lock" />
      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
      <AjudaProvider whatsapp={storeWhatsapp(s)}>{children}</AjudaProvider>
    </main>
  );
}
