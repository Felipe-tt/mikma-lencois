# node-gyp vazio

O `package.json` troca o `node-gyp` das dependências (libxmljs2, re2) por este
pacote vazio. Na hora de compilar, o `node-gyp rebuild` desses pacotes cai no
node-gyp que vem dentro do próprio npm, que não entra no `package-lock.json`.

Motivo: o node-gyp do registro (até o 13.1.0) só funciona com o `tar` 7, que
tem 20 falhas conhecidas (alertas do Dependabot e nota 0 em Vulnerabilities no
Scorecard). Sem ele, o projeto usa só o `tar` 8, sem essas falhas.

Pode voltar ao normal quando o node-gyp publicado aceitar o `tar` 8.
