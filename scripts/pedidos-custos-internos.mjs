#!/usr/bin/env node
/**
 * Migração única: pedidos de antes dos PRs #835 e #840 ainda têm no próprio
 * pedido (que o cliente lê direto do banco) custos do frete e da Uber, notas
 * da equipe no histórico, quem marcou o pagamento por fora e o número de
 * ligação do entregador. Leva tudo para orders/{id}/interno/custos e apaga
 * do pedido; também apaga uberQuoteId e selectedShipping.quoteId. A regra
 * de cada campo está em scripts/lib/order-internal-costs.mjs.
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

import { DELETE, migrateOrder, isUnchanged } from './lib/order-internal-costs.mjs';

const apply = process.argv.includes('--aplicar');
const PAGE_SIZE = 200;

const projectId = process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || 'mikma-lencois';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();

const costsRef = orderRef => orderRef.collection('interno').doc('custos');
const toFirestore = upd =>
  Object.fromEntries(Object.entries(upd).map(([k, v]) => [k, v === DELETE ? FieldValue.delete() : v]));

const byField = new Map();
const warnings = new Map();
let read = 0,
  affected = 0,
  written = 0,
  failures = 0;

/** Muda um pedido numa transação. Devolve true se gravou. */
async function migrate(orderRef) {
  return db.runTransaction(async tx => {
    const ref = costsRef(orderRef);
    const [o, c] = await tx.getAll(orderRef, ref);
    if (!o.exists) return false;
    const m = migrateOrder(o.data(), c.exists ? c.data() : null);
    if (isUnchanged(m)) return false;
    if (Object.keys(m.custos).length) tx.set(ref, m.custos, { mergeFields: Object.keys(m.custos) });
    if (Object.keys(m.pedido).length) tx.update(orderRef, toFirestore(m.pedido));
    return true;
  });
}

let last = null;
for (;;) {
  let q = db.collection('orders').orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
  if (last) q = q.startAfter(last);
  const snap = await q.get();
  if (snap.empty) break;
  last = snap.docs[snap.docs.length - 1];
  read += snap.size;
  const costs = await db.getAll(...snap.docs.map(d => costsRef(d.ref)));
  for (let i = 0; i < snap.docs.length; i++) {
    const d = snap.docs[i];
    const m = migrateOrder(d.data(), costs[i].exists ? costs[i].data() : null);
    for (const a of m.avisos) warnings.set(a, [...(warnings.get(a) ?? []), d.id]);
    if (isUnchanged(m)) continue;
    affected++;
    for (const k of m.campos) byField.set(k, (byField.get(k) ?? 0) + 1);
    if (!apply) continue;
    try {
      if (await migrate(d.ref)) written++;
    } catch (err) {
      failures++;
      console.error(`falha num pedido: ${err?.code ?? ''}`);
    }
  }
  if (snap.size < PAGE_SIZE) break;
}

console.log(
  `${read} pedidos lidos, ${affected} com campos a mover${apply ? `, ${written} alterados, ${failures} falhas` : ' (só contagem; use --aplicar para gravar)'}`,
);
for (const [k, n] of [...byField].sort()) console.log(`  ${k.padEnd(34)} ${n}`);
// O log do Actions é público (repositório aberto): só a contagem, sem ids.
for (const [a, ids] of warnings) console.log(`aviso: ${a} (${ids.length} pedidos)`);
if (failures) process.exitCode = 1;
