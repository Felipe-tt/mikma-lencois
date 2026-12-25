#!/usr/bin/env node
/**
 * Traz de volta produtos apagados pelo painel, a partir dos backups diários
 * (firestore-backup.mjs). Usado pelo workflow restaurar-produtos.yml.
 *   Ver o que voltaria:  BACKUP_KEY=... node scripts/restaurar-produtos.mjs a.mikmabk b.mikmabk
 *   Restaurar:           ... --aplicar [--ids=id1,id2] [--so-nao-recriados]
 * Os arquivos vão do backup mais novo para o mais antigo: cada produto volta
 * do mais novo que o tem. Volta o produto, as subcoleções dele e o estoque.
 * Nunca sobrescreve: documento que já existe fica como está.
 * Fotos: o painel apaga as fotos junto com o produto; elas voltam da lixeira
 * do Storage (soft delete, 7 dias por padrão) quando ainda estão lá.
 */
import { readFileSync } from 'node:fs';

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, Timestamp, GeoPoint } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

import { decodeValue, open } from './lib/backup-format.mjs';
import { pickMissing, recreatedBy, storagePaths } from './lib/restore-products.mjs';

const args = process.argv.slice(2);
const files = args.filter(a => !a.startsWith('--'));
const apply = args.includes('--aplicar');
const onlyNotRecreated = args.includes('--so-nao-recriados');
const idsArg = args
  .find(a => a.startsWith('--ids='))
  ?.slice(6)
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
const password = process.env.BACKUP_KEY;
const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
if (!files.length || !password || !bucketName) {
  console.error(
    'Uso: BACKUP_KEY=... NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=... node scripts/restaurar-produtos.mjs novo.mikmabk [antigo.mikmabk...] [--aplicar] [--ids=a,b]',
  );
  process.exit(2);
}

const projectId = process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || 'mikma-lencois';
initializeApp({ credential: applicationDefault(), projectId, storageBucket: bucketName });
const db = getFirestore();
const bucket = getStorage().bucket();

const backups = files.map(f => ({
  name: f.split('/').pop(),
  docs: open(readFileSync(f), password)
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l)),
}));
const currentSnap = await db.collection('products').get();
const current = new Set(currentSnap.docs.map(d => d.id));
const allMissing = pickMissing(backups, current, idsArg ? new Set(idsArg) : undefined);
// Um apagado com um igual cadastrado depois (mesma categoria, tamanho, cor e
// tecido) foi recriado: com --so-nao-recriados, fica de fora.
const recreated = recreatedBy(
  allMissing,
  currentSnap.docs.map(d => ({ id: d.id, data: d.data() })),
  backups,
);
const missing = onlyNotRecreated ? allMissing.filter(m => !recreated.has(m.id)) : allMissing;

console.log(
  `${current.size} produtos no banco agora. Apagados que estão nos backups: ${allMissing.length}, recriados: ${recreated.size}${onlyNotRecreated ? ' (ficam de fora)' : ''}\n`,
);
for (const [gone, now] of recreated) {
  const g = allMissing.find(m => m.id === gone);
  console.log(`  recriado: ${gone} (${g?.data.name ?? ''}) tem igual no banco: ${now}`);
}
if (recreated.size) console.log('');

/** Situação de cada foto: no lugar, na lixeira (dá pra voltar) ou perdida. */
async function photoState(path) {
  const [exists] = await bucket.file(path).exists();
  if (exists) return { path, state: 'ok' };
  const [deleted] = await bucket.getFiles({ prefix: path, softDeleted: true });
  const last = deleted
    .filter(f => f.name === path)
    .sort((a, b) => Number(b.metadata.generation) - Number(a.metadata.generation))[0];
  return last ? { path, state: 'lixeira', generation: Number(last.metadata.generation) } : { path, state: 'perdida' };
}

const plan = [];
for (const m of missing) {
  const photos = await Promise.all(storagePaths(m.data).map(photoState));
  plan.push({ ...m, photos });
  const d = m.data;
  const price = typeof d.price === 'number' ? `R$ ${(d.price / 100).toFixed(2).replace('.', ',')}` : '';
  const colors = [...new Set((d.variants ?? []).map(v => `${v.size} ${v.colorName || v.color} ${v.fabric}`))].join(
    ', ',
  );
  const inv = m.docs.filter(x => x.p.startsWith('inventory/')).length;
  const count = s => photos.filter(p => p.state === s).length;
  console.log(
    `- ${m.id}  ${d.name ?? '(sem nome)'}  ${price}  ${d.active === false ? 'oculto' : 'visível'}  [${colors}]`,
  );
  console.log(
    `    backup ${m.backup} · ${inv} variante(s) de estoque · fotos: ${count('ok')} no lugar, ${count('lixeira')} na lixeira, ${count('perdida')} perdida(s)`,
  );
}

if (!apply) {
  console.log('\nNada gravado. Para restaurar, rode de novo com "aplicar" (e, se quiser só alguns, os ids).');
  process.exit(0);
}

const make = {
  timestamp: (s, n) => new Timestamp(s, n),
  geoPoint: (lat, lng) => new GeoPoint(lat, lng),
  ref: path => db.doc(path),
};
let docs = 0,
  skipped = 0,
  photos = 0,
  lost = 0;
for (const m of plan) {
  for (const p of m.photos) {
    if (p.state === 'lixeira') {
      await bucket.file(p.path).restore({ generation: p.generation });
      photos++;
    } else if (p.state === 'perdida') lost++;
  }
  // O produto por último: só aparece na loja quando o estoque já voltou.
  const ordered = [...m.docs.filter(x => x.p !== `products/${m.id}`), m.docs.find(x => x.p === `products/${m.id}`)];
  for (const x of ordered) {
    try {
      await db.doc(x.p).create(decodeValue(x.d, make));
      docs++;
    } catch (err) {
      if (err?.code === 6) {
        skipped++;
        continue;
      } // ALREADY_EXISTS
      throw err;
    }
  }
  console.log(`  restaurado ${m.id} (${m.data.name ?? ''})`);
}
console.log(
  `\nPronto: ${plan.length} produto(s), ${docs} documento(s) gravados, ${skipped} já existiam, ${photos} foto(s) voltaram da lixeira, ${lost} foto(s) perdida(s).`,
);
