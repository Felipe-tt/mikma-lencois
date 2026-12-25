import { FieldPath } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { advanceOrderStatus, StatusError } from '@/lib/orders/advanceStatus';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { avisarCliente } from '@/lib/returns/avisarCliente';
import { deliveredAt, postedAt, trackObjects } from '@/lib/shipping/correiosRastro';
import type { ReversaInfo } from '@/lib/shipping/correiosReversa';
import type { Order, ReturnRequest } from '@/types';

/**
 * Acompanha os pedidos dos Correios pelo rastreio do contrato, sem ninguém
 * precisar clicar:
 * - "Separando" com etiqueta gerada no painel: quando os Correios pegam o
 *   pacote (coleta ou postagem), o pedido vira "Enviado" e o cliente recebe
 *   o e-mail com o código.
 * - "Enviado": quando o pacote é entregue, vira "Entregue".
 * Chamado a cada 30 minutos pelo Worker de rotinas (workers/cron).
 */
type CorreiosOrder = Order & { delivery: Order['delivery'] & { prePostagem?: { codigoObjeto?: string } } };

const CARRIERS = ['correios_pac', 'correios_sedex'];
const PAGE = 300;
/** Teto por transportadora e rodada (a rodada é a cada 30 min). */
const MAX_PAGES = 10;

/**
 * Pedidos dos Correios em "Separando" ou "Enviado", em páginas. Antes eram
 * os 500 primeiros de todas as transportadoras, sem ordem: com a loja
 * crescendo, pedidos dos Correios ficavam de fora do acompanhamento.
 * Índice: delivery.carrier + status (firestore.indexes.json).
 */
async function correiosOrders(): Promise<CorreiosOrder[]> {
  const out: CorreiosOrder[] = [];
  for (const carrier of CARRIERS) {
    const base = adminDb
      .collection('orders')
      .where('delivery.carrier', '==', carrier)
      .where('status', 'in', ['preparing', 'shipped'])
      .orderBy(FieldPath.documentId());
    let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await (last ? base.startAfter(last) : base).limit(PAGE).get();
      out.push(...page.docs.map(d => ({ id: d.id, ...d.data() }) as CorreiosOrder));
      if (page.size < PAGE) break;
      last = page.docs[page.docs.length - 1];
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  const orders = await correiosOrders();

  // Código de cada pedido: o da etiqueta gerada no painel (separando) ou o
  // informado no despacho (enviado).
  const codeOf = (o: CorreiosOrder) =>
    (o.status === 'preparing' ? o.delivery.prePostagem?.codigoObjeto : o.delivery.trackingCode)?.trim().toUpperCase() ??
    '';
  const tracked = orders.filter(o => codeOf(o));
  // Devoluções com código dos Correios ainda a caminho da loja.
  const retSnap = await adminDb.collection('returns').where('status', '==', 'aprovada').limit(200).get();
  const devolucoes = retSnap.docs
    .map(d => ({ id: d.id, ...d.data() }) as ReturnRequest & { reversa?: ReversaInfo })
    .filter(r => r.reversa?.codigoObjeto && !r.reversa.entregueEm);
  const result = { checked: tracked.length + devolucoes.length, shipped: 0, delivered: 0, returned: 0, errors: 0 };
  // Registro da última rodada: a checagem diária (correios-cws.yml) avisa
  // se a rotina parar de rodar (Worker fora do ar, segredo trocado...).
  const done = async (body: typeof result & { error?: string }, status = 200) => {
    await adminDb
      .collection('ops')
      .doc('correios-rastreio')
      .set({ lastRunAt: new Date().toISOString(), ...body })
      .catch(() => {});
    return NextResponse.json(body, { status });
  };
  if (!result.checked) return done(result);

  let objects;
  try {
    objects = await trackObjects([...tracked.map(codeOf), ...devolucoes.map(r => r.reversa!.codigoObjeto)]);
  } catch (err) {
    console.error('[correios-rastreio]', err);
    return done({ ...result, error: 'rastreio dos Correios indisponível' }, 502);
  }

  for (const o of tracked) {
    const code = codeOf(o);
    const sro = objects.get(code);
    try {
      if (o.status === 'preparing' && postedAt(sro)) {
        await advanceOrderStatus(o.id, {
          fromStatus: 'preparing',
          trackingCode: code,
          note: 'Recebido pelos Correios',
        });
        result.shipped++;
        const short = o.id.slice(-8).toUpperCase();
        await notifyInApp({
          type: 'correios_pickup',
          message: `Os Correios pegaram o pedido ${short} (${code}). O cliente recebeu o rastreio.`,
          orderId: o.id,
        });
        await notifySeller({
          title: 'Pedido com os Correios',
          body: `#${short} · ${code} · o cliente recebeu o rastreio`,
          url: `/painel/pedidos/${o.id}`,
          data: { orderId: o.id, event: 'correios_pickup' },
        });
      } else if (o.status === 'shipped' && deliveredAt(sro)) {
        await advanceOrderStatus(o.id, { fromStatus: 'shipped', note: 'Entregue pelos Correios' });
        result.delivered++;
      }
    } catch (err) {
      // 409: alguém mexeu no pedido no meio (ou está segurado): fica para a
      // próxima rodada, sem barulho.
      if (!(err instanceof StatusError && err.status === 409)) {
        result.errors++;
        console.error('[correios-rastreio] pedido %s:', o.id, err);
      }
    }
  }
  for (const r of devolucoes) {
    const sro = objects.get(r.reversa!.codigoObjeto.toUpperCase());
    // Postou na agência: a página da troca mostra a etapa "Postada".
    const postou = !r.reversa!.postadoEm && postedAt(sro);
    if (postou) {
      await adminDb
        .collection('returns')
        .doc(r.id)
        .update({ 'reversa.postadoEm': postou })
        .catch(err => console.error('[correios-rastreio] devolução %s:', r.id, err));
    }
    const chegou = deliveredAt(sro);
    if (!chegou) continue;
    try {
      await adminDb
        .collection('returns')
        .doc(r.id)
        .update({
          'reversa.entregueEm': chegou,
          ...(r.reversa!.postadoEm || postou ? {} : { 'reversa.postadoEm': chegou }),
          updatedAt: new Date().toISOString(),
        });
      result.returned++;
      const short = r.orderId.slice(-8).toUpperCase();
      await notifyInApp({
        type: 'correios_pickup',
        message: `A devolução do pedido ${short} chegou na loja pelos Correios. Confira as peças e conclua a troca.`,
        orderId: r.orderId,
      });
      await notifySeller({
        title: 'Devolução chegou',
        body: `#${short} · confira as peças e conclua a troca`,
        url: '/painel/trocas',
        data: { orderId: r.orderId, event: 'correios_return' },
      });
      await avisarCliente(r.id, 'chegou');
    } catch (err) {
      result.errors++;
      console.error('[correios-rastreio] devolução %s:', r.id, err);
    }
  }
  return done(result);
}
