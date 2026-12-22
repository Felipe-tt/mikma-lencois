import type { Config } from 'tailwindcss'

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      fontFamily: {
        sans:    ['var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
        display: ['var(--font-dm-serif)', 'DM Serif Display', 'Georgia', 'serif'],
        mono:    ['ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        // Cada token é uma CSS variable (definida em globals.css) para que o
        // dark mode troque a paleta inteira sem precisar de `dark:` em todo
        // componente. O modificador de opacidade (ex: bg-ink/80) continua
        // funcionando graças ao formato "R G B" + `<alpha-value>`.
        ink:       'rgb(var(--c-ink) / <alpha-value>)',
        'ink-80':  'rgb(var(--c-ink) / 0.8)',
        paper:     'rgb(var(--c-paper) / <alpha-value>)',
        warm:      'rgb(var(--c-warm) / <alpha-value>)',
        'warm-d':  'rgb(var(--c-warm-d) / <alpha-value>)',
        linen:     'rgb(var(--c-linen) / <alpha-value>)',
        clay:      'rgb(var(--c-clay) / <alpha-value>)',
        'clay-d':  'rgb(var(--c-clay-d) / <alpha-value>)',
        'clay-l':  'rgb(var(--c-clay-l) / <alpha-value>)',
        mist:      'rgb(var(--c-mist) / <alpha-value>)',
        'mist-d':  'rgb(var(--c-mist-d) / <alpha-value>)',
        mid:       'rgb(var(--c-mid) / <alpha-value>)',
        faint:     'rgb(var(--c-faint) / <alpha-value>)',
        'faint-l': 'rgb(var(--c-faint-l) / <alpha-value>)',
      },
      fontSize: {
        '2xs': ['0.65rem',  { lineHeight: '1rem' }],
        '3xs': ['0.525rem', { lineHeight: '0.75rem' }],
      },
      maxWidth: {
        '8xl': '88rem',
      },
      boxShadow: {
        'card':       '0 1px 2px 0 rgba(12,11,9,0.05)',
        'card-hover': '0 4px 24px 0 rgba(12,11,9,0.09)',
        'modal':      '0 24px 64px 0 rgba(12,11,9,0.18)',
        'float':      '0 2px 12px 0 rgba(12,11,9,0.08)',
        'inset-top':  'inset 0 1px 0 0 #E4DED5',
      },
      // Escala de movimento: os valores ficam em globals.css (--motion-*,
      // --ease-*), aqui só os nomes para usar nas classes.
      transitionDuration: {
        '150': '150ms',
        '250': '250ms',
        '400': '400ms',
        'press': 'var(--motion-press)',
        'micro': 'var(--motion-micro)',
        'enter': 'var(--motion-enter)',
        'exit':  'var(--motion-exit)',
        'toast': 'var(--motion-toast)',
      },
      transitionTimingFunction: {
        'smooth':   'cubic-bezier(0.4, 0, 0.2, 1)',
        'spring':   'cubic-bezier(0.34, 1.56, 0.64, 1)',
        'out':      'cubic-bezier(0.0, 0, 0.2, 1)',
        'enter':    'var(--ease-enter)',
        'exit':     'var(--ease-exit)',
        'standard': 'var(--ease-standard)',
      },
      keyframes: {
        fadeUp:   { '0%': { opacity: '0', transform: 'translateY(8px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        heroZoom: { '0%': { transform: 'scale(1.06)' }, '100%': { transform: 'scale(1)' } },
        fadeDown: { '0%': { opacity: '0', transform: 'translateY(-8px)'  }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        fadeIn:   { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        slideIn:  { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(0)' } },
        slideUp:  { '0%': { transform: 'translateY(100%)' }, '100%': { transform: 'translateY(0)' } },
        scaleIn:  { '0%': { opacity: '0', transform: 'scale(0.96)' }, '100%': { opacity: '1', transform: 'scale(1)' } },
      },
      animation: {
        // Entradas desaceleram (ease-enter) e ficam na faixa de painel: o
        // fade-up de 0,5s deixava avisos (toast) e seções "atrasados".
        // Seções e blocos grandes entram em 320ms; avisos (toast, recado
        // curto, barra de salvar) usam toast-in, mais curto (--motion-toast).
        'fade-up':   'fadeUp 320ms cubic-bezier(0.16,1,0.3,1) both',
        'toast-in':  'fadeUp var(--motion-toast) var(--ease-enter) both',
        'hero-zoom': 'heroZoom 1.8s cubic-bezier(0.22,1,0.36,1) both',
        'fade-down': 'fadeDown 0.28s cubic-bezier(0.4,0,0.2,1) both',
        'fade-in':   'fadeIn 200ms cubic-bezier(0.16,1,0.3,1) both',
        'slide-in':  'slideIn 0.3s cubic-bezier(0.4,0,0.2,1) both',
        'slide-up':  'slideUp 0.32s cubic-bezier(0.4,0,0.2,1) both',
        'scale-in':  'scaleIn 0.22s cubic-bezier(0.34,1.56,0.64,1) both',
      },
    },
  },
  plugins: [
    function({ addUtilities }: { addUtilities: (u: Record<string, Record<string, string>>) => void }) {
      addUtilities({
        '.scrollbar-none': { 'scrollbar-width': 'none', '-ms-overflow-style': 'none' },
        '.scrollbar-none::-webkit-scrollbar': { display: 'none' },
        '.text-balance': { 'text-wrap': 'balance' },
        '.writing-vertical': { 'writing-mode': 'vertical-rl' },
      });
    },
  ],
}

export default config
