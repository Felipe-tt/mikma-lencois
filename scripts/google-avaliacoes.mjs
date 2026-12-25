#!/usr/bin/env node
/**
 * Nota da loja no Google (perfil da empresa no Maps), para o selo do
 * rodapé. Pela Places API (New), com a chave GOOGLE_PLACES_API_KEY (só
 * Places API, cota de 100 consultas por dia). Uma consulta por dia: a nota
 * e o número de avaliações vão para settings/googleRating e o site lê de
 * lá, então a chave nunca vai para o servidor da loja.
 *
 * O id do lugar é achado uma vez pela busca de texto (nome e cidade do
 * painel) e fica guardado; PLACE_ID troca, se a busca achar o lugar errado.
 *
 * Uso: GOOGLE_PLACES_API_KEY=... node scripts/google-avaliacoes.mjs
 */
import { appendFileSync } from 'node:fs';

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const KEY = process.env.GOOGLE_PLACES_API_KEY;
if (!KEY) {
  console.error('Falta o secret GOOGLE_PLACES_API_KEY.');
  process.exit(2);
}
const API = 'https://places.googleapis.com/v1';
const say = line => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
};

const projectId = process.env.FIREBASE_PROJECT_ID || 'mikma-lencois';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const ref = db.collection('settings').doc('googleRating');

async function places(path, fields, body) {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': fields, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Places ${path}: HTTP ${res.status} ${json.error?.message ?? ''}`.trim());
  return json;
}

const saved = (await ref.get()).data() ?? {};
let placeId = process.env.PLACE_ID?.trim() || saved.placeId;

if (!placeId) {
  const store = (await db.collection('settings').doc('store').get()).data() ?? {};
  const query = [store.storeName || 'Mikma Lençóis', store.storeCity || 'Blumenau'].join(' ');
  const found = await places('/places:searchText', 'places.id,places.displayName,places.formattedAddress', {
    textQuery: query,
    languageCode: 'pt-BR',
    regionCode: 'BR',
    pageSize: 3,
  });
  const first = found.places?.[0];
  if (!first) {
    say(`Nenhum lugar no Google para "${query}". Rode de novo com o id do lugar.`);
    process.exit(1);
  }
  placeId = first.id;
  say(`Lugar achado pela busca "${query}": ${first.displayName?.text} (${first.formattedAddress}).`);
}

const place = await places(
  `/places/${encodeURIComponent(placeId)}?languageCode=pt-BR`,
  'id,displayName,rating,userRatingCount,googleMapsUri',
);
const rating = typeof place.rating === 'number' ? place.rating : null;
const count = Number.isInteger(place.userRatingCount) ? place.userRatingCount : 0;

await ref.set({
  placeId: place.id,
  name: place.displayName?.text ?? '',
  rating,
  userRatingCount: count,
  mapsUri:
    typeof place.googleMapsUri === 'string' && place.googleMapsUri.startsWith('https://') ? place.googleMapsUri : '',
  updatedAt: FieldValue.serverTimestamp(),
});
say(`${place.displayName?.text}: nota ${rating ?? 'sem nota'}, ${count} avaliações. Gravado.`);
