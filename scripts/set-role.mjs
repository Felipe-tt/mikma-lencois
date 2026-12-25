// Define a custom claim "role" de um usuário já cadastrado.
// Rodado só via GitHub Actions (workflow_dispatch), nunca em produção
// automaticamente, é o mecanismo de bootstrap pra criar o primeiro admin,
// já que o app não tem (por design) nenhuma forma de auto-promoção.
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const email = process.env.TARGET_EMAIL;
const role = process.env.TARGET_ROLE;
const VALID_ROLES = new Set(['admin', 'seller', 'buyer']);

if (!email || !role) {
  console.error('TARGET_EMAIL e TARGET_ROLE são obrigatórios.');
  process.exit(1);
}
if (!VALID_ROLES.has(role)) {
  console.error(`Role inválida: "${role}". Use admin, seller ou buyer.`);
  process.exit(1);
}

// Com FIREBASE_PRIVATE_KEY (uso local, .env.local) usa a chave; sem ela, a
// credencial do ambiente (no GitHub Actions, a identidade federada).
const app = initializeApp({
  credential: process.env.FIREBASE_PRIVATE_KEY
    ? cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      })
    : applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT,
});
const auth = getAuth(app);
const db = getFirestore(app);

// Mesmo efeito da tela de equipe (src/app/api/painel/team/route.ts): antes
// o script só trocava o papel. Quem saía por aqui seguia com acesso direto
// ao banco por até 1h e não aparecia (ou não saía) da lista da equipe.
const user = await auth.getUserByEmail(email);
const existingClaims = user.customClaims ?? {};
const wasStaff = existingClaims.role === 'seller' || existingClaims.role === 'admin';
const isStaff = role === 'seller' || role === 'admin';
await auth.setCustomUserClaims(user.uid, { ...existingClaims, role });

// Marca antes de encerrar as sessões: as regras do banco recusam token de
// login anterior a ela (saiu da equipe ou admin que virou vendedor). Nunca
// é apagada: só barra login antigo, e quem volta entra de novo depois dela.
// Apagar devolvia o poder ao token de antes da saída (admin que voltava como
// vendedor seguia admin no banco por até 1h).
if ((wasStaff && !isStaff) || (existingClaims.role === 'admin' && role === 'seller')) {
  await db.collection('staffRevoked').doc(user.uid).set({ at: FieldValue.serverTimestamp(), by: 'set-role' });
}
await auth.revokeRefreshTokens(user.uid);

// Mudança feita pela loja: a marca da conta acompanha (src/lib/auth/authStamp.ts),
// senão o próximo login pedia confirmação por e-mail como se fosse invasão.
const fresh = await auth.getUser(user.uid);
await db
  .collection('auth_stamps')
  .doc(user.uid)
  .set({
    email: (fresh.email ?? '').trim().toLowerCase(),
    validAfter: fresh.tokensValidAfterTime ?? '',
    at: new Date().toISOString(),
  });

if (isStaff) {
  await db
    .collection('team')
    .doc(user.uid)
    .set(
      {
        email: user.email ?? email,
        displayName: user.displayName ?? null,
        role,
        addedBy: 'set-role',
        addedByEmail: null,
        addedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
} else {
  await db.collection('team').doc(user.uid).delete();
  if (wasStaff) {
    // Aparelhos do painel e push de pedidos (lib/staff/staffDevices.ts, forgetStaffDevices).
    await db.collection('staffDevices').doc(user.uid).delete();
    const push = await db.collection('pushTokens').where('uid', '==', user.uid).get();
    await Promise.all(push.docs.map(d => d.ref.delete()));
  }
}

// Sem e-mail nem uid: o log do Actions é público.
console.log(`OK: a conta agora tem role="${role}".`);
console.log('As sessões dessa conta foram encerradas: a pessoa entra de novo para o papel novo valer.');
