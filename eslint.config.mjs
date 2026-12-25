import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import prettier from 'eslint-config-prettier';
import tailwind from 'eslint-plugin-better-tailwindcss';
import checkFile from 'eslint-plugin-check-file';
import importPlugin from 'eslint-plugin-import';
import tseslint from 'typescript-eslint';

// Padrões do eslint-plugin-check-file, para compor exceções nas rotas do Next.
const CAMEL = '+([a-z])*([a-z0-9])*([A-Z]*([a-z0-9]))';
const PASCAL = '*([A-Z]*([a-z0-9]))';

const eslintConfig = [
  ...nextCoreWebVitals,
  {
    ignores: ['.next/**', 'node_modules/**', 'public/**', 'coverage/**', 'vendor/**'],
  },
  {
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    rules: {
      '@next/next/no-img-element': 'off',
      // Regras do React Compiler (eslint-plugin-react-hooks 7) valendo como
      // erro: o código está limpo e elas não podem voltar. Exceção legítima
      // (ex.: buscar dados ao abrir) leva eslint-disable com o motivo.
      'react-hooks/set-state-in-effect': 'error',
      'react-hooks/immutability': 'error',
      'react-hooks/refs': 'error',
      'react-hooks/purity': 'error',
    },
  },
  {
    // Classes do Tailwind: ordem padrão (corrige sozinho com --fix), sem
    // classe repetida, conflitante, obsoleta do v3 ou que não existe.
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'better-tailwindcss': tailwind },
    settings: {
      'better-tailwindcss': { entryPoint: 'src/app/globals.css', detectComponentClasses: true },
    },
    rules: {
      'better-tailwindcss/enforce-consistent-class-order': 'error',
      'better-tailwindcss/no-duplicate-classes': 'error',
      'better-tailwindcss/no-conflicting-classes': 'error',
      'better-tailwindcss/no-deprecated-classes': 'error',
      'better-tailwindcss/no-unnecessary-whitespace': 'error',
      // Classes de CSS puro (fora do @layer, o plugin não enxerga): as do
      // globals.css, as de <style> da própria página (manutenção, mapa,
      // entrega) e o gancho do teste e2e do botão do WhatsApp.
      'better-tailwindcss/no-unknown-classes': [
        'error',
        {
          ignore: [
            '^mnt-',
            '^mapa-',
            '^sd-',
            '^mfa-',
            '^leitor-',
            '^overlay-',
            '^paid-',
            '^staff-insight-',
            '^natal-',
            '^fda-',
            '^animate-(badge-bump|heart-pop|drawer-item|pulse-subtle|measure-in)$',
            '^(theme-locked|cookie-glass|nav-progress|is-on|wa-float|etiquetas-impressao)$',
          ],
        },
      ],
    },
  },
  {
    // Convenção do código: imports em ordem, tipos declarados de um jeito só
    // e JSX sem ruído. Tudo aqui tem correção automática (npx eslint --fix).
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    plugins: { import: importPlugin },
    rules: {
      'import/first': 'error',
      'import/newline-after-import': 'error',
      'import/no-duplicates': 'error',
      'import/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', ['parent', 'sibling', 'index']],
          pathGroups: [{ pattern: '@/**', group: 'internal' }],
          pathGroupsExcludedImportTypes: ['builtin'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'react/jsx-curly-brace-presence': ['error', { props: 'never', children: 'never' }],
      'react/jsx-no-useless-fragment': ['error', { allowExpressions: true }],
      'react/self-closing-comp': 'error',
    },
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/array-type': ['error', { default: 'array-simple' }],
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
      // `typeof import('x')` segue liberado: é o jeito do vi.importActual e
      // do import dinâmico tipado (lazyDb, niimbot).
      '@typescript-eslint/consistent-type-imports': ['error', { disallowTypeAnnotations: false }],
      // Variável, import ou tipo sem uso é erro. Argumento antes do último
      // usado pode ficar (assinatura de callback); `_` na frente marca o que
      // é ignorado de propósito.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    // Nomes de arquivo e pasta: componente em PascalCase.tsx, hook useAlgo
    // em src/lib/hooks, o resto camelCase; camada no sufixo (.server.ts,
    // .client.ts). Comandos (e2e, scripts e workers) e pastas em kebab-case.
    // Rotas do Next seguem o padrão do App Router.
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    plugins: { 'check-file': checkFile },
    rules: {
      'check-file/filename-naming-convention': [
        'error',
        {
          'src/components/**/*.tsx': 'PASCAL_CASE',
          'src/components/**/*.ts': 'CAMEL_CASE',
          'src/lib/hooks/*.{ts,tsx}': 'use+([A-Z])*([a-zA-Z0-9])',
          'src/lib/!(hooks)/**/*.{ts,tsx,mjs}': 'CAMEL_CASE',
          'src/lib/*.{ts,tsx,mjs}': 'CAMEL_CASE',
          'src/{test,types}/**/*.ts': 'CAMEL_CASE',
          'src/*.ts': `@(instrumentation-client|${CAMEL})`,
          'src/app/**/*.{ts,tsx}': `@(not-found|global-error|globals-dark|${CAMEL}|${PASCAL})`,
          '{e2e,scripts,workers}/**/*.{ts,mjs,js}': 'KEBAB_CASE',
        },
        { ignoreMiddleExtensions: true },
      ],
      'check-file/filename-blocklist': [
        'error',
        {
          'src/*/**/*@(Client|Server|Servidor|-client|-server).{ts,tsx}': '*.@(client|server).ts',
          'src/{app,components}/**/use[A-Z]*.{ts,tsx}': 'src/lib/hooks/use*.ts',
          'src/lib/use[A-Z]*.{ts,tsx}': 'src/lib/hooks/use*.ts',
          'src/lib/!(hooks)/**/use[A-Z]*.{ts,tsx}': 'src/lib/hooks/use*.ts',
        },
      ],
      'check-file/folder-naming-convention': [
        'error',
        {
          'src/!(app)/**/': 'KEBAB_CASE',
          'src/app/**/': 'NEXT_JS_APP_ROUTER_CASE',
          '{e2e,scripts,workers}/**/': 'KEBAB_CASE',
        },
        { ignoreWords: ['firebase-messaging-sw.js'] },
      ],
    },
  },
  // Por último: desliga as regras de estilo que o Prettier já decide.
  prettier,
  {
    // O eslint-config-prettier desliga o curly. Na forma multi-line (Airbnb)
    // ele não briga com o Prettier: `if (x) return;` numa linha pode, corpo na
    // linha de baixo leva chaves.
    rules: { curly: ['error', 'multi-line'] },
  },
];

export default eslintConfig;
