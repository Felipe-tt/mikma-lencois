// Sentry no navegador, só pra erros. Usa NEXT_PUBLIC_SENTRY_DSN (precisa
// do prefixo NEXT_PUBLIC_ pra ficar disponível no bundle do client).
// No-op sem a env var configurada.
//
// O SDK (~100 KB) não entra mais no carregamento da página: baixa quando o
// navegador fica ocioso. Erros que acontecerem antes disso ficam numa fila
// e são enviados assim que ele inicia.
import { flushErrors, reportError } from '@/lib/platform/errorQueue';
import { SENTRY_DATA_COLLECTION } from '@/lib/platform/sentryPrivacy';

// O zod testa uma vez se pode usar eval (Function("")) para validar mais
// rápido. A CSP do site proíbe eval: o teste falhava em silêncio, mas cada
// tentativa virava um alerta "Blocked unsafe eval()" no Sentry. Sem JIT o
// zod nem tenta (validação igual, só sem o atalho). Pelo objeto global que
// o zod lê ao carregar (globalThis.__zod_globalConfig): importar o config
// dele punha parte do zod em toda página.
const zodGlobal = globalThis as { __zod_globalConfig?: { jitless?: boolean } };
(zodGlobal.__zod_globalConfig ??= {}).jitless = true;

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn && typeof window !== 'undefined') {
  const onError = (e: ErrorEvent) => reportError(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => reportError(e.reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  const start = () =>
    import('@/lib/platform/sentry.client')
      .then(Sentry => {
        Sentry.init({
          dsn,
          environment: process.env.NODE_ENV,
          // Nada de dados pessoais nem conteúdo de request/response (ver sentryPrivacy.ts).
          dataCollection: SENTRY_DATA_COLLECTION,
          // Sem "sessões" (saúde de release): mandavam um aviso ao Sentry a cada
          // página vista, cada um passando pelo servidor no túnel /monitoring.
          integrations: defaults => defaults.filter(i => i.name !== 'BrowserSession'),
          // Sem session replay, não faz sentido pra esse porte de loja e evita
          // capturar sem querer algo sensível digitado em algum formulário.

          // "Database is closing/hidden" (@firebase/auth/.../indexed_db.ts): erro
          // conhecido e benigno do próprio SDK do Firebase Auth — a conexão
          // IndexedDB fecha no meio de uma escrita de persistência quando a aba
          // troca de visibilidade/navega rápido, o SDK trata isso internamente e
          // tenta de novo, mas a promise rejeitada ainda escapa como
          // unhandledrejection. Não é um bug do nosso código, não afeta o login
          // (initializeAuth já tem fallback pra browserLocalPersistence/
          // inMemoryPersistence em client.ts) — só ruído não-acionável no Sentry.
          // "Transition was aborted ... Viewport size changed": o navegador cancela
          // a transição de tela quando a barra do celular some/aparece no meio
          // dela; a navegação acontece normalmente, sem a animação.
          // "auth/network-request-failed": o aparelho do visitante ficou sem
          // internet no meio de uma chamada do Firebase Auth. Não é falha do site.
          ignoreErrors: [
            /Database is closing\/hidden/,
            /Transition was aborted because of invalid state/,
            /auth\/network-request-failed/,
          ],
        });
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
        flushErrors(err => {
          Sentry.captureException(err);
        });
      })
      .catch(() => {
        /* sem Sentry nessa visita */
      });

  if ('requestIdleCallback' in window) requestIdleCallback(() => void start(), { timeout: 4000 });
  else setTimeout(() => void start(), 2000);
}
