#!/usr/bin/env bash
# Publica a ponte dos Correios no Cloud Run de São Paulo (ver server.mjs).
#
# Primeira vez: rodar no Cloud Shell do Google Cloud, com a conta dona do
# projeto. Cria a conta sem papéis da ponte, publica e dá ao GitHub acesso
# só a este serviço (para as próximas versões saírem pelo workflow
# correios-ponte.yml, que roda este mesmo script).
set -euo pipefail

P=mikma-lencois
R=southamerica-east1
S=correios-ponte
CONTA="$S@$P.iam.gserviceaccount.com"
GITHUB="firebase-adminsdk-fbsvc@$P.iam.gserviceaccount.com"
SITE="firebase-app-hosting-compute@$P.iam.gserviceaccount.com"
cd "$(dirname "$0")"
gcloud config set project "$P" >/dev/null

if [ -z "${GITHUB_ACTIONS:-}" ]; then
  gcloud iam service-accounts describe "$CONTA" >/dev/null 2>&1 \
    || gcloud iam service-accounts create "$S" --display-name="Ponte dos Correios (sem papéis)"
fi

# O código vai numa variável e roda na imagem oficial do Node: sem build e
# sem imagem guardada no projeto.
node -e 'console.log("PONTE_JS: " + JSON.stringify(require("fs").readFileSync("server.mjs", "utf8")))' > /tmp/ponte-env.yaml
gcloud run deploy "$S" --region="$R" --quiet \
  --image=docker.io/library/node:24-alpine \
  --command=sh --args='^|^-c|printf %s "$PONTE_JS" > /tmp/ponte.mjs && exec node /tmp/ponte.mjs' \
  --env-vars-file=/tmp/ponte-env.yaml \
  --service-account="$CONTA" \
  --no-allow-unauthenticated \
  --min-instances=0 --max-instances=2 --concurrency=40 \
  --cpu=1 --memory=256Mi --timeout=60 --cpu-throttling

# Quem pode chamar: o site e o teste do GitHub.
for c in "$SITE" "$GITHUB"; do
  gcloud run services add-iam-policy-binding "$S" --region="$R" \
    --member="serviceAccount:$c" --role=roles/run.invoker >/dev/null
  echo "pode chamar: $c"
done

if [ -z "${GITHUB_ACTIONS:-}" ]; then
  # O GitHub atualiza só este serviço, rodando com a conta da ponte.
  gcloud run services add-iam-policy-binding "$S" --region="$R" \
    --member="serviceAccount:$GITHUB" --role=roles/run.admin >/dev/null
  gcloud iam service-accounts add-iam-policy-binding "$CONTA" \
    --member="serviceAccount:$GITHUB" --role=roles/iam.serviceAccountUser >/dev/null
  echo "GitHub pode atualizar a ponte"
fi

echo "Ponte no ar: $(gcloud run services describe "$S" --region="$R" --format='value(status.url)')"
