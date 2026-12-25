import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import prettier from 'eslint-config-prettier';
import tailwind from 'eslint-plugin-better-tailwindcss';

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
  // Por último: desliga as regras de estilo que o Prettier já decide.
  prettier,
];

export default eslintConfig;
