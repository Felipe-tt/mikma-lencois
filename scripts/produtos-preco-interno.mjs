#!/usr/bin/env node
/**
 * Migração única: produtos de antes da mudança ainda têm o preço da loja
 * física (storePrice) no próprio produto, que qualquer um lê pelas regras.
 * Leva para products/{id}/interno/loja (só a equipe lê) e apaga do produto.
 * A regra está em scripts/lib/product-internal-price.mjs.
 *
 * Uso: node scripts/produtos-preco-interno.mjs [--aplicar]
 * Sem --aplicar só conta (nada é gravado). Com --aplicar, cada produto muda
 * numa transação (lê produto e interno de novo e só grava o que falta).
 * Rodar duas vezes não muda nada na segunda. Não mexe em price nem
 * updatedAt. Imprime só contagens. Custo: duas leituras por produto, mais
 * duas por produto alterado. Emulador: FIRESTORE_EMULATOR_HOST.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath, FieldValue } from 'firebase-admin/firestore';

import { migrateProduct, isUnchanged } from './lib/product-internal-price.mjs';

const apply = process.argv.includes('--aplicar');
const PAGE_SIZE = 200;

const projectId = process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || 'mikma-lencois';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();

const internalRef = ref => ref.collection('interno').doc('loja');
const warnings = new Map();
let read = 0,
  affected = 0,
  written = 0,
  failures = 0;

/** Muda um produto numa transação. Devolve true se gravou. */
async function migrate(ref) {
  return db.runTransaction(async tx => {
    const iRef = internalRef(ref);
    const [p, i] = await tx.getAll(ref, iRef);
    if (!p.exists) return false;
    const m = migrateProduct(p.data(), i.exists ? i.data() : null);
    if (isUnchanged(m)) return false;
    if (m.interno.storePrice !== undefined) {
      tx.set(iRef, { storePrice: m.interno.storePrice, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    if (m.apagar) tx.update(ref, { storePrice: FieldValue.delete() });
    return true;
  });
}

let last = null;
for (;;) {
  let q = db.collection('products').orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
  if (last) q = q.startAfter(last);
  const snap = await q.get();
  if (snap.empty) break;
  last = snap.docs[snap.docs.length - 1];
  read += snap.size;
  const internals = await db.getAll(...snap.docs.map(d => internalRef(d.ref)));
  for (let i = 0; i < snap.docs.length; i++) {
    const m = migrateProduct(snap.docs[i].data(), internals[i].exists ? internals[i].data() : null);
    if (m.aviso) warnings.set(m.aviso, (warnings.get(m.aviso) ?? 0) + 1);
    if (isUnchanged(m)) continue;
    affected++;
    if (!apply) continue;
    try {
      if (await migrate(snap.docs[i].ref)) written++;
    } catch (err) {
      failures++;
      console.error(`falha num produto: ${err?.code ?? ''}`);
    }
  }
  if (snap.size < PAGE_SIZE) break;
}

console.log(
  `${read} produtos lidos, ${affected} com preço da loja no produto${apply ? `, ${written} alterados, ${failures} falhas` : ' (só contagem; use --aplicar para gravar)'}`,
);
for (const [a, n] of warnings) console.log(`aviso: ${a} (${n} produtos)`);
if (failures) process.exitCode = 1;
