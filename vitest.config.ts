import path from 'path';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'workers/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // 'server-only' só passa na condição react-server do Next; nos testes
      // (node puro) vira o módulo vazio do próprio pacote.
      'server-only': path.resolve(__dirname, './node_modules/server-only/empty.js'),
    },
  },
});
