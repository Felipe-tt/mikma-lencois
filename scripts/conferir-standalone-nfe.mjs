// Confere se a cópia enxuta do servidor (.next/standalone, a que roda no
// App Hosting) leva tudo o que a nota fiscal lê do disco. O build só copia
// o que vê num require: o binário do libxmljs2, os schemas XSD da SEFAZ e
// o logo da DANFE ficavam de fora, e a emissão quebrava só em produção.
// Uso: depois de "NEXT_PRIVATE_STANDALONE=true npm run build".
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve('.next/standalone');
const mods = path.join(root, 'node_modules');
const errors = [];

if (!existsSync(mods)) {
  console.error(`Sem ${mods}: rode o build com NEXT_PRIVATE_STANDALONE=true antes.`);
  process.exit(1);
}

const require = createRequire(path.join(root, 'server.js'));
try {
  const xml = require('libxmljs2');
  xml.parseXml('<ok/>');
} catch (e) {
  errors.push(`libxmljs2 não carrega: ${e.message.split('\n')[0]}`);
}

const schemas = path.join(mods, '@nfewizard/shared/resources/schemas');
const xsd = existsSync(schemas) ? readdirSync(schemas).filter(f => f.endsWith('.xsd')).length : 0;
if (xsd < 100) errors.push(`só ${xsd} schemas XSD em ${schemas}`);

try {
  await import(pathToFileURL(path.join(mods, 'nfewizard-io/dist/index.mjs')).href);
} catch (e) {
  errors.push(`nfewizard-io não carrega: ${e.message.split('\n')[0]}`);
}

// A DANFE (src/lib/nfe/danfe.ts) desenha com o pdfkit e lê o logo do disco.
try {
  const PDFDocument = require('pdfkit');
  new PDFDocument().font('Helvetica-Bold').end();
} catch (e) {
  errors.push(`pdfkit não carrega: ${e.message.split('\n')[0]}`);
}
if (!existsSync(path.join(root, 'src/lib/nfe/assets/logo-danfe.png'))) errors.push('falta o logo da DANFE');
// Uma pasta public na cópia enxuta faz o App Hosting pular a cópia da
// public de verdade: as imagens do site (fachada, logos) somem em produção.
if (existsSync(path.join(root, 'public'))) {
  errors.push('.next/standalone/public existe: o App Hosting não copiaria as imagens do site');
}

if (errors.length) {
  console.error('A nota fiscal quebraria em produção:\n- ' + errors.join('\n- '));
  process.exit(1);
}
console.log(
  `Nota fiscal no standalone: libxmljs2 ok, ${xsd} schemas, nfewizard-io e pdfkit carregam, logo da DANFE presente.`,
);
