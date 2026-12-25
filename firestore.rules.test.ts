import { readFileSync } from 'fs';

import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  deleteField,
  doc,
  collection,
  query,
  where,
  documentId,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';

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

// Testa as regras publicadas em firestore.rules contra o emulador local.
// Precisa do emulador rodando: `npm run test:rules` (sobe o emulador,
// roda este arquivo, derruba o emulador). Rodar `npm test` sozinho NÃO
// executa este arquivo (vitest.config.ts só inclui src/**/*.test.ts).
//
// Objetivo destes testes: travar as propriedades de segurança que mais
// importam (deny-by-default, sem auto-promoção de role, isolamento entre
// usuários) num teste automatizado, pra uma mudança futura na regra não
// abrir uma brecha silenciosa sem que o CI acuse.

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'mikma-rules-test',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('users/{uid}', () => {
  it('dono lê o próprio documento', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/buyer1'), { name: 'Ana', role: 'buyer' });
    });
    await assertSucceeds(getDoc(doc(buyer.firestore(), 'users/buyer1')));
  });

  it('outro comprador não lê o documento alheio', async () => {
    const other = testEnv.authenticatedContext('buyer2', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/buyer1'), { name: 'Ana', role: 'buyer' });
    });
    await assertFails(getDoc(doc(other.firestore(), 'users/buyer1')));
  });

  it('seller lê o documento de um comprador (precisa pra ver pedido)', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/buyer1'), { name: 'Ana', role: 'buyer' });
    });
    await assertSucceeds(getDoc(doc(seller.firestore(), 'users/buyer1')));
  });

  it('ninguém lista a coleção de clientes inteira (CPF e endereço de todos)', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertFails(getDocs(collection(seller.firestore(), 'users')));
    await assertFails(getDocs(collection(admin.firestore(), 'users')));
  });

  it('CRÍTICO: comprador não consegue se auto-promover a admin', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/buyer1'), { name: 'Ana', role: 'buyer' });
    });
    await assertFails(updateDoc(doc(buyer.firestore(), 'users/buyer1'), { role: 'admin', ...MFA }));
  });

  it('comprador consegue atualizar o próprio endereço (sem mexer em role)', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/buyer1'), { name: 'Ana', role: 'buyer' });
    });
    await assertSucceeds(updateDoc(doc(buyer.firestore(), 'users/buyer1'), { address: 'Rua X, 123' }));
  });

  it('admin consegue promover outro usuário', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/buyer1'), { name: 'Ana', role: 'buyer' });
    });
    await assertSucceeds(updateDoc(doc(admin.firestore(), 'users/buyer1'), { role: 'seller', ...MFA }));
  });
});

describe('orders/{orderId}', () => {
  it('dono do pedido consegue ler', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'paid' });
    });
    await assertSucceeds(getDoc(doc(buyer.firestore(), 'orders/order1')));
  });

  it('CRÍTICO: outro comprador não lê pedido alheio', async () => {
    const other = testEnv.authenticatedContext('buyer2', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'paid' });
    });
    await assertFails(getDoc(doc(other.firestore(), 'orders/order1')));
  });

  it('CRÍTICO: cliente não consegue criar pedido direto pelo client SDK', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(setDoc(doc(buyer.firestore(), 'orders/order2'), { userId: 'buyer1', status: 'pending' }));
  });

  it('seller só apaga pedido cancelado, não um pedido pago', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'paid' });
    });
    await assertFails(deleteDoc(doc(seller.firestore(), 'orders/order1')));
  });
});

describe('orders/{orderId}/interno/custos', () => {
  const custos = 'orders/order1/interno/custos';
  async function seedOrder(withOrder = true) {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      if (withOrder) await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'delivered' });
      await setDoc(doc(ctx.firestore(), custos), {
        realPriceCents: 2500,
        shippingCostCents: 2300,
        confirmedManuallyBy: 'seller1',
        timeline: [{ status: 'cancelled', at: '2026-12-17T10:00:00Z', note: 'Estorno de R$ 10,00 feito por Ana' }],
      });
    });
  }

  it('CRÍTICO: o dono do pedido não lê os custos internos nem as notas da equipe', async () => {
    await seedOrder();
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertSucceeds(getDoc(doc(buyer.firestore(), 'orders/order1')));
    await assertFails(getDoc(doc(buyer.firestore(), custos)));
    await assertFails(getDocs(collection(buyer.firestore(), 'orders/order1/interno')));
  });

  it('equipe lê, mas ninguém grava pelo client SDK', async () => {
    await seedOrder();
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertSucceeds(getDoc(doc(seller.firestore(), custos)));
    await assertFails(setDoc(doc(seller.firestore(), custos), { realPriceCents: 0 }));
    await assertFails(updateDoc(doc(admin.firestore(), custos), { shippingCostCents: 0 }));
    await assertFails(setDoc(doc(admin.firestore(), 'orders/order9/interno/custos'), { realPriceCents: 1 }));
  });

  it('equipe só apaga os custos depois do pedido', async () => {
    await seedOrder();
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(deleteDoc(doc(seller.firestore(), custos)));
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await deleteDoc(doc(ctx.firestore(), 'orders/order1'));
    });
    await assertFails(deleteDoc(doc(buyer.firestore(), custos)));
    await assertSucceeds(deleteDoc(doc(seller.firestore(), custos)));
  });
});

describe('products/{productId}', () => {
  it('produto à venda: leitura pública, sem precisar de login', async () => {
    const anon = testEnv.unauthenticatedContext();
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), { name: 'Lençol', active: true });
    });
    await assertSucceeds(getDoc(doc(anon.firestore(), 'products/p1')));
  });

  it('CRÍTICO: comprador não consegue editar produto/preço', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), { name: 'Lençol', price: 10000 });
    });
    await assertFails(updateDoc(doc(buyer.firestore(), 'products/p1'), { price: 1 }));
  });

  it('seller consegue editar produto', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), { name: 'Lençol', price: 10000 });
    });
    await assertSucceeds(updateDoc(doc(seller.firestore(), 'products/p1'), { price: 9000 }));
  });

  it('CRÍTICO: produto inativo (fora do catálogo) só a equipe lê', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/off'), { name: 'Escondido', active: false });
      await setDoc(doc(ctx.firestore(), 'products/semCampo'), { name: 'Sem active' });
    });
    const anon = testEnv.unauthenticatedContext().firestore();
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore();
    const semMfa = testEnv.authenticatedContext('seller2', { role: 'seller' }).firestore();
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore();
    for (const db of [anon, buyer, semMfa]) {
      await assertFails(getDoc(doc(db, 'products/off')));
      await assertFails(getDoc(doc(db, 'products/semCampo')));
    }
    await assertSucceeds(getDoc(doc(seller, 'products/off')));
    await assertSucceeds(getDoc(doc(seller, 'products/semCampo')));
  });

  it('consulta de fora só com active == true', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), { name: 'Lençol', active: true });
      await setDoc(doc(ctx.firestore(), 'products/off'), { name: 'Escondido', active: false });
    });
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDocs(collection(anon, 'products')));
    const snap = await assertSucceeds(getDocs(query(collection(anon, 'products'), where('active', '==', true))));
    expect(snap.docs.map(d => d.id)).toEqual(['p1']);
    // Por id com `in`, a consulta é recusada inteira se um deles estiver
    // fora do catálogo: carrinho e checkout leem um a um (lib/catalog/shopProducts.client).
    await assertFails(
      getDocs(
        query(collection(anon, 'products'), where(documentId(), 'in', ['p1', 'off']), where('active', '==', true)),
      ),
    );
    await assertSucceeds(getDoc(doc(anon, 'products/p1')));
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore();
    await assertSucceeds(getDocs(collection(seller, 'products')));
  });

  it('CRÍTICO: preço da loja física (interno/loja) só a equipe lê e grava', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), { name: 'Lençol', active: true });
      await setDoc(doc(ctx.firestore(), 'products/p1/interno/loja'), { storePrice: 9000 });
    });
    const anon = testEnv.unauthenticatedContext().firestore();
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore();
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore();
    for (const db of [anon, buyer]) {
      await assertFails(getDoc(doc(db, 'products/p1/interno/loja')));
      await assertFails(setDoc(doc(db, 'products/p1/interno/loja'), { storePrice: 1 }));
    }
    await assertSucceeds(getDoc(doc(seller, 'products/p1/interno/loja')));
    await assertSucceeds(
      setDoc(
        doc(seller, 'products/p1/interno/loja'),
        { storePrice: 9500, updatedAt: serverTimestamp() },
        { merge: true },
      ),
    );
    await assertSucceeds(setDoc(doc(seller, 'products/p2/interno/loja'), { storePrice: 100 }));
    // Só o preço, inteiro e positivo; nenhum outro documento nem campo.
    await assertFails(setDoc(doc(seller, 'products/p1/interno/loja'), { storePrice: 0 }, { merge: true }));
    await assertFails(setDoc(doc(seller, 'products/p1/interno/loja'), { storePrice: 10.5 }, { merge: true }));
    await assertFails(setDoc(doc(seller, 'products/p1/interno/loja'), { custo: 1 }, { merge: true }));
    await assertFails(setDoc(doc(seller, 'products/p1/interno/outro'), { storePrice: 100 }));
  });

  it('CRÍTICO: equipe não grava preço do site zero, negativo ou quebrado', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), { name: 'Lençol', active: true, price: 10000 });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore();
    for (const price of [0, -100, 99.5, '100', null]) {
      await assertFails(updateDoc(doc(seller, 'products/p1'), { price }));
      await assertFails(setDoc(doc(seller, 'products/n1'), { name: 'Novo', active: true, price }));
    }
    await assertFails(setDoc(doc(seller, 'products/n1'), { name: 'Novo', active: true }));
    await assertSucceeds(updateDoc(doc(seller, 'products/p1'), { price: 12990 }));
    await assertSucceeds(updateDoc(doc(seller, 'products/p1'), { active: false }));
    await assertSucceeds(setDoc(doc(seller, 'products/n1'), { name: 'Novo', active: true, price: 5990 }));
  });

  it('preço da loja não volta para o produto público (painel antigo aberto)', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/antigo'), { name: 'Lençol', active: true, storePrice: 9000 });
      await setDoc(doc(ctx.firestore(), 'products/novo'), { name: 'Lençol', active: true });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore();
    await assertFails(setDoc(doc(seller, 'products/p9'), { name: 'Novo', active: true, price: 100, storePrice: 100 }));
    await assertFails(updateDoc(doc(seller, 'products/novo'), { storePrice: 100 }));
    await assertFails(updateDoc(doc(seller, 'products/antigo'), { storePrice: 100 }));
    // Produto ainda não migrado: muda o resto, e pode tirar o campo.
    await assertSucceeds(updateDoc(doc(seller, 'products/antigo'), { active: false }));
    await assertSucceeds(updateDoc(doc(seller, 'products/antigo'), { storePrice: deleteField(), price: 9500 }));
    await assertSucceeds(setDoc(doc(seller, 'products/p9'), { name: 'Novo', active: true, price: 100 }));
  });
});

describe('team/{uid} e pushTokens/{id} — acesso exclusivo Admin SDK', () => {
  it('CRÍTICO: nem admin autenticado lê /team pelo client SDK', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'team/admin1'), { role: 'admin', ...MFA });
    });
    await assertFails(getDoc(doc(admin.firestore(), 'team/admin1')));
  });

  it('CRÍTICO: ninguém lê pushTokens pelo client SDK', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'pushTokens/tok1'), { uid: 'admin1' });
    });
    await assertFails(getDoc(doc(admin.firestore(), 'pushTokens/tok1')));
  });
});

describe('nfePrivado/{id}: e-mail da contabilidade e hash do link', () => {
  it('CRÍTICO: nem admin lê nem grava pelo client SDK', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'nfePrivado/contabilidade'), { email: 'fiscal@contab.com.br', tokenHash: 'x' });
    });
    await assertFails(getDoc(doc(admin.firestore(), 'nfePrivado/contabilidade')));
    await assertFails(setDoc(doc(admin.firestore(), 'nfePrivado/contabilidade'), { email: 'outro@x.com' }));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'nfePrivado/contabilidade')));
  });
});

describe('savedCards/{id}', () => {
  it('CRÍTICO: nem o dono lê ou grava o cartão salvo pelo client SDK (o cardToken cobra sem 3DS)', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'savedCards/sc_1'), {
        uid: 'buyer1',
        env: 'live',
        tokenEnc: 'enc1:x',
        brand: 'VISA',
        lastFour: '4242',
      });
    });
    await assertFails(getDoc(doc(buyer.firestore(), 'savedCards/sc_1')));
    await assertFails(getDocs(collection(buyer.firestore(), 'savedCards')));
    await assertFails(getDoc(doc(admin.firestore(), 'savedCards/sc_1')));
    await assertFails(setDoc(doc(buyer.firestore(), 'savedCards/sc_2'), { uid: 'buyer1', tokenEnc: 'x' }));
    // Nem liberar um endereço, soltar a trava de cobrança ou apagar por fora da API.
    await assertFails(
      updateDoc(doc(buyer.firestore(), 'savedCards/sc_1'), { addressTags: ['x'], chargingUntil: null }),
    );
    await assertFails(deleteDoc(doc(buyer.firestore(), 'savedCards/sc_1')));
  });
});

describe('deny-by-default: coleção não listada em nenhuma regra', () => {
  it('CRÍTICO: qualquer coleção desconhecida é bloqueada mesmo pra admin', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertFails(setDoc(doc(admin.firestore(), 'algumaColecaoNovaNaoMapeada/doc1'), { x: 1 }));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Correções da auditoria de segurança
// ─────────────────────────────────────────────────────────────────────────────

const seedUser = (extra: Record<string, unknown> = {}) =>
  testEnv.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'users/buyer1'), {
      uid: 'buyer1',
      name: 'Ana',
      role: 'buyer',
      emailVerified: true,
      ...extra,
    });
  });

describe('users/{uid}: whitelist de campos graváveis pelo próprio usuário', () => {
  it('CRÍTICO: comprador não grava campos do servidor (emailVerified, lgpdConsent, uid, email)', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await seedUser();
    const ref = doc(buyer.firestore(), 'users/buyer1');
    await assertFails(updateDoc(ref, { emailVerified: false }));
    await assertFails(updateDoc(ref, { lgpdConsent: { version: 'x' } }));
    await assertFails(updateDoc(ref, { email: 'outro@x.com' }));
    await assertFails(updateDoc(ref, { uid: 'buyer2' }));
  });

  it('comprador atualiza nome e endereço (mapa), como o checkout faz', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await seedUser();
    await assertSucceeds(
      setDoc(
        doc(buyer.firestore(), 'users/buyer1'),
        {
          name: 'Ana Souza',
          address: { cep: '89010000', street: 'Rua X', number: '1' },
        },
        { merge: true },
      ),
    );
  });

  it('CPF e telefone só pelo servidor (criptografados): o cliente não grava', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await seedUser();
    for (const field of ['cpf', 'phone', 'cpfEnc', 'phoneEnc', 'cpfHash']) {
      await assertFails(setDoc(doc(buyer.firestore(), 'users/buyer1'), { [field]: '12345678901' }, { merge: true }));
    }
  });

  it('nome com < ou > é recusado (higiene contra injeção)', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await seedUser();
    await assertFails(updateDoc(doc(buyer.firestore(), 'users/buyer1'), { name: '<b>Ana</b>' }));
    await assertFails(updateDoc(doc(buyer.firestore(), 'users/buyer1'), { name: 'a'.repeat(101) }));
  });

  it('um update que não toca no nome passa mesmo se o nome legado tiver < (não trava o usuário)', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await seedUser({ name: '<legado>' });
    await assertSucceeds(
      updateDoc(doc(buyer.firestore(), 'users/buyer1'), { address: { cep: '89010000', street: 'Rua X', number: '1' } }),
    );
  });

  it('preferências do painel (staffPrefs) continuam graváveis', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/seller1'), { uid: 'seller1', role: 'seller' });
    });
    await assertSucceeds(
      setDoc(doc(seller.firestore(), 'users/seller1'), { 'staffPrefs.lastSize': 'Queen' }, { merge: true }),
    );
    // Ordem do menu lateral (segurar e arrastar).
    await assertSucceeds(
      setDoc(
        doc(seller.firestore(), 'users/seller1'),
        { 'staffPrefs.navOrder': ['/painel/pedidos', '/painel'] },
        { merge: true },
      ),
    );
  });

  it('staffPrefs: só chaves conhecidas, texto curto e listas curtas', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await seedUser();
    const ref = doc(buyer.firestore(), 'users/buyer1');
    await assertFails(setDoc(ref, { 'staffPrefs.lastSize': 'x'.repeat(81) }, { merge: true }));
    await assertFails(setDoc(ref, { 'staffPrefs.lastSize': ['Queen'] }, { merge: true }));
    await assertFails(
      setDoc(ref, { 'staffPrefs.navOrder': Array.from({ length: 41 }, (_, i) => `/p${i}`) }, { merge: true }),
    );
    await assertFails(setDoc(ref, { 'staffPrefs.navOrder': 'x'.repeat(50_000) }, { merge: true }));
    await assertFails(setDoc(ref, { staffPrefs: { lixo: 'x'.repeat(50_000) } }, { merge: true }));
    await assertFails(setDoc(ref, { staffPrefs: { lastSize: 'x'.repeat(81) } }, { merge: true }));
    await assertSucceeds(setDoc(ref, { staffPrefs: { lastSize: 'Queen', lastFabrics: ['Percal'] } }, { merge: true }));
    await assertSucceeds(setDoc(ref, { 'staffPrefs.lastFabrics': ['Percal', 'Malha'] }, { merge: true }));
    await assertSucceeds(setDoc(ref, { 'staffPrefs.lastYarnCount': '200 fios' }, { merge: true }));
  });

  it('create: dono cria o próprio documento só com campos da whitelist', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertSucceeds(setDoc(doc(buyer.firestore(), 'users/buyer1'), { name: 'Ana' }));
  });

  it('CRÍTICO: create com role/admin ou em documento de outro usuário é recusado', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(setDoc(doc(buyer.firestore(), 'users/buyer1'), { name: 'Ana', role: 'admin' }));
    await assertFails(setDoc(doc(buyer.firestore(), 'users/buyer2'), { name: 'Ana' }));
  });
});

describe('orders/{orderId}: sem update pelo client SDK', () => {
  it('CRÍTICO: nem seller nem admin reescrevem pedido direto (ex.: marcar como pago)', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'pending_payment' });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertFails(updateDoc(doc(seller.firestore(), 'orders/order1'), { status: 'paid' }));
    await assertFails(updateDoc(doc(admin.firestore(), 'orders/order1'), { status: 'paid' }));
  });

  it('comprador também não altera o próprio pedido', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'pending_payment' });
    });
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(updateDoc(doc(buyer.firestore(), 'orders/order1'), { status: 'paid' }));
  });

  it('seller ainda apaga pedido cancelado (fluxo do painel)', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'cancelled' });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(deleteDoc(doc(seller.firestore(), 'orders/order1')));
  });

  it('seller não apaga pedido cancelado que já foi pago', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), {
        userId: 'buyer1',
        status: 'cancelled',
        payment: { method: 'pix', paidAt: new Date() },
      });
      await setDoc(doc(ctx.firestore(), 'orders/order2'), {
        userId: 'buyer1',
        status: 'cancelled',
        payment: { method: 'card', lateCaptureTxId: 'tx1' },
      });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertFails(deleteDoc(doc(seller.firestore(), 'orders/order1')));
    await assertFails(deleteDoc(doc(seller.firestore(), 'orders/order2')));
  });

  it('seller não apaga pedido ativo nem entregue', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), { userId: 'buyer1', status: 'paid' });
      await setDoc(doc(ctx.firestore(), 'orders/order2'), { userId: 'buyer1', status: 'delivered' });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertFails(deleteDoc(doc(seller.firestore(), 'orders/order1')));
    await assertFails(deleteDoc(doc(seller.firestore(), 'orders/order2')));
  });

  it('admin apaga direto só o que não tem nada a desfazer; ativo passa pela API', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/order1'), {
        userId: 'buyer1',
        status: 'cancelled',
        payment: { method: 'pix', paidAt: new Date() },
      });
      await setDoc(doc(ctx.firestore(), 'orders/order2'), { userId: 'buyer1', status: 'delivered' });
      await setDoc(doc(ctx.firestore(), 'orders/order3'), { userId: 'buyer1', status: 'preparing' });
    });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertSucceeds(deleteDoc(doc(admin.firestore(), 'orders/order1')));
    await assertSucceeds(deleteDoc(doc(admin.firestore(), 'orders/order2')));
    await assertFails(deleteDoc(doc(admin.firestore(), 'orders/order3')));
  });
});

describe('coupons/{code}: só a equipe lê', () => {
  const seed = () =>
    testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'coupons/VIP50'), { code: 'VIP50', type: 'percent', value: 50, active: true });
    });

  it('CRÍTICO: cliente logado não lê nem lista cupons', async () => {
    await seed();
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(getDoc(doc(buyer.firestore(), 'coupons/VIP50')));
    await assertFails(getDocs(collection(buyer.firestore(), 'coupons')));
  });

  it('visitante anônimo também não', async () => {
    await seed();
    const anon = testEnv.unauthenticatedContext();
    await assertFails(getDocs(collection(anon.firestore(), 'coupons')));
  });

  it('seller lê e lista (painel de cupons)', async () => {
    await seed();
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(getDocs(collection(seller.firestore(), 'coupons')));
  });
});

describe('orderRisk/{orderId}: avaliação de golpe só a equipe lê', () => {
  const seed = () =>
    testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/o1'), { userId: 'buyer1', status: 'paid', risk: { hold: true } });
      await setDoc(doc(ctx.firestore(), 'orderRisk/o1'), {
        level: 'alto',
        hold: true,
        signals: [{ reason: 'Mesmo CPF em 3 contas', relatedOrderIds: ['o2'] }],
      });
    });

  it('CRÍTICO: o dono do pedido não lê a avaliação do próprio pedido', async () => {
    await seed();
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertSucceeds(getDoc(doc(buyer.firestore(), 'orders/o1')));
    await assertFails(getDoc(doc(buyer.firestore(), 'orderRisk/o1')));
    await assertFails(getDocs(collection(buyer.firestore(), 'orderRisk')));
  });

  it('a equipe lê, mas ninguém grava pelo app', async () => {
    await seed();
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(getDoc(doc(seller.firestore(), 'orderRisk/o1')));
    await assertFails(setDoc(doc(seller.firestore(), 'orderRisk/o1'), { hold: false }));
  });
});

describe('reservaCliente/{id}: trava do teto de peças reservadas', () => {
  it('CRÍTICO: nem o dono nem a equipe leem, criam ou apagam a trava pelo client SDK', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'reservaCliente/buyer1'), {
        at: serverTimestamp(),
        expireAt: Timestamp.fromMillis(Date.now() + 60_000),
      });
    });
    await assertFails(getDoc(doc(buyer.firestore(), 'reservaCliente/buyer1')));
    await assertFails(getDocs(collection(buyer.firestore(), 'reservaCliente')));
    await assertFails(getDoc(doc(admin.firestore(), 'reservaCliente/buyer1')));
    await assertFails(setDoc(doc(buyer.firestore(), 'reservaCliente/cpf_abc'), { at: serverTimestamp() }));
    await assertFails(
      updateDoc(doc(buyer.firestore(), 'reservaCliente/buyer1'), { expireAt: Timestamp.fromMillis(0) }),
    );
    await assertFails(deleteDoc(doc(buyer.firestore(), 'reservaCliente/buyer1')));
  });
});

describe('cpfDono/{cpfHash}: dono do CPF só pelo servidor', () => {
  it('CRÍTICO: nem a dona, nem outra conta, nem a equipe leem, listam ou gravam o índice', async () => {
    const dona = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    const outra = testEnv.authenticatedContext('buyer2', { role: 'buyer' });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'cpfDono/hashDaDona'), { uid: 'buyer1', at: '2026-12-01T00:00:00.000Z' });
    });
    await assertFails(getDoc(doc(dona.firestore(), 'cpfDono/hashDaDona')));
    await assertFails(getDoc(doc(outra.firestore(), 'cpfDono/hashDaDona')));
    // Nem saber se um CPF qualquer tem dona (documento inexistente).
    await assertFails(getDoc(doc(outra.firestore(), 'cpfDono/outroHash')));
    await assertFails(getDocs(collection(outra.firestore(), 'cpfDono')));
    await assertFails(getDoc(doc(admin.firestore(), 'cpfDono/hashDaDona')));
    await assertFails(setDoc(doc(outra.firestore(), 'cpfDono/hashDaDona'), { uid: 'buyer2' }));
    await assertFails(setDoc(doc(outra.firestore(), 'cpfDono/novoHash'), { uid: 'buyer2' }));
    await assertFails(updateDoc(doc(outra.firestore(), 'cpfDono/hashDaDona'), { uid: 'buyer2' }));
    await assertFails(deleteDoc(doc(dona.firestore(), 'cpfDono/hashDaDona')));
  });
});

describe('settings/store: parâmetros de dinheiro e sandbox só o admin altera', () => {
  const seed = () =>
    testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'settings/store'), {
        storeName: 'Mikma',
        pixDiscountPct: 10,
        abacatePaySandboxMode: false,
        uberDirectSandboxMode: false,
        freeShippingThresholdCents: 0,
        creditMinOrderCents: 0,
      });
    });

  it('leitura continua pública', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'settings/store')));
  });

  it('seller edita configuração comum (merge sem mudar os campos sensíveis)', async () => {
    await seed();
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(
      setDoc(
        doc(seller.firestore(), 'settings/store'),
        { storeName: 'Mikma Lençóis', pixDiscountPct: 10, abacatePaySandboxMode: false },
        { merge: true },
      ),
    );
  });

  it('CRÍTICO: seller não muda desconto PIX, frete grátis, cartão nem modos sandbox', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    await assertFails(updateDoc(ref, { pixDiscountPct: 99 }));
    await assertFails(updateDoc(ref, { abacatePaySandboxMode: true }));
    await assertFails(updateDoc(ref, { uberDirectSandboxMode: true }));
    await assertFails(updateDoc(ref, { freeShippingThresholdCents: 1 }));
    await assertFails(updateDoc(ref, { creditMinOrderCents: 100 }));
  });

  it('CRÍTICO: seller não muda a margem da Uber, nem a fixa nem a percentual', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    await assertFails(updateDoc(ref, { uberOverspendMarginCents: 100000 }));
    // A maior das duas vale no despacho: 1000% liberava qualquer custo sem confirmar.
    await assertFails(updateDoc(ref, { uberOverspendMarginPct: 1000 }));
  });

  it('CRÍTICO: seller não muda nada da nota fiscal', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    await assertFails(updateDoc(ref, { nfeAutoEmit: true }));
    await assertFails(updateDoc(ref, { nfeEnvironment: 'producao' }));
    await assertFails(updateDoc(ref, { nfeCsosn: '101' }));
    await assertFails(updateDoc(ref, { nfeCnpj: '00000000000000' }));
    await assertFails(updateDoc(ref, { nfeDevCsosn: '102' }));
    await assertFails(updateDoc(ref, { nfePCBSSN: '0' }));
    await assertFails(updateDoc(ref, { nfeRtcInicio: '2030-01-01' }));
  });

  it('CRÍTICO: seller só grava os campos da lista; campo novo ou fora dela é recusado', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    // Campo que ainda não existe (ex.: um parâmetro de dinheiro futuro).
    await assertFails(updateDoc(ref, { cashbackPct: 50 }));
    await assertFails(setDoc(ref, { storeName: 'Mikma', cashbackPct: 50 }, { merge: true }));
    // Taxas da AbacatePay, certificado da nota e campos sem tela no painel.
    await assertFails(updateDoc(ref, { abacateFeeCardPct3x: 0 }));
    await assertFails(updateDoc(ref, { abacateFeeCheckedAt: '2030-01-01' }));
    await assertFails(updateDoc(ref, { nfeCertificado: { validTo: '2099-01-01' } }));
    await assertFails(updateDoc(ref, { heroSubtitle: 'x' }));
    await assertFails(updateDoc(ref, { foundedYear: '1900' }));
    // Teto de peças reservadas por cliente: só o admin muda.
    await assertFails(updateDoc(ref, { maxReservedUnitsPerCustomer: 2000 }));
    // Um campo fora junto com um permitido derruba a gravação inteira.
    await assertFails(updateDoc(ref, { storeName: 'Mikma Lençóis', freeShippingMaxLossCents: 0 }));
  });

  it('seller salva tudo o que a tela dele edita, de uma vez', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    await assertSucceeds(
      updateDoc(ref, {
        storeName: 'Mikma Lençóis',
        storeSlogan: 's',
        storeCity: 'Blumenau',
        storeState: 'SC',
        storeAddress: 'Rua',
        storeNumber: '1',
        storeComplement: '',
        storeNeighborhood: 'Centro',
        storeCep: '89010100',
        storePhone: '47999990000',
        storeEmail: 'a@b.co',
        storeCnpj: '05.338.341/0001-95',
        productOrigin: 'Brasil',
        instagramUrl: 'https://instagram.com/m',
        googleBusinessUrl: '',
        googleReviewUrl: '',
        whatsappUrl: 'https://wa.me/5547999990000',
        topbarText: 't',
        heroLine1: 'a',
        heroLine2: 'b',
        heroLine3: 'c',
        heroTrust1: '1',
        heroTrust2: '2',
        heroTrust3: '3',
        heroTrust4: '4',
        ctaSloganLine1: 'a',
        ctaSloganLine2: 'b',
        ctaBtn1: 'a',
        ctaBtn2: 'b',
        featuredTitle: 'f',
        aboutPara1: 'a',
        aboutPara2: 'b',
        aboutPara3: 'c',
        aboutHeroLine1: 'a',
        aboutHeroLine2: 'b',
        aboutStat1Label: 'a',
        aboutStat1Value: 'b',
        aboutStat2Label: 'a',
        aboutStat2Value: 'b',
        aboutStat3Label: 'a',
        aboutStat3Value: 'b',
        aboutWhatsappLabel: 'w',
        aboutTimelineTitle: 't',
        aboutTimeline: '[]',
        sizeGuideRows: '[]',
        sizeGuideColumns: '[]',
        sizeGuideNote: 'n',
        productTrust1: 'a',
        productTrust2: 'b',
        productTrust3: 'c',
        sitePriceMarkupPct: 5,
        sitePriceRounding: '90',
        abacateFeeNotice: '',
        lowStockThreshold: 2,
        defaultItemWeightKg: 1,
        defaultWeightsBySize: { casal: 1.1 },
        originLat: -26.9,
        originLng: -49.1,
        originCep: '89042300',
        localDeliveryRadiusKm: 8,
        handlingDays: 1,
        dispatchCutoffTime: '16:00',
        uberPinEnabled: true,
        uberPinMinCents: 20000,
        uberPictureRequired: true,
        uberSignatureRequired: false,
        uberUndeliverableAction: 'return',
        businessHours: '{}',
        businessHoursTimezone: 'America/Sao_Paulo',
        holidayHours: '',
        christmasMode: true,
        salesPaused: false,
        salesPausedMessage: '',
        salesPausedUntil: '',
      }),
    );
  });

  it('seller grava o doc inteiro de volta (Pesos padrão) sem mexer no que é do admin', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    const atual = (await getDoc(ref)).data() ?? {};
    await assertSucceeds(setDoc(ref, { ...atual, defaultWeightsBySize: { casal: 1.2 } }, { merge: true }));
  });

  it('CRÍTICO: seller não muda a taxa do PIX que vai junto na devolução', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    // Somada ao PIX da devolução: um valor alto mandava dinheiro a mais ao cliente.
    await assertFails(updateDoc(ref, { abacatePixFeeCents: 999999 }));
  });

  it('admin altera tudo, inclusive os campos sensíveis', async () => {
    await seed();
    const ref = doc(testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA }).firestore(), 'settings/store');
    await assertSucceeds(updateDoc(ref, { pixDiscountPct: 12, abacatePaySandboxMode: true }));
    await assertSucceeds(updateDoc(ref, { nfeAutoEmit: true, nfeEnvironment: 'producao' }));
    await assertSucceeds(updateDoc(ref, { maxReservedUnitsPerCustomer: 12 }));
  });

  it('CRÍTICO: tokens da nota fiscal (secureConfig) ninguém lê pelo app', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertFails(getDoc(doc(admin.firestore(), 'secureConfig/nfe')));
    await assertFails(setDoc(doc(admin.firestore(), 'secureConfig/nfe'), { producao: 'x' }));
  });

  it('CRÍTICO: passkeys e desafios WebAuthn ninguém lê nem grava pelo app', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    const owner = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(getDoc(doc(owner.firestore(), 'passkeys/cred1')));
    await assertFails(setDoc(doc(owner.firestore(), 'passkeys/cred1'), { uid: 'buyer1', publicKey: 'x', counter: 0 }));
    await assertFails(getDoc(doc(admin.firestore(), 'passkeys/cred1')));
    await assertFails(setDoc(doc(owner.firestore(), 'webauthnChallenges/c1'), { challenge: 'x', kind: 'login' }));
  });

  it('CRÍTICO: nota do Google só o workflow grava, nem o admin edita', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'settings/googleRating'), { rating: 4.8, userRatingCount: 10 });
    });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'settings/googleRating')));
    await assertFails(updateDoc(doc(admin.firestore(), 'settings/googleRating'), { rating: 5 }));
    await assertFails(updateDoc(doc(seller.firestore(), 'settings/googleRating'), { rating: 5 }));
    await assertFails(deleteDoc(doc(admin.firestore(), 'settings/googleRating')));
    await assertFails(setDoc(doc(admin.firestore(), 'settings/googleRating'), { rating: 5, userRatingCount: 999 }));
  });

  it('comprador não escreve configurações', async () => {
    await seed();
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(updateDoc(doc(buyer.firestore(), 'settings/store'), { storeName: 'x' }));
  });

  it('CRÍTICO: links da loja só https e só o domínio esperado (seller e admin)', async () => {
    await seed();
    for (const ctx of [
      testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }),
      testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA }),
    ]) {
      const ref = doc(ctx.firestore(), 'settings/store');
      for (const bad of [
        'javascript:alert(1)',
        'JavaScript:alert(1)//instagram.com',
        'data:text/html,<script>alert(1)</script>',
        'http://instagram.com/mikma',
        'https://instagram.com.golpe.example/x',
        'https://instagram.com@golpe.example/',
        'https://golpe.example/instagram.com',
        'https://instagram.com/x"onmouseover="alert(1)',
        'https://instagram.com/<script>',
        `https://instagram.com/${'a'.repeat(600)}`,
      ]) {
        await assertFails(updateDoc(ref, { instagramUrl: bad }));
      }
      await assertFails(updateDoc(ref, { instagramUrl: 123 }));
      await assertFails(updateDoc(ref, { whatsappUrl: 'https://golpe.example/wa.me/5547' }));
      await assertFails(updateDoc(ref, { whatsappUrl: 'javascript:alert(1)' }));
      await assertFails(updateDoc(ref, { googleReviewUrl: 'https://google.com.golpe.example/r' }));
      await assertFails(updateDoc(ref, { googleBusinessUrl: 'http://maps.app.goo.gl/x' }));

      await assertSucceeds(updateDoc(ref, { instagramUrl: 'https://instagram.com/mikmalencois' }));
      await assertSucceeds(updateDoc(ref, { instagramUrl: 'https://www.instagram.com/mikmalencois/?igsh=abc' }));
      await assertSucceeds(updateDoc(ref, { instagramUrl: '' }));
      await assertSucceeds(updateDoc(ref, { whatsappUrl: 'https://wa.me/5547999990000?text=Ol%C3%A1' }));
      await assertSucceeds(updateDoc(ref, { whatsappUrl: 'https://api.whatsapp.com/send?phone=5547999990000' }));
      await assertSucceeds(updateDoc(ref, { googleReviewUrl: 'https://g.page/r/abc123/review' }));
      await assertSucceeds(updateDoc(ref, { googleBusinessUrl: 'https://maps.app.goo.gl/AbC123' }));
      await assertSucceeds(updateDoc(ref, { googleBusinessUrl: 'https://www.google.com.br/maps/place/Mikma' }));
    }
  });

  it('link antigo fora do padrão não trava salvar outro campo', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'settings/store'), {
        storeName: 'Mikma',
        instagramUrl: 'http://instagram.com/antigo',
      });
    });
    const ref = doc(testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(), 'settings/store');
    await assertSucceeds(updateDoc(ref, { storeName: 'Mikma Lençóis' }));
  });

  it('admin não cria a configuração com link perigoso', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertFails(
      setDoc(doc(admin.firestore(), 'settings/store'), { storeName: 'M', instagramUrl: 'javascript:alert(1)' }),
    );
    await assertSucceeds(
      setDoc(doc(admin.firestore(), 'settings/store'), { storeName: 'M', instagramUrl: 'https://instagram.com/m' }),
    );
  });
});

describe('maintenance_queue: leitura por ID, listagem só da equipe, criação restrita', () => {
  const ID = 'a'.repeat(64);
  const validEntry = () => ({
    ip: '189.1.2.3',
    released: false,
    enteredAt: new Date().toISOString(),
    userAgent: 'Mozilla/5.0',
    isBot: false,
    referer: '',
    acceptLanguage: 'pt-BR',
    requestedPath: '/',
    platform: 'Windows',
    isMobile: '?0',
  });
  const seed = () =>
    testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), `maintenance_queue/${ID}`), { ...validEntry(), requestedPath: '/produtos' });
    });

  it('o proxy (anônimo) lê UM documento pelo ID (checa se o IP está liberado)', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(testEnv.unauthenticatedContext().firestore(), `maintenance_queue/${ID}`)));
  });

  it('CRÍTICO: ninguém anônimo (nem comprador logado) lista a coleção', async () => {
    await seed();
    await assertFails(getDocs(collection(testEnv.unauthenticatedContext().firestore(), 'maintenance_queue')));
    await assertFails(
      getDocs(collection(testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore(), 'maintenance_queue')),
    );
  });

  it('seller lista (painel de manutenção)', async () => {
    await seed();
    await assertSucceeds(
      getDocs(
        collection(
          testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(),
          'maintenance_queue',
        ),
      ),
    );
  });

  it('CRÍTICO: ninguém cria pelo cliente, nem no formato certo (só o servidor grava)', async () => {
    const anon = testEnv.unauthenticatedContext();
    await assertFails(setDoc(doc(anon.firestore(), `maintenance_queue/${'b'.repeat(64)}`), validEntry()));
  });

  it('CRÍTICO: criação fora do formato é recusada (ID, campo extra, released=true, tamanho)', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, 'maintenance_queue/189_1_2_3'), validEntry())); // ID antigo (IP)
    await assertFails(setDoc(doc(db, `maintenance_queue/${'c'.repeat(64)}`), { ...validEntry(), extra: 'x' }));
    await assertFails(setDoc(doc(db, `maintenance_queue/${'d'.repeat(64)}`), { ...validEntry(), released: true }));
    await assertFails(
      setDoc(doc(db, `maintenance_queue/${'e'.repeat(64)}`), { ...validEntry(), userAgent: 'a'.repeat(301) }),
    );
    await assertFails(
      setDoc(doc(db, `maintenance_queue/${'f'.repeat(64)}`), { ...validEntry(), requestedPath: 'a'.repeat(201) }),
    );
  });

  it('anônimo não sobrescreve nem se auto-libera num registro existente', async () => {
    await seed();
    const ref = doc(testEnv.unauthenticatedContext().firestore(), `maintenance_queue/${ID}`);
    await assertFails(setDoc(ref, { ...validEntry(), requestedPath: '/outro' }));
    await assertFails(updateDoc(ref, { released: true }));
  });

  it('seller libera (released=true) e apaga', async () => {
    await seed();
    const ref = doc(
      testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore(),
      `maintenance_queue/${ID}`,
    );
    await assertSucceeds(updateDoc(ref, { released: true }));
    await assertSucceeds(deleteDoc(ref));
  });
});

describe('inventory/{sku} update: quantidade só muda com histórico', () => {
  const inicial = { productId: 'p1', quantity: 2, reserved: 0, lowStockThreshold: 3, history: [] };

  it('seller ajusta a quantidade com a linha no histórico', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), inicial);
    });
    await assertSucceeds(
      updateDoc(doc(seller.firestore(), 'inventory/p1_v1'), {
        quantity: 5,
        history: [
          { type: 'in', quantity: 3, reason: 'Reposição de estoque', date: '2026-01-01T00:00:00.000Z', by: 'Equipe' },
        ],
      }),
    );
  });

  it('seller não muda a quantidade sem histórico', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), inicial);
    });
    await assertFails(updateDoc(doc(seller.firestore(), 'inventory/p1_v1'), { quantity: 50 }));
  });

  it('seller muda o alerta de estoque baixo sem histórico', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), inicial);
    });
    await assertSucceeds(updateDoc(doc(seller.firestore(), 'inventory/p1_v1'), { lowStockThreshold: 5 }));
  });
});

describe('inventory/{sku} delete', () => {
  it('seller apaga SKU sem reserva (variação removida do produto)', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), { productId: 'p1', quantity: 2, reserved: 0, history: [] });
    });
    await assertSucceeds(deleteDoc(doc(seller.firestore(), 'inventory/p1_v1')));
  });

  it('seller não apaga SKU com reserva de pedido pendente', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), { productId: 'p1', quantity: 2, reserved: 1, history: [] });
    });
    await assertFails(deleteDoc(doc(seller.firestore(), 'inventory/p1_v1')));
  });

  it('comprador não apaga SKU', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), { productId: 'p1', quantity: 2, reserved: 0, history: [] });
    });
    await assertFails(deleteDoc(doc(buyer.firestore(), 'inventory/p1_v1')));
  });
});

describe('inventory: leitura só da equipe e revogação imediata', () => {
  it('cliente não lê o estoque (histórico tem dados da loja)', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), { productId: 'p1', quantity: 2, reserved: 0, history: [] });
    });
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(getDoc(doc(buyer.firestore(), 'inventory/p1_v1')));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'inventory/p1_v1')));
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(getDoc(doc(seller.firestore(), 'inventory/p1_v1')));
  });

  // Marca gravada agora; o token antigo é de um login de 10 min atrás.
  const agora = Math.floor(Date.now() / 1000);
  const antes = agora - 600;

  it('vendedor removido perde o acesso na hora, mesmo com token antigo', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), { productId: 'p1', quantity: 2, reserved: 0, history: [] });
      await setDoc(doc(ctx.firestore(), 'staffRevoked/seller1'), { at: Timestamp.fromMillis(agora * 1000) });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', auth_time: antes, ...MFA });
    await assertFails(getDoc(doc(seller.firestore(), 'inventory/p1_v1')));
  });

  it('marca sem hora bloqueia (não abre por engano)', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'inventory/p1_v1'), { productId: 'p1', quantity: 2, reserved: 0, history: [] });
      await setDoc(doc(ctx.firestore(), 'staffRevoked/seller1'), { by: 'admin1' });
    });
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', auth_time: agora + 60, ...MFA });
    await assertFails(getDoc(doc(seller.firestore(), 'inventory/p1_v1')));
  });

  it('admin rebaixado a vendedor perde o poder de admin com o token antigo', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), { name: 'Lençol' });
      await setDoc(doc(ctx.firestore(), 'staffRevoked/admin1'), { at: Timestamp.fromMillis(agora * 1000) });
    });
    const tokenAntigo = testEnv.authenticatedContext('admin1', { role: 'admin', auth_time: antes, ...MFA }).firestore();
    await assertFails(getDoc(doc(tokenAntigo, 'inventory/p1_v1')));
    await assertFails(deleteDoc(doc(tokenAntigo, 'users/buyer1')));
    // Entrou de novo depois da troca: vale o papel novo (vendedor).
    const novoLogin = testEnv
      .authenticatedContext('admin1', { role: 'seller', auth_time: agora + 60, ...MFA })
      .firestore();
    await assertSucceeds(getDoc(doc(novoLogin, 'products/p1')));
    await assertSucceeds(setDoc(doc(novoLogin, 'products/p1'), { name: 'Lençol 2', price: 100 }));
    await assertFails(deleteDoc(doc(novoLogin, 'users/buyer1')));
  });
});

describe('pecas/{codigo}: equipe lê, só o servidor grava', () => {
  it('cliente não lê; vendedor lê mas não grava', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'pecas/7H3K9QXA'), { codigo: '7H3K9QXA', sku: 'p1_v1', status: 'estoque' });
    });
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    await assertFails(getDoc(doc(buyer.firestore(), 'pecas/7H3K9QXA')));
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(getDoc(doc(seller.firestore(), 'pecas/7H3K9QXA')));
    await assertFails(
      setDoc(doc(seller.firestore(), 'pecas/7H3K9QXA'), { codigo: '7H3K9QXA', sku: 'p1_v1', status: 'saida' }),
    );
    await assertFails(
      setDoc(doc(seller.firestore(), 'pecas/NOVA0000'), { codigo: 'NOVA0000', sku: 'p1_v1', status: 'estoque' }),
    );
  });
});

describe('users: endereço limitado', () => {
  const ok = {
    cep: '89032143',
    street: 'Rua Bernhard Koser',
    number: '105',
    complement: '',
    neighborhood: 'Salto',
    city: 'Blumenau',
    state: 'SC',
  };
  it('aceita o endereço normal e a remoção', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/u1'), { name: 'Ana', role: 'buyer' });
    });
    const u = testEnv.authenticatedContext('u1');
    await assertSucceeds(setDoc(doc(u.firestore(), 'users/u1'), { address: ok }, { merge: true }));
    await assertSucceeds(updateDoc(doc(u.firestore(), 'users/u1'), { address: deleteField() }));
  });
  it('recusa campo extra e texto gigante', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/u1'), { name: 'Ana', role: 'buyer' });
    });
    const u = testEnv.authenticatedContext('u1');
    await assertFails(setDoc(doc(u.firestore(), 'users/u1'), { address: { ...ok, lixo: 'x' } }, { merge: true }));
    await assertFails(
      setDoc(doc(u.firestore(), 'users/u1'), { address: { ...ok, street: 'x'.repeat(5000) } }, { merge: true }),
    );
  });
});

describe('edge/status: fallback da Cloudflare', () => {
  it('qualquer um lê, ninguém escreve pelo client (nem admin)', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'edge/status'), { bypass: false });
    });
    await assertSucceeds(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'edge/status')));
    const adminCtx = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await assertFails(setDoc(doc(adminCtx.firestore(), 'edge/status'), { bypass: true }));
    await assertFails(setDoc(doc(testEnv.unauthenticatedContext().firestore(), 'edge/status'), { bypass: true }));
  });
});

describe('notifications', () => {
  it('equipe marca aviso do painel como lido, mas não escreve na conta de cliente', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'notifications/seller/items/n1'), { title: 'Pedido', read: false });
      await setDoc(doc(ctx.firestore(), 'notifications/buyer1/items/n1'), { title: 'Oi', read: false });
    });
    await assertSucceeds(updateDoc(doc(seller.firestore(), 'notifications/seller/items/n1'), { read: true }));
    await assertFails(updateDoc(doc(seller.firestore(), 'notifications/seller/items/n1'), { title: 'Falso' }));
    await assertFails(setDoc(doc(seller.firestore(), 'notifications/buyer1/items/n2'), { title: 'Falso' }));
    await assertFails(getDoc(doc(seller.firestore(), 'notifications/buyer1/items/n1')));
  });
});

describe('registro de acesso a CPF e telefone', () => {
  it('ninguém lê nem escreve pelo navegador, nem admin', async () => {
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA }).firestore();
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'piiAccessLog/a1'), {
        by: 'seller1',
        customer: 'buyer1',
        at: '2026-11-21T00:00:00.000Z',
      });
    });
    await assertFails(getDoc(doc(admin, 'piiAccessLog/a1')));
    await assertFails(getDocs(collection(admin, 'piiAccessLog')));
    await assertFails(setDoc(doc(admin, 'piiAccessLog/a2'), { by: 'x' }));
    await assertFails(deleteDoc(doc(admin, 'piiAccessLog/a1')));
  });
});

describe('ticket e login confiável (login com senha)', () => {
  it('ninguém lê nem grava pelo navegador: o dono não cria o próprio login confiável', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore();
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA }).firestore();
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'trusted_logins/buyer1_1'), {
        uid: 'buyer1',
        authTime: 1,
        at: '2026-11-21T00:00:00.000Z',
      });
      await setDoc(doc(ctx.firestore(), 'login_tickets/h1'), { issued: [1], expiresAt: '2026-11-21T00:15:00.000Z' });
    });
    for (const db of [buyer, admin]) {
      await assertFails(getDoc(doc(db, 'trusted_logins/buyer1_1')));
      await assertFails(getDocs(collection(db, 'login_tickets')));
      await assertFails(setDoc(doc(db, 'trusted_logins/buyer1_2'), { uid: 'buyer1', authTime: 2, at: 'x' }));
      await assertFails(setDoc(doc(db, 'login_tickets/h2'), { issued: [Date.now()] }));
    }
  });
});

describe('aparelhos conhecidos da conta (aviso de acesso novo)', () => {
  it('ninguém lê nem grava pelo navegador: nem a dona apaga a lista para o próximo acesso sair sem aviso', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore();
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA }).firestore();
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'userDevices/buyer1'), {
        devices: [{ id: 'h1', label: 'Android · Chrome' }],
        updatedAt: '2026-11-21T00:00:00.000Z',
      });
    });
    for (const db of [buyer, admin]) {
      await assertFails(getDoc(doc(db, 'userDevices/buyer1')));
      await assertFails(getDocs(collection(db, 'userDevices')));
      await assertFails(setDoc(doc(db, 'userDevices/buyer1'), { devices: [{ id: 'h2' }] }));
      await assertFails(deleteDoc(doc(db, 'userDevices/buyer1')));
    }
  });
});

describe('login com senha sem passar pela checagem do site', () => {
  // Depois da trava (2026-11-22T03:00Z); antes dela o login continua valendo.
  const DEPOIS = 1795316400 + 3600;
  const ANTES = 1795316400 - 3600;
  const senha = (authTime = DEPOIS) =>
    testEnv
      .authenticatedContext('buyer1', {
        role: 'buyer',
        auth_time: authTime,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/buyer1'), { name: 'Maria', address: { cep: '89010000' } });
      await setDoc(doc(db, 'orders/o1'), { userId: 'buyer1', status: 'paid' });
      await setDoc(doc(db, 'returns/r1'), { userId: 'buyer1', status: 'requested' });
    });
  });

  it('sem o login confiável não lê endereço, pedidos nem trocas, nem muda o endereço', async () => {
    const db = senha();
    await assertFails(getDoc(doc(db, 'users/buyer1')));
    await assertFails(updateDoc(doc(db, 'users/buyer1'), { address: { cep: '01310100' } }));
    await assertFails(getDoc(doc(db, 'orders/o1')));
    await assertFails(getDocs(query(collection(db, 'orders'), where('userId', '==', 'buyer1'))));
    await assertFails(getDoc(doc(db, 'returns/r1')));
  });

  it('com o login confiável (gravado pelo servidor), lê e muda o endereço', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), `trusted_logins/buyer1_${DEPOIS}`), {
        uid: 'buyer1',
        authTime: DEPOIS,
        at: 'x',
      });
    });
    const db = senha();
    await assertSucceeds(getDoc(doc(db, 'users/buyer1')));
    await assertSucceeds(updateDoc(doc(db, 'users/buyer1'), { address: { cep: '01310100' } }));
    await assertSucceeds(getDoc(doc(db, 'orders/o1')));
    await assertSucceeds(getDocs(query(collection(db, 'orders'), where('userId', '==', 'buyer1'))));
    await assertSucceeds(getDoc(doc(db, 'returns/r1')));
  });

  it('o login confiável de outra sessão não vale', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), `trusted_logins/buyer1_${DEPOIS - 60}`), {
        uid: 'buyer1',
        authTime: DEPOIS - 60,
        at: 'x',
      });
    });
    await assertFails(getDoc(doc(senha(), 'users/buyer1')));
  });

  it('Google depois da data dele: sem o login confiável não lê; com ele, lê', async () => {
    const GOOGLE_DEPOIS = 1795413600 + 3600;
    const google = testEnv
      .authenticatedContext('buyer1', {
        role: 'buyer',
        auth_time: GOOGLE_DEPOIS,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    await assertFails(getDoc(doc(google, 'users/buyer1')));
    await assertFails(getDoc(doc(google, 'orders/o1')));
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), `trusted_logins/buyer1_${GOOGLE_DEPOIS}`), {
        uid: 'buyer1',
        authTime: GOOGLE_DEPOIS,
        at: 'x',
        via: 'google',
      });
    });
    await assertSucceeds(getDoc(doc(google, 'users/buyer1')));
    await assertSucceeds(getDoc(doc(google, 'orders/o1')));
  });

  it('cliente com segunda etapa (cadastrada por fora) e provedor que o site não usa precisam do registro', async () => {
    const GOOGLE_DEPOIS = 1795413600 + 3600;
    const clienteTotp = testEnv
      .authenticatedContext('buyer1', { role: 'buyer', auth_time: DEPOIS, ...MFA })
      .firestore();
    await assertFails(getDoc(doc(clienteTotp, 'users/buyer1')));
    const telefone = testEnv
      .authenticatedContext('buyer1', {
        role: 'buyer',
        auth_time: GOOGLE_DEPOIS,
        firebase: { sign_in_provider: 'phone' },
      })
      .firestore();
    await assertFails(getDoc(doc(telefone, 'orders/o1')));
  });

  it('login de antes da trava, Google de antes da data dele, convidado e equipe com segunda etapa seguem iguais', async () => {
    await assertSucceeds(getDoc(doc(senha(ANTES), 'users/buyer1')));
    const google = testEnv
      .authenticatedContext('buyer1', {
        role: 'buyer',
        auth_time: DEPOIS,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    await assertSucceeds(getDoc(doc(google, 'orders/o1')));
    const convidado = testEnv
      .authenticatedContext('buyer1', { auth_time: DEPOIS, firebase: { sign_in_provider: 'anonymous' } })
      .firestore();
    await assertSucceeds(getDoc(doc(convidado, 'returns/r1')));
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', auth_time: DEPOIS, ...MFA }).firestore();
    await assertSucceeds(getDoc(doc(admin, 'users/buyer1')));
  });
});

describe('carrinho compartilhado (Montar junto)', () => {
  const inDays = (d: number) => Timestamp.fromMillis(Date.now() + d * 86_400_000);
  it('com o link ligado, só quem entrou pelo link atual lê o carrinho', async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    const friend = testEnv.authenticatedContext('amigo', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
    const old = testEnv.authenticatedContext('antigo', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'carts/buyer1'), {
        items: [],
        share: { token: 't', expiresAt: inDays(7), members: { amigo: 1 } },
      });
      await setDoc(doc(ctx.firestore(), 'carts/buyer2'), { items: [] });
      await setDoc(doc(ctx.firestore(), 'carts/buyer3'), {
        items: [],
        share: { token: 'v', expiresAt: inDays(-1), members: { amigo: 1 } },
      });
      // Link de antes da lista de quem entrou: ninguém de fora lê.
      await setDoc(doc(ctx.firestore(), 'carts/buyer4'), { items: [], share: { token: 'w', expiresAt: inDays(7) } });
    });
    await assertSucceeds(getDoc(doc(friend, 'carts/buyer1')));
    // Quem guardou o uid de um link antigo (ou nunca entrou) não lê.
    await assertFails(getDoc(doc(old, 'carts/buyer1')));
    await assertFails(getDoc(doc(anon, 'carts/buyer1')));
    await assertFails(getDoc(doc(friend, 'carts/buyer2')));
    await assertFails(getDoc(doc(friend, 'carts/buyer3')));
    await assertFails(getDoc(doc(friend, 'carts/buyer4')));
    await assertFails(getDocs(collection(friend, 'carts')));
    await assertFails(updateDoc(doc(friend, 'carts/buyer1'), { items: [] }));
    // A pessoa não se põe na lista sozinha: só a API, que confere o token.
    await assertFails(updateDoc(doc(old, 'carts/buyer1'), { 'share.members.antigo': 1 }));
  });

  it('link: lê pelo token, mas não lista nem escreve', async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore();
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'sharedCarts/abc'), { uid: 'buyer1', expiresAt: inDays(7) });
    });
    await assertSucceeds(getDoc(doc(anon, 'sharedCarts/abc')));
    await assertFails(getDocs(collection(anon, 'sharedCarts')));
    await assertFails(setDoc(doc(buyer, 'sharedCarts/xyz'), { uid: 'buyer2', expiresAt: inDays(7) }));
  });

  it('CRÍTICO: o dono não grava o token nem a lista do link (a API confia neles)', async () => {
    const owner = testEnv.authenticatedContext('buyer1', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
    const fresh = testEnv.authenticatedContext('buyer2', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'carts/buyer1'), {
        items: [],
        share: { token: 'meu', expiresAt: inDays(7), members: {}, ownerName: 'Ana', chat: [], log: [] },
      });
    });
    const ref = doc(owner, 'carts/buyer1');
    // Token do link de outra pessoa: renovando, sharedCarts/{token} vinha para cá.
    await assertFails(updateDoc(ref, { 'share.token': 'do-outro' }));
    await assertFails(updateDoc(ref, { 'share.expiresAt': inDays(365) }));
    await assertFails(updateDoc(ref, { 'share.members.estranho': 1 }));
    await assertFails(updateDoc(ref, { 'share.paidAt': null }));
    await assertFails(updateDoc(ref, { share: { token: 'do-outro' } }));
    await assertFails(setDoc(doc(fresh, 'carts/buyer2'), { items: [], share: { token: 'do-outro' } }));
    // O que a tela grava continua: itens, cupom, recado, registro e trava.
    await assertSucceeds(updateDoc(ref, { items: [{ sku: 'p1_v1', productId: 'p1', quantity: 1 }], couponCode: null }));
    await assertSucceeds(updateDoc(ref, { 'share.chat': [{ by: 'Ana', text: 'oi', at: 1 }] }));
    await assertSucceeds(
      updateDoc(ref, {
        'share.log': [{ by: 'Ana', text: 'tirou', at: 1 }],
        'share.lastEdit': { by: 'Ana', text: 'tirou', at: 1 },
      }),
    );
    await assertSucceeds(updateDoc(ref, { 'share.lockedUntil': Date.now() + 60_000 }));
    await assertSucceeds(updateDoc(ref, { 'share.lockedUntil': null }));
    await assertSucceeds(setDoc(doc(fresh, 'carts/buyer2'), { userId: 'buyer2', items: [] }, { merge: true }));
    await assertSucceeds(updateDoc(doc(fresh, 'carts/buyer2'), { couponCode: 'X' }));
    await assertSucceeds(deleteDoc(ref));
  });
});

describe('equipe exige verificação em duas etapas', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'orders/o1'), { userId: 'buyer1', status: 'pending', total: 100 });
    });
  });

  it('CRÍTICO: vendedor ou admin só com senha não lê pedido de cliente', async () => {
    const seller = testEnv.authenticatedContext('seller1', {
      role: 'seller',
      firebase: { sign_in_provider: 'password' },
    });
    const admin = testEnv.authenticatedContext('admin1', {
      role: 'admin',
      firebase: { sign_in_provider: 'google.com' },
    });
    await assertFails(getDoc(doc(seller.firestore(), 'orders/o1')));
    await assertFails(getDoc(doc(admin.firestore(), 'orders/o1')));
  });

  it('passkey (token próprio do servidor) vale como segunda etapa', async () => {
    const seller = testEnv.authenticatedContext('seller1', {
      role: 'seller',
      passkey: true,
      firebase: { sign_in_provider: 'custom' },
    });
    await assertSucceeds(getDoc(doc(seller.firestore(), 'orders/o1')));
  });

  it('claim passkey num login com senha não vale', async () => {
    const seller = testEnv.authenticatedContext('seller1', {
      role: 'seller',
      passkey: true,
      firebase: { sign_in_provider: 'password' },
    });
    await assertFails(getDoc(doc(seller.firestore(), 'orders/o1')));
  });

  it('CRÍTICO: app autenticador fora do claim mfaOk não vale (cadastrado pelo SDK sem o site)', async () => {
    const intruso = testEnv.authenticatedContext('seller1', { role: 'seller', ...TOTP_FORA });
    const semClaim = testEnv.authenticatedContext('admin1', { role: 'admin', firebase: TOTP_FORA.firebase });
    await assertFails(getDoc(doc(intruso.firestore(), 'orders/o1')));
    await assertFails(getDoc(doc(semClaim.firestore(), 'orders/o1')));
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'users/seller1'), { name: 'Ana' });
    });
    // Nem isenta da checagem de login do site para ler o próprio cadastro.
    const proprio = testEnv.authenticatedContext('seller1', {
      role: 'seller',
      auth_time: 1795316400 + 3600,
      ...TOTP_FORA,
    });
    await assertFails(getDoc(doc(proprio.firestore(), 'users/seller1')));
    const aprovado = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertSucceeds(getDoc(doc(aprovado.firestore(), 'orders/o1')));
  });

  it('staffMfa (aprovações e alertas do TOTP) só o servidor lê e grava', async () => {
    const seller = testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA });
    await assertFails(getDoc(doc(seller.firestore(), 'staffMfa/seller1')));
    await assertFails(setDoc(doc(seller.firestore(), 'staffMfa/seller1'), { intentAt: Date.now() }));
  });
});

describe('returns/{id}: dinheiro da devolução só pelo servidor', () => {
  const seller = () => testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA }).firestore();
  const nova = {
    orderId: 'o1',
    userId: 'buyer1',
    customerName: 'Ana',
    type: 'devolucao',
    reason: 'Defeito',
    devolverPor: 'correios',
    items: [{ sku: 's1', quantity: 1 }],
    status: 'solicitada',
    restocked: false,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: 'Vendedor',
  };

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'returns/r1'), {
        ...nova,
        type: 'troca',
        status: 'concluida',
        saldoCents: -1000,
        estorno: { status: 'feito', cents: 1000 },
        pixTentativas: 1,
      });
    });
  });

  it('equipe registra troca pelo painel e muda status, recebimento e forma de envio', async () => {
    await assertSucceeds(setDoc(doc(seller(), 'returns/r2'), nova));
    await assertSucceeds(updateDoc(doc(seller(), 'returns/r1'), { status: 'aprovada', updatedAt: Timestamp.now() }));
    await assertSucceeds(
      updateDoc(doc(seller(), 'returns/r1'), { recebidaEm: '2026-12-02T00:00:00Z', devolverPor: 'loja' }),
    );
  });

  it('CRÍTICO: equipe não apaga o estorno feito para devolver de novo', async () => {
    await assertFails(updateDoc(doc(seller(), 'returns/r1'), { estorno: deleteField() }));
    await assertFails(updateDoc(doc(seller(), 'returns/r1'), { pixTentativas: 0 }));
  });

  it('CRÍTICO: equipe não inventa saldo, peças ou pedido da troca', async () => {
    await assertFails(updateDoc(doc(seller(), 'returns/r1'), { saldoCents: -999999 }));
    await assertFails(updateDoc(doc(seller(), 'returns/r1'), { items: [{ sku: 's1', quantity: 9 }] }));
    await assertFails(updateDoc(doc(seller(), 'returns/r1'), { orderId: 'o2' }));
    await assertFails(setDoc(doc(seller(), 'returns/r3'), { ...nova, saldoCents: -5000 }));
    await assertFails(setDoc(doc(seller(), 'returns/r3'), { ...nova, status: 'concluida' }));
  });

  it('ninguém apaga troca pelo SDK', async () => {
    await assertFails(deleteDoc(doc(seller(), 'returns/r1')));
  });
});

describe('dados novos: CPF do pedido, fila da NF-e, custos internos, cache e rascunhos', () => {
  const agora = Math.floor(Date.now() / 1000);
  const cliente = () => testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore();
  const outro = () => testEnv.authenticatedContext('buyer2', { role: 'buyer' }).firestore();
  const convidado = () =>
    testEnv.authenticatedContext('buyer1', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  const visitante = () => testEnv.unauthenticatedContext().firestore();
  const vendedor = (extra: object = {}) =>
    testEnv.authenticatedContext('seller1', { role: 'seller', ...MFA, ...extra }).firestore();
  const admin = () => testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA }).firestore();
  const vendedorSemSegundaEtapa = () =>
    testEnv.authenticatedContext('seller1', { role: 'seller', firebase: { sign_in_provider: 'password' } }).firestore();
  const adminSemSegundaEtapa = () =>
    testEnv.authenticatedContext('admin1', { role: 'admin', firebase: { sign_in_provider: 'google.com' } }).firestore();

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'orders/o1'), {
        userId: 'buyer1',
        status: 'paid',
        cpfHash: 'abc',
        nfePendente: true,
        payment: { method: 'pix', paidAt: '2026-12-01T00:00:00Z' },
        total: 10000,
      });
      await setDoc(doc(db, 'orders/o1/interno/custos'), { realPriceCents: 2500, confirmedManuallyBy: 'seller1' });
      await setDoc(doc(db, 'cacheTags/site'), { tags: { settings: 1 } });
      await setDoc(doc(db, 'stats/nfe-cron'), { lastRunAt: 'x' });
      await setDoc(doc(db, 'stats/shipping-ledger'), { collectedCents: 100, spentCents: 50 });
      await setDoc(doc(db, 'catalogDrafts/d1'), { name: 'Rascunho', images: ['products/2026/12/draft_1_abc.webp'] });
      await setDoc(doc(db, 'restockRequests/rr1'), { email: 'a@b.c', productId: 'p1', claimedAt: 'x' });
      await setDoc(doc(db, 'ops/retention'), { cursor: 'x' });
      await setDoc(doc(db, 'returns/r1'), {
        userId: 'buyer1',
        orderId: 'o1',
        status: 'aprovada',
        devolverPor: 'uber',
        coletaUber: { deliveryId: 'del1', feeCents: 1500, sandbox: false },
      });
    });
  });

  it('CRÍTICO: o dono (e o convidado) lê o pedido, mas não grava cpfHash, nfePendente nem pagamento', async () => {
    for (const db of [cliente(), convidado()]) {
      await assertSucceeds(getDoc(doc(db, 'orders/o1')));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { cpfHash: 'outro' }));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { cpfHash: deleteField() }));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { nfePendente: deleteField() }));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { 'payment.paidAt': '2026-12-02T00:00:00Z' }));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { status: 'delivered' }));
      await assertFails(deleteDoc(doc(db, 'orders/o1')));
    }
  });

  it('CRÍTICO: outro cliente, visitante e equipe sem segunda etapa não leem o pedido (cpfHash)', async () => {
    for (const db of [outro(), visitante(), vendedorSemSegundaEtapa(), adminSemSegundaEtapa()]) {
      await assertFails(getDoc(doc(db, 'orders/o1')));
    }
    await assertFails(getDocs(query(collection(outro(), 'orders'), where('cpfHash', '==', 'abc'))));
  });

  it('CRÍTICO: nem a equipe grava cpfHash, nfePendente ou pagamento pelo app', async () => {
    for (const db of [vendedor(), admin()]) {
      await assertSucceeds(getDoc(doc(db, 'orders/o1')));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { nfePendente: deleteField() }));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { cpfHash: 'outro' }));
      await assertFails(updateDoc(doc(db, 'orders/o1'), { 'payment.paidAt': null }));
    }
  });

  it('CRÍTICO: custos internos: só a equipe com segunda etapa lê; cliente, convidado, visitante não', async () => {
    const custos = 'orders/o1/interno/custos';
    for (const db of [
      cliente(),
      convidado(),
      outro(),
      visitante(),
      vendedorSemSegundaEtapa(),
      adminSemSegundaEtapa(),
    ]) {
      await assertFails(getDoc(doc(db, custos)));
      await assertFails(setDoc(doc(db, custos), { realPriceCents: 0 }));
    }
    await assertFails(setDoc(doc(cliente(), 'orders/o1/interno/outro'), { x: 1 }));
    await assertSucceeds(getDoc(doc(admin(), custos)));
    const passkey = testEnv
      .authenticatedContext('seller1', { role: 'seller', passkey: true, firebase: { sign_in_provider: 'custom' } })
      .firestore();
    await assertSucceeds(getDoc(doc(passkey, custos)));
  });

  it('CRÍTICO: vendedor removido da equipe não lê custos nem pedido com o token antigo', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'staffRevoked/seller1'), { at: Timestamp.fromMillis(agora * 1000) });
    });
    const antigo = vendedor({ auth_time: agora - 600 });
    await assertFails(getDoc(doc(antigo, 'orders/o1/interno/custos')));
    await assertFails(getDoc(doc(antigo, 'orders/o1')));
    await assertFails(getDoc(doc(antigo, 'returns/r1')));
    await assertFails(updateDoc(doc(antigo, 'returns/r1'), { status: 'recusada' }));
  });

  it('CRÍTICO: cache, contadores, caixa de frete, rascunhos, avise-me e rotinas: só o servidor', async () => {
    const paths = [
      'cacheTags/site',
      'stats/nfe-cron',
      'stats/shipping-ledger',
      'catalogDrafts/d1',
      'restockRequests/rr1',
      'ops/retention',
    ];
    for (const db of [cliente(), convidado(), visitante(), vendedor(), admin()]) {
      for (const p of paths) {
        await assertFails(getDoc(doc(db, p)));
        await assertFails(setDoc(doc(db, p), { x: 1 }));
        await assertFails(deleteDoc(doc(db, p)));
      }
      await assertFails(updateDoc(doc(db, 'restockRequests/rr1'), { claimedAt: deleteField() }));
      await assertFails(updateDoc(doc(db, 'stats/shipping-ledger'), { spentCents: 0 }));
      await assertFails(getDocs(collection(db, 'catalogDrafts')));
      await assertFails(getDocs(collection(db, 'cacheTags')));
    }
  });

  it('CRÍTICO: coleta da Uber na troca só o servidor grava; cliente não mexe na própria troca', async () => {
    await assertSucceeds(getDoc(doc(cliente(), 'returns/r1')));
    await assertFails(getDoc(doc(outro(), 'returns/r1')));
    await assertFails(getDoc(doc(visitante(), 'returns/r1')));
    await assertFails(updateDoc(doc(cliente(), 'returns/r1'), { status: 'concluida' }));
    await assertFails(updateDoc(doc(cliente(), 'returns/r1'), { coletaUber: deleteField() }));
    for (const db of [vendedor(), admin()]) {
      await assertFails(updateDoc(doc(db, 'returns/r1'), { coletaUber: deleteField() }));
      await assertFails(updateDoc(doc(db, 'returns/r1'), { 'coletaUber.entregueEm': '2026-12-02T00:00:00Z' }));
      await assertFails(updateDoc(doc(db, 'returns/r1'), { coletaLock: 1 }));
      await assertFails(updateDoc(doc(db, 'returns/r1'), { coletaTentativas: 0 }));
    }
    await assertFails(updateDoc(doc(vendedorSemSegundaEtapa(), 'returns/r1'), { status: 'recusada' }));
  });
});

describe('emailOptOuts/{id}', () => {
  it('lista de descadastro: só a API (Admin SDK) lê e grava', async () => {
    const buyer = testEnv.authenticatedContext('buyer1', { role: 'buyer' });
    const admin = testEnv.authenticatedContext('admin1', { role: 'admin', ...MFA });
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'emailOptOuts/x1'), { createdAt: '2026-01-01T00:00:00.000Z' });
    });
    await assertFails(getDoc(doc(buyer.firestore(), 'emailOptOuts/x1')));
    await assertFails(getDocs(collection(admin.firestore(), 'emailOptOuts')));
    await assertFails(setDoc(doc(testEnv.unauthenticatedContext().firestore(), 'emailOptOuts/x2'), { createdAt: 'x' }));
    await assertFails(deleteDoc(doc(admin.firestore(), 'emailOptOuts/x1')));
  });
});

describe('returns/{id}/interno/custos: custo da coleta pela Uber', () => {
  const custos = 'returns/r1/interno/custos';
  const agora = Math.floor(Date.now() / 1000);

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'returns/r1'), {
        userId: 'buyer1',
        orderId: 'o1',
        status: 'aprovada',
        devolverPor: 'uber',
        coletaUber: { deliveryId: 'c1' },
      });
      await setDoc(doc(ctx.firestore(), custos), {
        coletaDeliveryId: 'c1',
        coletaFeeCents: 1500,
        coletaSandbox: false,
      });
    });
  });

  it('CRÍTICO: o dono lê a troca, mas não o custo; nem convidado, outro cliente ou visitante', async () => {
    const dono = testEnv.authenticatedContext('buyer1', { role: 'buyer' }).firestore();
    await assertSucceeds(getDoc(doc(dono, 'returns/r1')));
    const contas = [
      dono,
      testEnv.authenticatedContext('buyer1', { firebase: { sign_in_provider: 'anonymous' } }).firestore(),
      testEnv.authenticatedContext('buyer2', { role: 'buyer' }).firestore(),
      testEnv.unauthenticatedContext().firestore(),
      testEnv
        .authenticatedContext('seller1', { role: 'seller', firebase: { sign_in_provider: 'password' } })
        .firestore(),
    ];
    for (const db of contas) {
      await assertFails(getDoc(doc(db, custos)));
      await assertFails(getDocs(collection(db, 'returns/r1/interno')));
      await assertFails(setDoc(doc(db, custos), { coletaFeeCents: 0 }));
    }
  });

  it('equipe com segunda etapa lê, mas ninguém grava nem apaga pelo app', async () => {
    for (const role of ['seller', 'admin']) {
      const db = testEnv.authenticatedContext(`${role}1`, { role, ...MFA }).firestore();
      await assertSucceeds(getDoc(doc(db, custos)));
      await assertFails(updateDoc(doc(db, custos), { coletaFeeCents: 0 }));
      await assertFails(setDoc(doc(db, 'returns/r1/interno/outro'), { x: 1 }));
      await assertFails(deleteDoc(doc(db, custos)));
    }
  });

  it('vendedor removido da equipe não lê com o token antigo', async () => {
    await testEnv.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'staffRevoked/seller1'), { at: Timestamp.fromMillis(agora * 1000) });
    });
    const antigo = testEnv
      .authenticatedContext('seller1', { role: 'seller', auth_time: agora - 600, ...MFA })
      .firestore();
    await assertFails(getDoc(doc(antigo, custos)));
  });
});
