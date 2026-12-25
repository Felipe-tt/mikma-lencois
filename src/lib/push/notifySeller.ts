import { adminDb, getAdminMessaging } from '@/lib/firebase/admin';
import { logInfo } from '@/lib/platform/log';
import { pickLatestPerDevice } from '@/lib/push/pushTokens';

interface SellerPushPayload {
  title: string;
  body: string;
  /** Rota relativa pra abrir ao clicar na notificação, ex: /painel/pedidos/ord_123 */
  url?: string;
  /** Dados extras (ex: orderId), chegam em event.notification.data no SW */
  data?: Record<string, string>;
}

/**
 * Envia push para TODOS os dispositivos de seller/admin cadastrados.
 * Nunca envia para compradores, os tokens em `pushTokens` só existem
 * porque o endpoint /api/painel/push-token exige role seller/admin.
 *
 * Best-effort: falha de push nunca deve quebrar o fluxo de pagamento/pedido
 * que chamou esta função, por isso todos os erros são apenas logados.
 */
export async function notifySeller(payload: SellerPushPayload): Promise<void> {
  try {
    // O id do documento é o próprio token: só os campos da escolha por aparelho.
    const tokensSnap = await adminDb.collection('pushTokens').select('uid', 'device', 'updatedAt', 'createdAt').get();
    if (tokensSnap.empty) {
      logInfo('[notifySeller] nenhum token cadastrado, pulando envio');
      return;
    }

    // Um token por aparelho (ver pushTokens.ts): o mais recente de cada um.
    // Os outros do mesmo aparelho são "zumbis" que ainda podem ser válidos
    // e dariam notificação em dobro; saem do banco.
    const { keep: tokens, stale: staleTokenIds } = pickLatestPerDevice(
      tokensSnap.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          uid: typeof data.uid === 'string' ? data.uid : undefined,
          device: typeof data.device === 'string' ? data.device : undefined,
          updatedAtMs: (data.updatedAt?.toMillis?.() ?? data.createdAt?.toMillis?.() ?? 0) as number,
        };
      }),
    );
    if (staleTokenIds.length > 0) {
      logInfo(`[notifySeller] ignorando ${staleTokenIds.length} token(s) zumbi (mesmo aparelho) e limpando do banco`);
      const batch = adminDb.batch();
      for (const id of staleTokenIds) batch.delete(adminDb.collection('pushTokens').doc(id));
      await batch.commit();
    }

    logInfo(`[notifySeller] enviando para ${tokens.length} token(s), título: "${payload.title}"`);
    const messaging = getAdminMessaging();

    // IMPORTANTE: não usar o campo `notification` (nem `webpush.notification`) aqui.
    // Quando o payload tem `notification`, o navegador exibe a notificação
    // automaticamente via WebPush em background, e o onBackgroundMessage do
    // service worker (firebase-messaging-sw.js/route.ts) TAMBÉM chama
    // showNotification manualmente, resultando em 2 notificações no celular.
    // Enviando só `data`, o service worker vira o único responsável por exibir.
    const response = await messaging.sendEachForMulticast({
      tokens,
      data: {
        title: payload.title,
        body: payload.body,
        ...(payload.url ? { url: payload.url } : {}),
        ...(payload.data ?? {}),
      },
      webpush: {
        fcmOptions: payload.url ? { link: payload.url } : undefined,
      },
    });

    // Remove tokens mortos (app desinstalado, permissão revogada, etc.)
    // para não acumular lixo e não desperdiçar chamadas no futuro.
    const deadTokens: string[] = [];
    response.responses.forEach((r, i) => {
      if (!r.success) {
        const code = r.error?.code ?? '';
        console.error(`[notifySeller] falha no token ${tokens[i].slice(0, 12)}...: ${code}, ${r.error?.message ?? ''}`);
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          deadTokens.push(tokens[i]);
        }
      }
    });

    logInfo(`[notifySeller] resultado: ${response.successCount} sucesso(s), ${response.failureCount} falha(s)`);

    if (deadTokens.length > 0) {
      const batch = adminDb.batch();
      for (const t of deadTokens) {
        batch.delete(adminDb.collection('pushTokens').doc(t));
      }
      await batch.commit();
    }
  } catch (err) {
    console.error('[notifySeller] falha ao enviar push:', err);
  }
}
