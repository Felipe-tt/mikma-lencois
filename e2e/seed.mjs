/**
 * Dados dos testes ponta a ponta (emuladores do Firebase). Idempotente.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

export const USERS = {
  cliente: { email: 'cliente@e2e.mikma', password: 'senha-e2e-123', name: 'Maria Souza', role: 'customer' },
  admin: { email: 'admin@e2e.mikma', password: 'senha-e2e-123', name: 'Felipe Admin', role: 'admin' },
  // Equipe dos testes dos Correios, em rodízio. Criar passkey tem limite por
  // conta (10 chamadas a cada 10 minutos, duas por passkey): o staffLogin
  // cria uma por conta e depois entra com ela (e2e/tests/helpers.ts).
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map(n => [
      `equipe${n}`,
      { email: `equipe${n}@e2e.mikma`, password: 'senha-e2e-123', name: `Equipe ${n}`, role: 'admin' },
    ]),
  ),
  // Login com senha direto no Firebase, sem a checagem do site (entrar.spec.ts).
  seguro: {
    email: 'seguro@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Sofia Guerra',
    role: 'customer',
    cpf: '31870459601',
  },
  // Senha e e-mail trocados direto no Firebase, fora do site (conta-mudada.spec.ts).
  trocaSenha: { email: 'troca-senha@e2e.mikma', password: 'senha-e2e-123', name: 'Tânia Souto', role: 'customer' },
  trocaEmail: { email: 'troca-email@e2e.mikma', password: 'senha-e2e-123', name: 'Elaine Moraes', role: 'customer' },
  vinculo: { email: 'vinculo@e2e.mikma', password: 'senha-e2e-123', name: 'Vera Lins', role: 'customer' },
  // Fluxo de conta que começa pelo e-mail (conta.spec.ts).
  fluxo: { email: 'fluxo@e2e.mikma', password: 'senha-e2e-123', name: 'Rita Fontes', role: 'customer' },
  // Aviso por e-mail de acesso por aparelho novo (aparelho-novo.spec.ts).
  aparelho: { email: 'aparelho@e2e.mikma', password: 'senha-e2e-123', name: 'Alice Paes', role: 'customer' },
  // "Sair de todos os aparelhos" corta quem lia o endereço direto no banco (entrar.spec.ts).
  sairTodos: {
    email: 'sair-todos@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Rita Campos',
    role: 'customer',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '8000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Cartão salvo: compra com um toque e gerencia em Minha conta (cartoes.spec.ts).
  cartaoSalvo: {
    email: 'cartao-salvo@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Carla Teles',
    role: 'customer',
    cpf: '52998224725',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '9100',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Atendimento: abre a conversa com e-mail em HTML (mensagens.spec.ts).
  atende: { email: 'atende@e2e.mikma', password: 'senha-e2e-123', name: 'Equipe Atendimento', role: 'admin' },
  // Clientes de São Paulo, um por teste dos Correios (sem retirada na loja,
  // o frete sai do contrato). CPF próprio: o detector de golpe soma pontos
  // quando o mesmo CPF aparece em várias contas.
  pac: {
    email: 'pac@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Ana Prado',
    role: 'customer',
    cpf: '11144477735',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '1000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  sedex: {
    email: 'sedex@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Bruno Lima',
    role: 'customer',
    cpf: '39053344705',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '2000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  cartao: {
    email: 'cartao@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Davi Nunes',
    role: 'customer',
    cpf: '12345678909',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '3000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  cancela: {
    email: 'cancela@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Elisa Moura',
    role: 'customer',
    cpf: '98765432100',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '4000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  lote: {
    email: 'lote@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Fabio Lote',
    role: 'customer',
    cpf: '24681357928',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '5000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  devolve: {
    email: 'devolve@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Gabriela Torres',
    role: 'customer',
    cpf: '93541134780',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '6000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Cliente que começa como visitante e entra na conta no checkout.
  volta: {
    email: 'volta@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Helena Prates',
    role: 'customer',
    cpf: '71428793860',
  },
  // Visitante que entra pela página do carrinho (convidado.spec.ts).
  carrinho: {
    email: 'carrinho@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Cecília Ramos',
    role: 'customer',
    cpf: '71428793860',
  },
  // Montar junto: dono do carrinho compartilhado (montar.spec.ts).
  junto: {
    email: 'junto@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Júlia Montes',
    role: 'customer',
    cpf: '71428793860',
  },
  // Deixa o PIX vencer e refaz a compra.
  refaz: {
    email: 'refaz@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Igor Mendes',
    role: 'customer',
    cpf: '29537914852',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '7000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Diálogos de confirmação: Cancelar não faz a ação (confirmacoes.spec.ts).
  desiste: {
    email: 'desiste@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Lúcia Ramos',
    role: 'customer',
    cpf: '86288366757',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '8100',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Depois da compra: diálogo seguro, rascunho da troca, sessão expirada e
  // previsão de entrega (pos-venda.spec.ts).
  posvenda: {
    email: 'posvenda@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Rosa Antunes',
    role: 'customer',
  },
  // Cupom que vence com o carrinho montado (cupom.spec.ts).
  cupomVencido: {
    email: 'cupom-vencido@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Marta Vidal',
    role: 'customer',
    cpf: '45317828791',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '8200',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Checkout com PIX: o pedido gravado bate com o carrinho (compra.spec.ts).
  pixCerto: {
    email: 'pix-certo@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Nara Pires',
    role: 'customer',
    cpf: '68719424086',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '8300',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Equipe das trocas (trocas.spec.ts).
  equipe7: { email: 'equipe7@e2e.mikma', password: 'senha-e2e-123', name: 'Equipe 7', role: 'admin' },
  // Equipe da acessibilidade (acessibilidade.spec.ts): uma passkey por variação.
  equipe8: { email: 'equipe8@e2e.mikma', password: 'senha-e2e-123', name: 'Equipe 8', role: 'admin' },
  // Equipe das vendas do Início (painel-vendas.spec.ts).
  equipe9: { email: 'equipe9@e2e.mikma', password: 'senha-e2e-123', name: 'Equipe 9', role: 'admin' },
  // Equipe dos diálogos de confirmação do painel (dialogos-painel.spec.ts).
  equipe10: { email: 'equipe10@e2e.mikma', password: 'senha-e2e-123', name: 'Equipe 10', role: 'admin' },
  // Carrinho com produto que saiu do catálogo (compra.spec.ts).
  foraCatalogo: {
    email: 'fora-catalogo@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Olga Passos',
    role: 'customer',
    cpf: '52998224725',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '8400',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Para este CEP a API dos Correios simulada responde "fora do ar".
  semCorreios: {
    email: 'sem-correios@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Carla Reis',
    role: 'customer',
    cpf: '93541134780',
    address: {
      cep: '04538133',
      street: 'Avenida Brigadeiro Faria Lima',
      number: '3477',
      neighborhood: 'Itaim Bibi',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Internet que cai e servidor fora no meio da compra (falhas.spec.ts).
  falhas: {
    email: 'falhas@e2e.mikma',
    password: 'senha-e2e-123',
    name: 'Lia Moura',
    role: 'customer',
    cpf: '48392017579',
    address: {
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '1500',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  },
  // Vendedor (não admin) que salva as Configurações (configuracoes-vendedor.spec.ts).
  vendedor: { email: 'vendedor@e2e.mikma', password: 'senha-e2e-123', name: 'Vendedor E2E', role: 'seller' },
};

export async function seed() {
  const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-mikma' }, `seed-${Date.now()}`);
  const db = getFirestore(app);
  const auth = getAuth(app);

  const products = [
    ['Lençol Casal Malha Branco', 'Lençóis', 'casal', '#F5F1EA', 'Branco', 18990],
    ['Lençol Queen Malha Areia', 'Lençóis', 'queen', '#D9C7A8', 'Areia', 25990],
    ['Jogo de Cama King Malha Cinza', 'Jogos de cama', 'king', '#B8B8B4', 'Cinza', 39990],
    ['Fronha Avulsa Malha Azul', 'Fronhas', 'unico', '#9DB0C2', 'Azul', 3990],
  ];
  for (const [i, [name, category, size, color, colorName, price]] of products.entries()) {
    const id = `p${i + 1}`;
    await db
      .collection('products')
      .doc(id)
      .set({
        name,
        category,
        price,
        tags: [],
        active: true,
        weightKg: 1,
        description: `${name}. Malha 100% algodão, feita em Blumenau.`,
        images: ['/hero-mikma.jpg', '/og-mikma.jpg'],
        variants: [{ id: 'v1', size, fabric: 'Malha', color, colorName }],
        createdAt: new Date(Date.now() - i * 3_600_000).toISOString(),
        updatedAt: new Date().toISOString(),
      });
    await db
      .collection('inventory')
      .doc(`${id}_v1`)
      .set({
        sku: `${id}_v1`,
        productId: id,
        variant: { id: 'v1', size, fabric: 'Malha', color },
        quantity: 20,
        reserved: 0,
        lowStockThreshold: 3,
        history: [],
      });
  }
  // Escondidos da loja, só para a alteração em massa do painel (produtos-massa.spec.ts).
  for (const [id, name] of [
    ['m1', 'Lençol Solteiro Malha Teste A'],
    ['m2', 'Lençol Solteiro Malha Teste B'],
  ]) {
    await db
      .collection('products')
      .doc(id)
      .set({
        name,
        category: 'Lençóis',
        price: 9990,
        storePrice: 9990,
        tags: [],
        active: false,
        weightKg: 0.6,
        description: `${name}. Produto de teste do painel.`,
        images: [],
        variants: [{ id: 'v1', size: 'solteiro', fabric: 'Malha', color: '#FFFFFF', colorName: 'Branco' }],
        createdAt: new Date(Date.now() - 86_400_000).toISOString(),
        updatedAt: new Date().toISOString(),
      });
  }
  // Estoque só para as etiquetas das peças (etiquetas.spec.ts), longe das compras.
  await db
    .collection('inventory')
    .doc('m1_v1')
    .set({
      sku: 'm1_v1',
      productId: 'm1',
      variant: { id: 'v1', size: 'solteiro', fabric: 'Malha', color: '#FFFFFF' },
      quantity: 5,
      reserved: 0,
      lowStockThreshold: 0,
      history: [],
    });
  await db.collection('maintenance').doc('status').set({ active: false });
  // Nota do Google como o workflow "Google · nota da loja" grava (selo do rodapé).
  await db.collection('settings').doc('googleRating').set({
    placeId: 'e2e',
    name: 'Mikma Lençóis',
    rating: 4.9,
    userRatingCount: 37,
    mapsUri: 'https://maps.google.com/?cid=1',
    updatedAt: FieldValue.serverTimestamp(),
  });
  await db.collection('settings').doc('store').set(
    {
      storeName: 'Mikma Lençóis',
      storeCity: 'Blumenau',
      storeState: 'SC',
      storeCep: '89010100',
      storePhone: '47999990000',
      originCep: '89042300',
      storeCnpj: '05.338.341/0001-95',
      storeAddress: 'Rua da Fábrica',
      storeNumber: '100',
      storeNeighborhood: 'Itoupava Central',
      storeEmail: 'contato@e2e.mikma',
      abacatePaySandboxMode: false,
      pixDiscountThresholdCents: 0,
      // Prazos dos testes = prazo do contrato (sem dia extra para postar).
      handlingDays: 0,
    },
    { merge: true },
  );

  // Coordenadas dos CEPs dos testes já no cache: a distância até a loja sai
  // daqui, sem consultar ViaCEP e Nominatim de verdade.
  const coords = {
    89042300: [-26.8778, -49.0889],
    89010000: [-26.9194, -49.0661],
    '01310100': [-23.5647, -46.6527],
    '04538133': [-23.5868, -46.6822],
  };
  for (const [cep, [lat, lng]] of Object.entries(coords)) {
    await db
      .collection('geocache')
      .doc(cep)
      .set({ cep, lat, lng, cachedAt: new Date().toISOString(), expireAt: new Date(Date.now() + 30 * 86_400_000) });
  }

  const uids = {};
  for (const [key, u] of Object.entries(USERS)) {
    let user;
    try {
      user = await auth.getUserByEmail(u.email);
    } catch {
      user = await auth.createUser({ email: u.email, password: u.password, displayName: u.name, emailVerified: true });
    }
    await auth.setCustomUserClaims(user.uid, { role: u.role });
    await db
      .collection('users')
      .doc(user.uid)
      .set(
        {
          uid: user.uid,
          name: u.name,
          email: u.email,
          role: u.role,
          cpf: u.cpf ?? '52998224725',
          phone: '47999990000',
          lgpdConsent: { date: new Date().toISOString(), version: '1' },
          createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
          address: u.address ?? {
            cep: '89010000',
            street: 'Rua XV de Novembro',
            number: '100',
            neighborhood: 'Centro',
            city: 'Blumenau',
            state: 'SC',
          },
        },
        { merge: true },
      );
    await db
      .collection('carts')
      .doc(user.uid)
      .set({ items: [], couponCode: null, updatedAt: new Date().toISOString() });
    uids[key] = user.uid;
  }
  return uids;
}
