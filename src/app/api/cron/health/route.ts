import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { checkPasswordServerSide } from '@/lib/auth/passwordCheck';
import { getAdminAppCheck } from '@/lib/firebase/admin';
import { envPrivateKey, signRsaSha256Hex } from '@/lib/firebase/signer';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { getOpsSnap } from '@/lib/platform/repository.server';
import { getStoreSettingsSnap } from '@/lib/settings/repository.server';
import { withStoreDefaults } from '@/lib/settings/storeSettings';
import { checkCorreiosContract } from '@/lib/shipping/correiosContract';
import { senderFrom, senderProblems } from '@/lib/shipping/correiosPrePosting';
import { packageFor } from '@/lib/shipping/shippingPricing';
import { shippingQuoteCacheStats } from '@/lib/shipping/shippingQuoteCache';

/**
 * GET /api/cron/health (com x-cron-secret): saúde do servidor para o
 * monitor pós-deploy (.github/workflows/saude-site.yml). Lê do banco e
 * confere se as configurações essenciais existem. Só devolve sim/não,
 * nunca valores.
 *
 * `signing`: a conta do servidor consegue assinar pela API IAM (passkey e
 * envio de foto dependem disso). Só no Cloud Run (K_SERVICE), e só conta
 * para o `ok` quando não há chave fixa no ambiente.
 *
 * `appCheck`: o servidor consegue emitir token do App Check (provedor
 * próprio, src/app/api/app-check). Só informa, não conta para o `ok`.
 *
 * `login`: só com ?login=1 (monitor pós-deploy, scripts/site-health.mjs). O
 * servidor confere no Firebase Auth a senha de um e-mail que não existe:
 * "senha errada" é a resposta certa. Sem isso, nenhum login com senha
 * ganha o ticket (lib/auth/loginTicket.ts) e CPF e conta pedem para entrar
 * de novo. Só informa, não conta para o `ok`. Fora do cron de minutos:
 * tantas tentativas do mesmo servidor fariam o Firebase limitá-lo.
 *
 * `cookie`: só com ?cookie=1 (monitor pós-deploy). O monitor manda o cookie
 * mikma_probe=1 e o servidor diz se ele chegou. A hospedagem clássica do
 * Firebase cortava todo cookie que não fosse __session; se o App Hosting (ou
 * a Cloudflare) passar a fazer isso, o cookie do aparelho (lib/auth/userDevices.ts)
 * some e o aviso de acesso novo dispara em todo login. Só informa, não conta
 * para o `ok`.
 *
 * `correios`: só com ?correios=1 (monitor correios-cws.yml). O servidor gera
 * um token e cota PAC e SEDEX pelo contrato, da loja até São Paulo, com um
 * pacote de 1,5 kg. Só informa, não conta para o `ok`: Correios fora do ar
 * não é motivo para voltar o deploy (o Melhor Envio cobre o frete).
 *
 * `freteCache`: contadores do cache das cotações das transportadoras nesta
 * instância (lib/shipping/shippingQuoteCache.ts): acertos na memória e no Redis,
 * cotações feitas na transportadora e falhas do Redis. Só números.
 */
const REQUIRED_ENV = ['ABACATEPAY_API_KEY', 'ABACATEPAY_WEBHOOK_SECRET', 'CRON_SECRET', 'STAFF_SESSION_SECRET'];

export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;
  const started = Date.now();
  let firestore = false;
  let originCep = '';
  let storeData: Record<string, unknown> | undefined;
  try {
    const store = await Promise.race([
      getStoreSettingsSnap(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8_000)),
    ]);
    firestore = true;
    storeData = store.data();
    originCep = String(storeData?.originCep ?? '');
  } catch {
    /* firestore = false */
  }
  let signing: boolean | null = null;
  if (process.env.K_SERVICE) {
    try {
      signing = (await signRsaSha256Hex('health', { forceIam: true })).length > 0;
    } catch (err) {
      console.error('[health] assinatura pela API IAM falhou', err);
      signing = false;
    }
  }
  let appCheck: boolean | null = null;
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
  if (process.env.K_SERVICE && appId) {
    try {
      appCheck = !!(await getAdminAppCheck().createToken(appId, { ttlMillis: 30 * 60 * 1000 })).token;
    } catch (err) {
      console.error('[health] App Check não emitiu token', err);
      appCheck = false;
    }
  }
  let correios:
    | (Awaited<ReturnType<typeof checkCorreiosContract>> & {
        etiqueta?: string[];
        rastreioAt?: string | null;
        retencaoAt?: string | null;
      })
    | null = null;
  if (req.nextUrl.searchParams.get('correios') === '1') {
    try {
      correios = await checkCorreiosContract(originCep, '01310100', packageFor(1.5));
      // Dados da loja que a etiqueta precisa (só o que falta, sem valores).
      if (storeData) correios.etiqueta = senderProblems(senderFrom(withStoreDefaults(storeData)));
      // Última rodada da rotina que acompanha o rastreio (a cada 30 min).
      const run = await getOpsSnap('correios-rastreio').catch(() => null);
      correios.rastreioAt = (run?.get('lastRunAt') as string | undefined) ?? null;
      // Última rodada completa da retenção de dados (uma vez por dia).
      const cleanup = await getOpsSnap('retention-run').catch(() => null);
      correios.retencaoAt = (cleanup?.get('lastRunAt') as string | undefined) ?? null;
    } catch (err) {
      console.error('[health] cotação pelo contrato dos Correios falhou', err);
      correios = { configured: true, token: false, pacCents: 0, sedexCents: 0 };
    }
  }
  const cookie = req.nextUrl.searchParams.get('cookie') === '1' ? req.cookies.get('mikma_probe')?.value === '1' : null;
  let login: boolean | null = null;
  if (req.nextUrl.searchParams.get('login') === '1') {
    login = (await checkPasswordServerSide('checagem-saude@example.invalid', `saude-${started}`)) === 'wrong';
  }

  const env = Object.fromEntries(REQUIRED_ENV.map(k => [k, !!process.env[k]]));
  const ok = firestore && Object.values(env).every(Boolean) && (signing !== false || !!envPrivateKey());
  return NextResponse.json(
    {
      ok,
      firestore,
      signing,
      appCheck,
      ...(login === null ? {} : { login }),
      ...(cookie === null ? {} : { cookie }),
      env,
      ...(correios ? { correios } : {}),
      freteCache: shippingQuoteCacheStats(),
      version: process.env.NEXT_PUBLIC_BUILD_VERSION ?? '',
      ms: Date.now() - started,
    },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
