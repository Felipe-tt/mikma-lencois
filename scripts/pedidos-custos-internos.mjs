#!/usr/bin/env node
/**
 * Migração única: pedidos de antes dos PRs #835 e #840 ainda têm no próprio
 * pedido (que o cliente lê direto do banco) custos do frete e da Uber, notas
 * da equipe no histórico, quem marcou o pagamento por fora e o número de
 * ligação do entregador. Leva tudo para orders/{id}/interno/custos e apaga
 * do pedido; também apaga uberQuoteId e selectedShipping.quoteId. A regra
 * de cada campo está em scripts/lib/pedidos-custos-internos.mjs.
 *
 * Uso: node scripts/pedidos-custos-internos.mjs [--aplicar]
 * Sem --aplicar só conta (nada é gravado). Com --aplicar, cada pedido muda
 * numa transação (lê pedido e custos de novo e só grava o que falta).
 * Rodar duas vezes não muda nada na segunda. Não mexe em status nem
 * updatedAt. Não imprime dado pessoal nem id de pedido: só contagens e nomes de campo.
 * Custo: uma leitura por pedido e por documento de custos, mais duas por
 * pedido alterado. Emulador: FIRESTORE_EMULATOR_HOST.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath, FieldValue } from 'firebase-admin/firestore';

import { APAGAR, migrarPedido, semMudanca } from './lib/pedidos-custos-internos.mjs';

const aplicar = process.argv.includes('--aplicar');
const PAGINA = 200;

const projectId = process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || 'mikma-lencois';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();

const custosRef = orderRef => orderRef.collection('interno').doc('custos');
const paraFirestore = upd =>
  Object.fromEntries(Object.entries(upd).map(([k, v]) => [k, v === APAGAR ? FieldValue.delete() : v]));

const porCampo = new Map();
const avisos = new Map();
let lidos = 0,
  afetados = 0,
  gravados = 0,
  falhas = 0;

/** Muda um pedido numa transação. Devolve true se gravou. */
async function migrar(orderRef) {
  return db.runTransaction(async tx => {
    const ref = custosRef(orderRef);
    const [o, c] = await tx.getAll(orderRef, ref);
    if (!o.exists) return false;
    const m = migrarPedido(o.data(), c.exists ? c.data() : null);
    if (semMudanca(m)) return false;
    if (Object.keys(m.custos).length) tx.set(ref, m.custos, { mergeFields: Object.keys(m.custos) });
    if (Object.keys(m.pedido).length) tx.update(orderRef, paraFirestore(m.pedido));
    return true;
  });
}

let ultimo = null;
for (;;) {
  let q = db.collection('orders').orderBy(FieldPath.documentId()).limit(PAGINA);
  if (ultimo) q = q.startAfter(ultimo);
  const snap = await q.get();
  if (snap.empty) break;
  ultimo = snap.docs[snap.docs.length - 1];
  lidos += snap.size;
  const custos = await db.getAll(...snap.docs.map(d => custosRef(d.ref)));
  for (let i = 0; i < snap.docs.length; i++) {
    const d = snap.docs[i];
    const m = migrarPedido(d.data(), custos[i].exists ? custos[i].data() : null);
    for (const a of m.avisos) avisos.set(a, [...(avisos.get(a) ?? []), d.id]);
    if (semMudanca(m)) continue;
    afetados++;
    for (const k of m.campos) porCampo.set(k, (porCampo.get(k) ?? 0) + 1);
    if (!aplicar) continue;
    try {
      if (await migrar(d.ref)) gravados++;
    } catch (err) {
      falhas++;
      console.error(`falha num pedido: ${err?.code ?? ''}`);
    }
  }
  if (snap.size < PAGINA) break;
}

console.log(
  `${lidos} pedidos lidos, ${afetados} com campos a mover${aplicar ? `, ${gravados} alterados, ${falhas} falhas` : ' (só contagem; use --aplicar para gravar)'}`,
);
for (const [k, n] of [...porCampo].sort()) console.log(`  ${k.padEnd(34)} ${n}`);
// O log do Actions é público (repositório aberto): só a contagem, sem ids.
for (const [a, ids] of avisos) console.log(`aviso: ${a} (${ids.length} pedidos)`);
if (falhas) process.exitCode = 1;
