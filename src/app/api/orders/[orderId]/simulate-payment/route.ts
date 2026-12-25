import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { logErroPagamento } from '@/lib/payments/erroPagamento';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';

const ABACATEPAY_BASE = 'https://api.abacatepay.com/v2';

/**
 * POST /api/orders/[orderId]/simulate-payment
 *
 * Só para seller/admin, e só funciona em pedidos PIX criados com
 * settings.abacatePaySandboxMode ativo (payment.abacateSandbox === true).
 * Chama o endpoint oficial de teste da AbacatePay que confirma o PIX como
 * pago SEM nenhum dinheiro real se mover — só funciona com a chave de Dev
 * Mode, a própria AbacatePay rejeita esse endpoint em produção.
 *
 * Esta rota não atualiza o pedido diretamente: só pede à AbacatePay pra
 * marcar o PIX como pago, o webhook real (POST /api/payment/webhook)
 * chega depois e confirma o pedido do jeito normal — o que também serve
 * como teste do próprio webhook, não só do pagamento em si.
 * Ver: https://docs.abacatepay.com/pages/transparents/simulate-payment
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;
  const uid = staff.uid;

  const limited = await limitPerMinute(req, 'simulate-payment', uid, 20);
  if (limited) return limited;

  const ref = adminDb.collection('orders').doc(orderId);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  const order = snap.data()!;

  const payment = order.payment as { method?: string; txId?: string; abacateSandbox?: boolean } | undefined;

  if (payment?.method !== 'pix') {
    return NextResponse.json({ error: 'Simulação só disponível para pagamentos via PIX' }, { status: 400 });
  }
  if (!payment.abacateSandbox) {
    return NextResponse.json(
      { error: 'Este pedido não foi criado em modo de teste, então não dá para simular o pagamento.' },
      { status: 400 },
    );
  }
  if (order.status !== 'pending_payment') {
    return NextResponse.json({ error: 'Pedido não está mais aguardando pagamento.' }, { status: 400 });
  }
  if (!payment.txId) {
    return NextResponse.json({ error: 'Pedido sem PIX gerado.' }, { status: 400 });
  }

  const sandboxKey = process.env.ABACATEPAY_SANDBOX_API_KEY;
  if (!sandboxKey) {
    console.error('[simulate-payment] ABACATEPAY_SANDBOX_API_KEY não configurada');
    return NextResponse.json(
      { error: 'O pagamento de teste não está ligado nesta loja. Peça para quem cuida do site ativar.' },
      { status: 500 },
    );
  }

  const falhou = NextResponse.json(
    { error: 'Não deu para simular o pagamento agora. Tente de novo daqui a pouco.' },
    { status: 502 },
  );
  let res: Response;
  try {
    res = await fetch(`${ABACATEPAY_BASE}/transparents/simulate-payment?id=${encodeURIComponent(payment.txId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sandboxKey}` },
      body: JSON.stringify({ metadata: {} }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    logErroPagamento('simulate-payment', 0, err instanceof Error ? err.message : String(err));
    return falhou;
  }

  if (!res.ok) {
    logErroPagamento('simulate-payment', res.status, await res.text().catch(() => ''));
    return falhou;
  }

  // Não atualiza o pedido aqui de propósito: o webhook real da AbacatePay
  // chega em seguida e confirma via o mesmo caminho de um pagamento de
  // verdade — é isso que valida o fluxo completo, não só o disparo.
  return NextResponse.json({
    ok: true,
    note: 'Pagamento simulado, aguardando confirmação via webhook (poucos segundos).',
  });
}
