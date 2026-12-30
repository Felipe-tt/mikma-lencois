#!/usr/bin/env node
/**
 * Testes ponta a ponta: sobe a loja de verdade (build de produção) contra os
 * emuladores do Firebase e uma AbacatePay simulada, e roda o Playwright.
 *
 *   npm run e2e             (sobe os emuladores, compila e testa)
 *   E2E_SKIP_BUILD=1 ...    reaproveita o .next já compilado para os testes
 *   E2E_PARTE=3/8 ...       só a parte 3 de 8 (ver partes.mjs)
 *
 * Nenhum segredo real: tudo aqui é gerado na hora ou é valor de teste.
 */
import { spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startAbacatePayMock } from './mocks/abacatepay-server.mjs';
import { CORREIOS_E2E } from './mocks/correios.mjs';
import { MELHOR_ENVIO_E2E } from './mocks/melhorenvio.mjs';
import { testesDaParte } from './partes.mjs';
import { seed } from './seed.mjs';

const PORT = process.env.E2E_PORT || '3200';
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const env = {
  ...process.env,
  NODE_ENV: 'production',
  GCLOUD_PROJECT: 'demo-mikma',
  FIREBASE_PROJECT_ID: 'demo-mikma',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-mikma',
  NEXT_PUBLIC_FIREBASE_API_KEY: 'e2e-fake-api-key',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'localhost',
  NEXT_PUBLIC_FIREBASE_EMULATORS: '1',
  // Bucket do emulador do Storage: o servidor grava as fotos da troca.
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'demo-mikma.appspot.com',
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099',
  FIREBASE_CLIENT_EMAIL: 'e2e@demo-mikma.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY: privateKey,
  ABACATEPAY_API_KEY: 'e2e_abacate_key',
  ABACATEPAY_WEBHOOK_SECRET: 'e2e_webhook_secret',
  CRON_SECRET: 'e2e_cron_secret_0123456789',
  STAFF_SESSION_SECRET: 'e2e_staff_session_secret_0123456789abcdef',
  EDGE_SHARED_SECRET: 'e2e-edge',
  // Chave de teste (32 bytes) para a criptografia de CPF e telefone.
  PII_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  NEXT_TELEMETRY_DISABLED: '1',
  // Todo login dos testes passa pela trava do login com senha (ver
  // src/lib/auth/loginTicket.ts), mesmo antes da data em que ela começou.
  LOGIN_TICKET_SINCE: '2000-01-01T00:00:00Z',
  // Frete como em produção: contrato dos Correios e Melhor Envio, os dois
  // simulados (e2e/mocks/correios.mjs e e2e/mocks/melhorenvio.mjs).
  CORREIOS_CWS: CORREIOS_E2E.cws,
  CORREIOS_CARTAO: CORREIOS_E2E.cartao,
  MELHOR_ENVIO_TOKEN: MELHOR_ENVIO_E2E.token,
  // Pré-postagens que a loja mandou aos Correios simulados (o teste confere).
  E2E_CORREIOS_LOG: join(tmpdir(), `mikma-e2e-correios-${process.pid}.jsonl`),
  // Em que pé está cada objeto no rastreio simulado (o teste escreve).
  E2E_CORREIOS_STATE: join(tmpdir(), `mikma-e2e-correios-${process.pid}-rastreio.json`),
  // Passkey de cada conta da equipe criada nesta rodada (e2e/tests/helpers.ts).
  E2E_PASSKEYS: join(tmpdir(), `mikma-e2e-passkeys-${process.pid}.json`),
  E2E_BASE_URL: `http://localhost:${PORT}`,
  // Passkeys: o domínio aceito vem daqui (localhost nos testes).
  NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
};

function run(cmd, args, extra = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...env, ...extra } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// Trava do login com senha valendo para todo login dos testes: a data de
// corte das regras (firestore.rules, trustedLogin) vai para o passado, como
// LOGIN_TICKET_SINCE faz no servidor. Sem achar a data, para: os testes
// rodariam sem a trava sem ninguém notar.
const rules = readFileSync('firestore.rules', 'utf8');
// Todas as datas de corte (senha e Google).
const cutoff = /request\.auth\.token\.auth_time < \d+/g;
if (!rules.match(cutoff)?.length) {
  throw new Error('firestore.rules: data de corte do login (trustedLogin) não encontrada');
}
const rulesRes = await fetch(
  `http://${env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${env.GCLOUD_PROJECT}:securityRules`,
  {
    method: 'PUT',
    body: JSON.stringify({
      rules: {
        files: [{ name: 'firestore.rules', content: rules.replace(cutoff, 'request.auth.token.auth_time < 0') }],
      },
    }),
  },
);
if (!rulesRes.ok) throw new Error(`Emulador recusou as regras: ${rulesRes.status} ${await rulesRes.text()}`);

// Dados antes do build, como em produção: as páginas e as configurações
// em cache ('use cache') saem do build já com a loja preenchida.
await seed();
if (process.env.E2E_SKIP_BUILD !== '1') run('npx', ['next', 'build']);

// Porta ocupada = sobrou um servidor de outra rodada: testaria código velho.
if (
  await fetch(`http://localhost:${PORT}/`).then(
    () => true,
    () => false,
  )
) {
  console.error(`A porta ${PORT} já está em uso. Feche o servidor antigo e rode de novo.`);
  process.exit(1);
}

const mock = await startAbacatePayMock(4010);

// Grupo de processos próprio: no fim, derruba o npx E o next-server filho.
const server = spawn('npx', ['next', 'start', '-p', PORT], {
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...env, NODE_OPTIONS: `${env.NODE_OPTIONS ?? ''} --import ./e2e/mocks/preload.mjs`.trim() },
});
let serverLog = '';
server.stdout.on('data', d => {
  serverLog += d;
  process.env.E2E_SERVER_LOG && appendFileSync(process.env.E2E_SERVER_LOG, d);
});
server.stderr.on('data', d => {
  serverLog += d;
  process.env.E2E_SERVER_LOG && appendFileSync(process.env.E2E_SERVER_LOG, d);
});

let up = false;
for (let i = 0; i < 60 && !up; i++) {
  await new Promise(r => setTimeout(r, 1000));
  up = await fetch(`http://localhost:${PORT}/`, { headers: { 'x-mikma-edge': 'e2e-edge' } }).then(
    r => r.status === 200,
    () => false,
  );
}
let code = 1;
if (!up) {
  console.error('A loja não subiu:\n' + serverLog.slice(-3000));
} else {
  // E2E_ARGS: argumentos extras para o Playwright (ex.: "compra" roda só esse arquivo).
  const extraArgs = (process.env.E2E_ARGS ?? '').split(' ').filter(Boolean);
  if (process.env.E2E_PARTE) {
    const list = join(tmpdir(), `mikma-e2e-parte-${process.pid}.txt`);
    writeFileSync(list, testesDaParte(process.env.E2E_PARTE, env).join('\n'));
    extraArgs.push('--test-list', list);
  }
  // Assíncrono: o simulador da AbacatePay roda neste processo e precisa responder.
  const pw = spawn('npx', ['playwright', 'test', '-c', 'e2e/playwright.config.ts', ...extraArgs], {
    stdio: 'inherit',
    env,
  });
  code = await new Promise(resolve => pw.on('close', c => resolve(c ?? 1)));
  // Prerender parcial: se a página retomada não bate com o HTML estático, o
  // React desiste e renderiza no navegador. O site segue de pé, então nenhum
  // teste de tela pega; só o log do servidor mostra.
  const resumeErrors = serverLog.match(/Couldn't find all resumable slots[^\n]*/g) ?? [];
  if (resumeErrors.length) {
    console.error(
      `\n✘ ${resumeErrors.length} erro(s) de retomada do prerender parcial no servidor:\n${resumeErrors[0]}`,
    );
    code = code || 1;
  }
  if (code !== 0) console.error('\n── log do servidor (fim) ──\n' + serverLog.slice(-4000));
}
// E2E_KEEP=1: mantém a loja e os simuladores no ar para investigar (Ctrl+C sai).
if (process.env.E2E_KEEP === '1') {
  console.log(`Loja de teste no ar em http://localhost:${PORT} (Ctrl+C para sair)`);
  await new Promise(() => {});
}
try {
  process.kill(-server.pid, 'SIGTERM');
} catch {
  server.kill('SIGTERM');
}
mock.close();
process.exit(code);
