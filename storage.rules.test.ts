import { readFileSync } from 'fs';

import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { ref, uploadBytes, getBytes, deleteObject, list } from 'firebase/storage';
import { beforeAll, afterAll, describe, it } from 'vitest';

// Equipe entra com verificação em duas etapas (as regras exigem, ver
// hasSecondFactor em firestore.rules); aqui, código do app autenticador.
// TOTP aprovado: o id do fator usado está no claim mfaOk (src/lib/staff/staffTotp.ts).
const MFA = {
  mfaOk: ['f1'],
  firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: 'f1' },
} as const;
// TOTP cadastrado pelo SDK por quem tem só a senha: fora do claim.
const TOTP_FORA = {
  mfaOk: ['f1'],
  firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: 'intruso' },
} as const;

// Regras de storage.rules contra o emulador (npm run test:rules): fotos de
// produto são públicas para ler, mas só vendedor/admin envia e apaga, só
// imagem raster e até 8 MB. Fora de products/ nada passa.

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'mikma-rules-test',
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 },
  });
  // Foto já existente para os testes de leitura e exclusão.
  await testEnv.withSecurityRulesDisabled(async ctx => {
    await uploadBytes(ref(ctx.storage(), 'products/p1/foto.webp'), new Uint8Array([1, 2, 3]), {
      contentType: 'image/webp',
    });
    await uploadBytes(ref(ctx.storage(), 'email-attachments/e1/1_comprovante.pdf'), new Uint8Array([1, 2, 3]), {
      contentType: 'application/pdf',
    });
    await uploadBytes(ref(ctx.storage(), 'entregas-uber/o1/del_1-picture.jpg'), new Uint8Array([1, 2, 3]), {
      contentType: 'image/jpeg',
    });
    for (const p of ['returns/cliente/1.jpg', 'returns/cliente/2.jpg', 'returns/outro/2.jpg']) {
      await uploadBytes(ref(ctx.storage(), p), new Uint8Array([0xff, 0xd8, 0xff]), { contentType: 'image/jpeg' });
    }
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

const png = new Uint8Array([137, 80, 78, 71]);
const seller = () => testEnv.authenticatedContext('vendedor', { role: 'seller', ...MFA }).storage();
const admin = () => testEnv.authenticatedContext('admin', { role: 'admin', ...MFA }).storage();
const customer = () => testEnv.authenticatedContext('cliente', { role: 'customer' }).storage();
const anon = () => testEnv.unauthenticatedContext().storage();

describe('products/', () => {
  it('qualquer um lê foto de produto', async () => {
    await assertSucceeds(getBytes(ref(anon(), 'products/p1/foto.webp')));
  });

  it('vendedor e admin enviam imagem', async () => {
    await assertSucceeds(uploadBytes(ref(seller(), 'products/p2/a.webp'), png, { contentType: 'image/webp' }));
    await assertSucceeds(uploadBytes(ref(admin(), 'products/p2/b.jpg'), png, { contentType: 'image/jpeg' }));
  });

  it('equipe com app autenticador fora do claim mfaOk não envia', async () => {
    const intruso = testEnv.authenticatedContext('vendedor', { role: 'seller', ...TOTP_FORA }).storage();
    await assertFails(uploadBytes(ref(intruso, 'products/p2/e.webp'), png, { contentType: 'image/webp' }));
  });

  it('cliente e visitante não enviam', async () => {
    await assertFails(uploadBytes(ref(customer(), 'products/p2/c.webp'), png, { contentType: 'image/webp' }));
    await assertFails(uploadBytes(ref(anon(), 'products/p2/d.webp'), png, { contentType: 'image/webp' }));
  });

  it('só WebP e JPEG, os formatos que o painel gera', async () => {
    await assertFails(uploadBytes(ref(seller(), 'products/p2/x.png'), png, { contentType: 'image/png' }));
    await assertFails(uploadBytes(ref(seller(), 'products/p2/x.gif'), png, { contentType: 'image/gif' }));
  });

  it('SVG e outros tipos são recusados (SVG pode ter script)', async () => {
    await assertFails(uploadBytes(ref(seller(), 'products/p2/x.svg'), png, { contentType: 'image/svg+xml' }));
    await assertFails(uploadBytes(ref(seller(), 'products/p2/x.html'), png, { contentType: 'text/html' }));
  });

  it('arquivo de 5 MB ou mais é recusado', async () => {
    const big = new Uint8Array(5 * 1024 * 1024);
    await assertFails(uploadBytes(ref(seller(), 'products/p2/grande.webp'), big, { contentType: 'image/webp' }));
  });

  it('só vendedor/admin apaga', async () => {
    await assertFails(deleteObject(ref(customer(), 'products/p1/foto.webp')));
    await assertSucceeds(deleteObject(ref(seller(), 'products/p1/foto.webp')));
  });
});

describe('fora de products/', () => {
  it('ninguém lê nem grava, nem admin', async () => {
    await assertFails(uploadBytes(ref(admin(), 'outros/a.png'), png, { contentType: 'image/png' }));
    await assertFails(getBytes(ref(admin(), 'outros/a.png')));
    await assertFails(uploadBytes(ref(anon(), 'a.png'), png, { contentType: 'image/png' }));
  });
});

describe('returns/ (fotos da troca)', () => {
  const jpg = { contentType: 'image/jpeg' };
  it('o cliente lê na própria pasta', async () => {
    await assertSucceeds(getBytes(ref(customer(), 'returns/cliente/1.jpg')));
  });
  it('não lê na pasta de outro cliente', async () => {
    await assertFails(getBytes(ref(customer(), 'returns/outro/2.jpg')));
  });
  it('a equipe lê; visitante não', async () => {
    await assertSucceeds(getBytes(ref(seller(), 'returns/cliente/1.jpg')));
    await assertFails(getBytes(ref(anon(), 'returns/cliente/1.jpg')));
  });
  it('ninguém grava pelo navegador: só o servidor, que limita a quantidade', async () => {
    await assertFails(uploadBytes(ref(customer(), 'returns/cliente/3.jpg'), png, jpg));
    await assertFails(uploadBytes(ref(customer(), 'returns/cliente/1.jpg'), png, jpg));
    await assertFails(uploadBytes(ref(anon(), 'returns/x/1.jpg'), png, jpg));
    await assertFails(uploadBytes(ref(admin(), 'returns/cliente/4.jpg'), png, jpg));
  });
  it('cliente não apaga; a equipe apaga', async () => {
    await assertFails(deleteObject(ref(customer(), 'returns/cliente/2.jpg')));
    await assertSucceeds(deleteObject(ref(seller(), 'returns/cliente/2.jpg')));
  });
});

describe('entregas-uber/ (foto e assinatura da entrega Uber)', () => {
  it('a equipe lê; cliente e visitante não', async () => {
    await assertSucceeds(getBytes(ref(seller(), 'entregas-uber/o1/del_1-picture.jpg')));
    await assertFails(getBytes(ref(customer(), 'entregas-uber/o1/del_1-picture.jpg')));
    await assertFails(getBytes(ref(anon(), 'entregas-uber/o1/del_1-picture.jpg')));
  });
  it('ninguém grava nem apaga pelo navegador, nem a equipe', async () => {
    await assertFails(uploadBytes(ref(admin(), 'entregas-uber/o1/x.png'), png, { contentType: 'image/png' }));
    await assertFails(deleteObject(ref(admin(), 'entregas-uber/o1/del_1-picture.jpg')));
  });
});

describe('email-attachments/ (anexos que chegam no contato)', () => {
  it('a equipe lê; cliente e visitante não', async () => {
    await assertSucceeds(getBytes(ref(seller(), 'email-attachments/e1/1_comprovante.pdf')));
    await assertSucceeds(getBytes(ref(admin(), 'email-attachments/e1/1_comprovante.pdf')));
    await assertFails(getBytes(ref(customer(), 'email-attachments/e1/1_comprovante.pdf')));
    await assertFails(getBytes(ref(anon(), 'email-attachments/e1/1_comprovante.pdf')));
  });
  it('ninguém grava nem apaga pelo navegador, nem a equipe', async () => {
    await assertFails(uploadBytes(ref(admin(), 'email-attachments/e1/2.pdf'), png, { contentType: 'application/pdf' }));
    await assertFails(deleteObject(ref(admin(), 'email-attachments/e1/1_comprovante.pdf')));
  });
});

describe('products/: fotos de rascunho do catálogo (draft_*.webp)', () => {
  const draft = 'products/2026/12/draft_1765900000000_abc123.webp';

  it('a equipe envia o rascunho em WebP; cliente, visitante e equipe sem segunda etapa não', async () => {
    await assertSucceeds(uploadBytes(ref(seller(), draft), png, { contentType: 'image/webp' }));
    const semMfa = testEnv
      .authenticatedContext('vendedor', { role: 'seller', firebase: { sign_in_provider: 'password' } })
      .storage();
    await assertFails(uploadBytes(ref(semMfa, 'products/2026/12/draft_1_x.webp'), png, { contentType: 'image/webp' }));
    await assertFails(
      uploadBytes(ref(customer(), 'products/2026/12/draft_2_x.webp'), png, { contentType: 'image/webp' }),
    );
    await assertFails(uploadBytes(ref(anon(), 'products/2026/12/draft_3_x.webp'), png, { contentType: 'image/webp' }));
  });

  it('rascunho fora do formato ou grande demais é recusado', async () => {
    await assertFails(
      uploadBytes(ref(seller(), 'products/2026/12/draft_4_x.webp'), png, { contentType: 'image/svg+xml' }),
    );
    await assertFails(
      uploadBytes(ref(seller(), 'products/2026/12/draft_5_x.webp'), new Uint8Array(5 * 1024 * 1024), {
        contentType: 'image/webp',
      }),
    );
  });

  it('ninguém de fora lista a pasta (rascunho ainda não publicado); a equipe lista', async () => {
    await assertFails(list(ref(anon(), 'products/2026/12')));
    await assertFails(list(ref(customer(), 'products/2026/12')));
    await assertFails(list(ref(anon(), 'products/p1')));
    await assertSucceeds(list(ref(seller(), 'products/2026/12')));
  });

  it('cliente e visitante não apagam o rascunho; a equipe apaga', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await uploadBytes(ref(ctx.storage(), 'products/2026/12/draft_6_x.webp'), png, { contentType: 'image/webp' });
    });
    await assertFails(deleteObject(ref(customer(), 'products/2026/12/draft_6_x.webp')));
    await assertFails(deleteObject(ref(anon(), 'products/2026/12/draft_6_x.webp')));
    await assertSucceeds(deleteObject(ref(admin(), 'products/2026/12/draft_6_x.webp')));
  });
});
