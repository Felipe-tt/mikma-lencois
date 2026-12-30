<div align="center">
  <img src="public/logo-clay.png" alt="Mikma Lençóis" width="180" />

  # Mikma Lençóis

  Loja própria de lençóis, fronhas e jogos de lençol em malha 100% algodão, direto da fábrica em Blumenau (SC).

  [![Deploy](https://github.com/Felipe-tt/mikma-lencois/actions/workflows/deploy.yml/badge.svg)](https://github.com/Felipe-tt/mikma-lencois/actions/workflows/deploy.yml)
  [![CI Checks](https://github.com/Felipe-tt/mikma-lencois/actions/workflows/ci-checks.yml/badge.svg)](https://github.com/Felipe-tt/mikma-lencois/actions/workflows/ci-checks.yml)
  [![CodeQL](https://github.com/Felipe-tt/mikma-lencois/actions/workflows/codeql.yml/badge.svg)](https://github.com/Felipe-tt/mikma-lencois/actions/workflows/codeql.yml)
  [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/Felipe-tt/mikma-lencois/badge)](https://scorecard.dev/viewer/?uri=github.com/Felipe-tt/mikma-lencois)
  <br />
  ![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
  ![React](https://img.shields.io/badge/React-19-149eca?logo=react)
  ![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript)
  ![Firebase](https://img.shields.io/badge/Firebase-Firestore%20%7C%20Auth%20%7C%20Storage-orange?logo=firebase)
  ![Cloudflare](https://img.shields.io/badge/Cloudflare-WAF%20%7C%20CDN%20%7C%20Workers-f38020?logo=cloudflare)

  **[mikma.com.br](https://mikma.com.br)**
</div>

---

## Sumário

- [Como é por dentro](#como-é-por-dentro)
- [O caminho de uma compra](#o-caminho-de-uma-compra)
- [O lençol da tela de login](#o-lençol-da-tela-de-login)
- [Rodando na sua máquina](#rodando-na-sua-máquina)
- [Testes](#testes)
- [Onde fica cada coisa](#onde-fica-cada-coisa)
- [Publicação](#publicação)
- [Segurança](#segurança)
- [Licença](#licença)

<table>
  <tr>
    <td><img src="docs/img/inicio.jpg" alt="Página inicial da loja no computador" /></td>
    <td><img src="docs/img/entrar.jpg" alt="Tela de login com o fundo de tecido iluminado pela janela" /></td>
  </tr>
</table>

## Como é por dentro

Um único projeto Next.js cuida da loja, do painel e das APIs. Os dados ficam no Firestore, e a Cloudflare atende o visitante antes de o servidor ser acordado.

```mermaid
flowchart LR
    V([Visitante]) --- CF[Cloudflare<br/>cache e filtro]
    CF --- N[Next.js 16<br/>loja, painel e APIs]
    N --- FS[(Firestore)]
    N --- AU[Auth e Storage]
    N --- EX[Pagamento, frete,<br/>nota fiscal e e-mail]
```

As páginas da loja saem prontas do cache. Estoque, sessão e carrinho entram depois, com a página já na tela (o [Partial Prerendering](https://nextjs.org/docs/app/getting-started/cache-components) do Next.js).

| Parte | Feita com |
|---|---|
| Interface | React 19 com React Compiler, Tailwind CSS 4, View Transitions, WebGL |
| Servidor | Next.js 16 no Firebase App Hosting, Zod nas APIs |
| Dados | Firestore, Firebase Auth e Storage, com regras por papel |
| Login | Senha, Google e passkey (WebAuthn) |
| Borda | Cloudflare com cache de HTML, Turnstile e Workers |
| Testes | Vitest, fast-check, emuladores do Firebase e Playwright |

## O caminho de uma compra

O carrinho pertence ao navegador, então nada do que ele diz sobre valores é aceito. Na hora de fechar, o servidor lê o carrinho de novo e refaz a conta inteira a partir do catálogo.

```mermaid
sequenceDiagram
    actor C as Cliente
    participant S as Servidor
    participant B as Firestore
    participant P as Pagamento
    C->>S: fechar pedido
    S->>B: relê carrinho, catálogo e cupom
    S->>S: recalcula preço e frete
    S->>B: reserva o estoque e cria o pedido (uma transação)
    S->>P: gera a cobrança
    P-->>C: QR Code do PIX ou resultado do cartão
    P->>S: aviso de pagamento assinado
    S->>B: confirma e baixa o estoque (uma transação)
    B-->>C: a tela muda sozinha
```

Alguns casos que esse desenho resolve:

- **Duas pessoas disputam a última peça.** A reserva e o pedido são gravados juntos. Quem chega depois recebe o aviso antes de pagar.
- **O aviso de pagamento chega repetido.** A confirmação só vale para pedido ainda pendente, e o segundo aviso não muda nada.
- **O PIX vence.** A reserva volta para o estoque e a peça fica livre para outra pessoa.
- **O frete vem adulterado.** Do navegador só se aceita qual transportadora foi escolhida. O valor é cotado outra vez.

O código está em [`src/lib/orders`](src/lib/orders), a começar por [`placeOrder.ts`](src/lib/orders/placeOrder.ts) e [`confirmPayment.ts`](src/lib/orders/confirmPayment.ts).

## O lençol da tela de login

O fundo do login é um tecido desenhado em WebGL, sem biblioteca 3D. A luz que entra pela janela segue a posição do sol naquele momento, e à noite vira outra. A cada passo do formulário, um sopro de vento atravessa o pano, desfia o texto antigo e tece o novo.

O formulário não depende de nada disso. A cena só carrega depois da primeira pintura, diminui o trabalho em celular fraco e respeita quem pediu menos movimento no sistema. Está em [`src/app/(auth)/_conta/cena`](src/app/%28auth%29/_conta/cena).

## Rodando na sua máquina

Você precisa do Node 24 e do Java 25, que os emuladores do Firebase usam. Conta no Firebase não é necessária.

```bash
git clone https://github.com/Felipe-tt/mikma-lencois.git
cd mikma-lencois
npm install
cp .env.example .env.local
```

No `.env.local`, preencha:

```bash
NEXT_PUBLIC_FIREBASE_EMULATORS=1
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-mikma
NEXT_PUBLIC_FIREBASE_API_KEY=fake-api-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=localhost
FIREBASE_PROJECT_ID=demo-mikma
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
```

O Firebase Admin pede uma chave até com os emuladores. Este comando cria uma descartável e já grava no arquivo:

```bash
node -e "const k=require('crypto').generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});console.log('FIREBASE_CLIENT_EMAIL=local@demo-mikma.iam.gserviceaccount.com\nFIREBASE_PRIVATE_KEY=\"'+k.trim().replace(/\n/g,'\\\\n')+'\"')" >> .env.local
```

Agora, um terminal para cada comando:

```bash
npx firebase emulators:start --only auth,firestore --project demo-mikma
npm run dev
```

A loja abre em `http://localhost:3000`, com o catálogo vazio, e os dados aparecem em `http://localhost:4000`. Para entrar no painel, crie uma conta pelo site e dê a ela o papel de admin:

```bash
set -a; source .env.local; set +a
TARGET_EMAIL=voce@exemplo.com TARGET_ROLE=admin node scripts/set-role.mjs
```

Saia, entre de novo e abra `/painel`.

As integrações são opcionais. Sem a chave de uma delas, só aquela parte fica desligada. O [`.env.example`](.env.example) explica cada variável.

## Testes

```bash
npm run typecheck   # tipos
npm run lint        # ESLint
npm test            # unidade e propriedade
npm run test:rules  # regras do banco, no emulador
npm run e2e         # a loja inteira no navegador
```

O `e2e` compila a versão de produção e compra de verdade: põe no carrinho, paga, despacha, troca e devolve, contra os emuladores e serviços simulados. Também confere acessibilidade, o que acontece quando a internet cai no meio e um limite de peso e velocidade por página.

Para trabalhar num teste só:

```bash
E2E_ARGS="compra.spec.ts" npm run e2e                    # um arquivo
E2E_SKIP_BUILD=1 E2E_ARGS="compra.spec.ts" npm run e2e   # sem compilar de novo
E2E_KEEP=1 npm run e2e                                   # deixa a loja no ar no fim
```

No GitHub eles rodam em 10 máquinas ao mesmo tempo. Um teste novo entra na divisão sozinho ([`e2e/partes.mjs`](e2e/partes.mjs)).

## Onde fica cada coisa

```
src/
  app/(shop)      loja
  app/(auth)      login e cadastro
  app/painel      painel
  app/api         APIs
  components      componentes de tela
  lib             regras de negócio e integrações
  proxy.ts        roda antes de cada página
e2e/              testes no navegador e serviços simulados
workers/          Workers da Cloudflare
scripts/          manutenção
*.rules           quem pode ler e gravar cada dado
```

As regras de negócio ficam em `src/lib`, fora dos componentes. O teste de unidade fica ao lado do arquivo que ele testa.

## Publicação

Todo merge na `main` vai para o ar. O pull request só entra com os testes verdes, e uma versão que derrube o site é trocada pela anterior sem ninguém precisar agir.

Mensagens de commit são em português, com assunto de até 72 caracteres. Para conferir antes de enviar:

```bash
bash scripts/repo-checks.sh origin/main HEAD
```

## Segurança

Achou uma falha? Não abra issue. O caminho está em [SECURITY.md](SECURITY.md).

## Licença

O código está aberto para leitura, mas não é software livre. Todos os direitos reservados, nos termos da [LICENSE](LICENSE).
