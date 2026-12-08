#!/usr/bin/env bash
# Limpa o HTML da loja guardado na borda da Cloudflare logo depois de uma
# versão nova (ou de um rollback) entrar no ar. O HTML antigo aponta para
# arquivos JS do build anterior, que o App Hosting já não tem: quem pegava
# essa cópia via a loja sem JS (sem carrinho) por até 12 minutos.
# Limpa só o que tem a etiqueta "html" (Cache-Tag do src/proxy.ts); se o
# plano não aceitar, limpa tudo. Nunca falha o workflow.
set -uo pipefail
CF=https://api.cloudflare.com/client/v4
[ -n "${CF_TOKEN:-}" ] || { echo "::warning::sem CLOUDFLARE_API_TOKEN: cache da borda não foi limpo"; exit 0; }
api() { curl -sS -m 20 -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" "$@"; }
zone=$(api "$CF/zones?name=mikma.com.br" | jq -r '.result[0].id // empty')
[ -n "$zone" ] || { echo "::warning::zona mikma.com.br não encontrada: cache da borda não foi limpo"; exit 0; }
if api -X POST "$CF/zones/$zone/purge_cache" --data '{"tags":["html"]}' | jq -e '.success' >/dev/null; then
  echo "HTML da borda limpo (etiqueta html)"
elif api -X POST "$CF/zones/$zone/purge_cache" --data '{"purge_everything":true}' | jq -e '.success' >/dev/null; then
  echo "Cache da borda limpo (tudo)"
else
  echo "::warning::a Cloudflare recusou limpar o cache (token sem a permissão Cache Purge?)"
fi
exit 0
