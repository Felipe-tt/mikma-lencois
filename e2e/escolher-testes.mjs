#!/usr/bin/env node
/**
 * Quais testes ponta a ponta um PR precisa: recebe a lista de arquivos mudados
 * (um por linha) e devolve os argumentos do Playwright.
 *
 * Só as telas de conta mudaram: roda os testes que passam por elas. Qualquer
 * outro arquivo na lista: devolve vazio, que é rodar tudo. Na main roda sempre
 * tudo (ver deploy.yml).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TESTES_DA_CONTA = [
  'conta',
  'entrar',
  'lencol',
  'passkey',
  'aparelho-novo',
  'conta-mudada',
  'acessibilidade',
  'desempenho',
];

const SO_CONTA = [
  /^src\/app\/\(auth\)\//,
  /^public\/brand\/entrar\//,
  new RegExp(`^e2e/tests/(${TESTES_DA_CONTA.join('|')})\\.spec\\.ts$`),
];

export function escolherTestes(arquivos) {
  if (!arquivos.length) return '';
  if (!arquivos.every(a => SO_CONTA.some(r => r.test(a)))) return '';
  return TESTES_DA_CONTA.map(t => `/${t}.spec.ts`).join(' ');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log(escolherTestes(readFileSync(0, 'utf8').split('\n').filter(Boolean)));
}
