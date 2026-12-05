/**
 * src/lib/uber-direct.ts
 * Cliente Uber Direct baseado no OpenAPI oficial (openapi.json).
 *
 * CREDENCIAIS (configurar como GitHub Secrets, nunca no Firestore, que tem
 * leitura pública em /settings):
 *   Produção:
 *     UBER_DIRECT_CLIENT_ID / UBER_DIRECT_CLIENT_SECRET / UBER_DIRECT_CUSTOMER_ID
 *   Teste/sandbox (app separado no painel Uber Direct → "Mudar para teste"):
 *     UBER_DIRECT_SANDBOX_CLIENT_ID / UBER_DIRECT_SANDBOX_CLIENT_SECRET / UBER_DIRECT_SANDBOX_CUSTOMER_ID
 *
 * Qual ambiente é usado em cada chamada é decidido pelo toggle
 * settings.uberDirectSandboxMode (editável em /painel/configuracoes), cada
 * função abaixo recebe `sandbox: boolean` explicitamente, não lê de env var
 * fixa, pra poder trocar sem novo deploy.
 */

import { adminDb } from '@/lib/firebase/admin';

// Auth URL conforme securitySchemes.direct_auth.flows.clientCredentials.tokenUrl
// do OpenAPI, a Uber usa o MESMO endpoint de auth para teste e produção;
// só o app (client_id/secret) e a API_BASE mudam por ambiente.
const AUTH_URL = 'https://auth.uber.com/oauth/v2/token';

function apiBase(sandbox: boolean): string {
  return sandbox ? 'https://sandbox-api.uber.com/v1' : 'https://api.uber.com/v1';
}

type UberDirectCreds = { clientId?: string; clientSecret?: string; customerId?: string; webhookSecret?: string };

// Le do secret consolidado (UBER_DIRECT_CREDS / UBER_DIRECT_SANDBOX_CREDS,
// 1 JSON por ambiente). As 8 vars separadas antigas (UBER_DIRECT_CLIENT_ID
// etc) foram apagadas do Secret Manager, nao existe mais fallback pra elas.
function credentials(sandbox: boolean): UberDirectCreds {
  const raw = sandbox ? process.env.UBER_DIRECT_SANDBOX_CREDS : process.env.UBER_DIRECT_CREDS;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as UberDirectCreds;
  } catch {
    console.error('UBER_DIRECT_CREDS/SANDBOX: JSON invalido');
    return {};
  }
}

/** Webhook secret do ambiente pedido (usado por uber-webhook/route.ts) */
export function uberDirectWebhookSecret(sandbox: boolean): string | undefined {
  return credentials(sandbox).webhookSecret;
}

/** true se as credenciais do ambiente pedido estiverem configuradas */
export function uberDirectConfigured(sandbox: boolean): boolean {
  const c = credentials(sandbox);
  return !!(c.clientId && c.clientSecret && c.customerId);
}

// ── Token OAuth2 ──────────────────────────────────────────────────────────────

export async function getUberToken(sandbox: boolean): Promise<string> {
  const { clientId, clientSecret } = credentials(sandbox);
  if (!clientId || !clientSecret) {
    throw new Error(
      sandbox
        ? 'UBER_DIRECT_SANDBOX_CLIENT_ID / UBER_DIRECT_SANDBOX_CLIENT_SECRET não configurados'
        : 'UBER_DIRECT_CLIENT_ID / UBER_DIRECT_CLIENT_SECRET não configurados'
    );
  }

  // Cache separado por ambiente, nunca reaproveita token de teste em
  // produção nem vice-versa.
  const cacheDoc = sandbox ? 'uber_token_sandbox' : 'uber_token_prod';

  try {
    const snap = await adminDb.collection('_cache').doc(cacheDoc).get();
    if (snap.exists) {
      const d = snap.data()!;
      if (d.token && d.expiresAt && Date.now() < d.expiresAt - 60_000) return d.token as string;
    }
  } catch { /* cache miss */ }

  const res = await fetch(AUTH_URL, {
    method:  'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body:    new URLSearchParams({
      client_id:     clientId,
      client_secret: clientSecret,
      grant_type:    'client_credentials',
      scope:         'eats.deliveries',
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    // Log completo pra abrir chamado em https://t.uber.com/integration-support
    // (developer.uber.com/docs/deliveries/support), a Uber pede o request-id
    // e o horário exatos da chamada que falhou, sem isso o suporte não acha
    // o log deles do lado de lá.
    const requestId = res.headers.get('x-uber-trace-id') ?? res.headers.get('x-request-id') ?? 'n/a';
    console.warn('[uber-direct] OAuth falhou, detalhes p/ chamado de suporte Uber:', {
      status:     res.status,
      requestId,
      timestamp:  new Date().toISOString(),
      sandbox,
      authUrl:    AUTH_URL,
      clientIdPrefix: clientId.slice(0, 6) + '…',
      body:       err.slice(0, 500),
    });
    throw new Error(`Uber Direct OAuth falhou (${sandbox ? 'sandbox' : 'produção'}): ${res.status} ${err.slice(0, 200)}${requestId !== 'n/a' ? ` (request-id: ${requestId})` : ''}`);
  }

  const data      = await res.json();
  const token     = data.access_token as string;
  const expiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
  adminDb.collection('_cache').doc(cacheDoc).set({ token, expiresAt }).catch(() => {});
  return token;
}

// ── Formato de endereço ───────────────────────────────────────────────────────
// A API Uber Direct exige um JSON STRING escapado no campo pickup_address /
// dropoff_address, NÃO uma string de texto puro.
// Exemplo: "{\"street_address\":[\"Rua XV de Novembro, 234\"],\"city\":\"Blumenau\",
//            \"state\":\"SC\",\"zip_code\":\"89010400\",\"country\":\"BR\"}"

interface UberAddressInput {
  street:       string;   // logradouro
  number?:      string;
  complement?:  string;
  neighborhood?: string;  // bairro
  city:         string;
  state:        string;   // sigla, ex: "SC"
  zipCode:      string;
  country?:     string;   // padrão "BR"
}

export function buildUberAddress(a: UberAddressInput): string {
  // Linha 1: rua e número (o que a Uber geocodifica). Linha 2, como no
  // exemplo da doc ("Apt. 5"): complemento e bairro, que o entregador lê.
  const clean = (v?: string) => v?.trim() || '';
  const streetLine = [clean(a.street), clean(a.number)].filter(Boolean).join(', ');
  const line2 = [clean(a.complement), clean(a.neighborhood)].filter(Boolean).join(' - ');
  return JSON.stringify({
    street_address: line2 ? [streetLine, line2] : [streetLine],
    city:           a.city,
    state:          a.state,
    zip_code:       a.zipCode.replace(/\D/g, ''),
    country:        a.country ?? 'BR',
  });
}

// ── Formatar telefone para E.164 (+55...) ────────────────────────────────────

export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('55')) return `+${digits}`;
  return `+55${digits}`;
}

// ── Quote ─────────────────────────────────────────────────────────────────────

interface UberQuoteResult {
  quoteId:      string;
  feeCents:     number;  // sempre em centavos (integer)
  expiresAt:    string;  // ISO
  dropoffEta?:  string;  // ISO, previsão de entrega
  durationMin?: number;  // minutos estimados
}

/**
 * POST /customers/{customer_id}/delivery_quotes
 * pickup_address e dropoff_address são JSON strings (use buildUberAddress).
 */
export async function uberQuote(
  pickupAddress:  string,  // JSON string
  dropoffAddress: string,  // JSON string
  sandbox:        boolean,
): Promise<UberQuoteResult> {
  const { customerId } = credentials(sandbox);
  if (!customerId) {
    throw new Error(sandbox ? 'UBER_DIRECT_SANDBOX_CUSTOMER_ID não configurado' : 'UBER_DIRECT_CUSTOMER_ID não configurado');
  }

  const token = await getUberToken(sandbox);
  const res   = await fetch(`${apiBase(sandbox)}/customers/${customerId}/delivery_quotes`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body:    JSON.stringify({ pickup_address: pickupAddress, dropoff_address: dropoffAddress }),
    signal:  AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Uber Direct quote falhou: ${res.status} ${err.slice(0, 300)}`);
  }

  const data = await res.json();
  // fee é sempre integer em centavos conforme spec (ex: 600 = R$6,00)
  return {
    quoteId:      data.id ?? '',
    feeCents:     data.fee ?? 0,
    expiresAt:    data.expires ?? new Date(Date.now() + 5 * 60_000).toISOString(),
    dropoffEta:   data.dropoff_eta,
    durationMin:  data.duration,
  };
}

// ── Criar entrega ─────────────────────────────────────────────────────────────

export interface UberManifestItem {
  name:      string;
  quantity:  number;   // inteiro >= 1
  size?:     'small' | 'medium' | 'large' | 'xlarge'; // padrão: small
  price?:    number;   // centavos
  weight?:   number;   // gramas
  /** Centímetros. A Uber prefere medidas a "size" e exige o peso junto. */
  dimensions?: { length: number; height: number; depth: number };
}

/**
 * Peso e caixa de uma unidade para a Uber escolher o veículo certo (a doc
 * prefere medidas a "size"; com medidas, o peso é obrigatório). A caixa é a
 * mesma faixa por peso usada na cotação dos Correios. Sem peso cadastrado,
 * vai como "medium" (sacola), como antes.
 */
export function uberItemSize(weightKg: number | undefined): Pick<UberManifestItem, 'size' | 'weight' | 'dimensions'> {
  if (!weightKg || !Number.isFinite(weightKg) || weightKg <= 0) return { size: 'medium' };
  const box = weightKg <= 2 ? [30, 25, 10] : weightKg <= 4 ? [40, 30, 15] : [50, 40, 20];
  return { weight: Math.max(1, Math.round(weightKg * 1000)), dimensions: { length: box[0], depth: box[1], height: box[2] } };
}

interface UberCreateParams {
  orderId:              string;
  /**
   * Tentativa de despacho do pedido (1, 2, ...). A Uber guarda a chave de
   * idempotência: depois de cancelar uma corrida, chamar de novo com a mesma
   * chave falhava. Cada tentativa nova usa uma chave própria.
   */
  attempt?:             number;
  quoteId?:             string;
  pickupName:           string;
  pickupAddress:        string;  // JSON string (buildUberAddress)
  pickupPhoneNumber:    string;  // E.164
  pickupNotes?:         string;
  dropoffName:          string;
  dropoffAddress:       string;  // JSON string (buildUberAddress)
  dropoffPhoneNumber:   string;  // E.164
  dropoffNotes?:        string;
  manifestItems:        UberManifestItem[];
  manifestTotalValue?:  number;  // centavos, valor total dos itens
  /** Exigências na entrega (doc: dropoff_verification). */
  dropoffVerification?: UberDropoffVerificationRequest;
  /** O que fazer se ninguém receber (doc: undeliverable_action). */
  undeliverableAction?: UberUndeliverableAction;
}

export type UberUndeliverableAction = 'return' | 'leave_at_door';

export interface UberDropoffVerificationRequest {
  picture?: boolean;
  signature_requirement?: { enabled: true; collect_signer_name: boolean; collect_signer_relationship: boolean };
  pincode?: { enabled: true };
}

/** Opções da loja para as exigências da entrega Uber (configurações do painel). */
export interface UberDropoffSettings {
  uberPinEnabled?: boolean;
  uberPinMinCents?: number;
  uberPictureRequired?: boolean;
  uberSignatureRequired?: boolean;
  uberUndeliverableAction?: string;
}

/**
 * Exigências da entrega de um pedido conforme as configurações. Pela doc da
 * Uber, código (PIN) e assinatura não combinam com deixar na porta: com
 * qualquer um dos dois, quem não estiver em casa faz o pacote voltar à loja.
 */
export function uberDropoffRules(s: UberDropoffSettings, itemsCents: number): {
  verification?: UberDropoffVerificationRequest; undeliverableAction: UberUndeliverableAction; pin: boolean;
} {
  const pin = !!s.uberPinEnabled && itemsCents >= Math.max(0, s.uberPinMinCents ?? 0);
  const signature = !!s.uberSignatureRequired;
  const verification: UberDropoffVerificationRequest = {};
  if (s.uberPictureRequired) verification.picture = true;
  if (signature) verification.signature_requirement = { enabled: true, collect_signer_name: true, collect_signer_relationship: false };
  if (pin) verification.pincode = { enabled: true };
  const leave = s.uberUndeliverableAction === 'leave_at_door' && !pin && !signature;
  return {
    ...(Object.keys(verification).length ? { verification } : {}),
    undeliverableAction: leave ? 'leave_at_door' : 'return',
    pin,
  };
}

/** Código de 4 números que a Uber gerou para a entrega (verification_requirements.pincode). */
export function uberPincode(d: { dropoff?: { verification_requirements?: { pincode?: { value?: unknown } } } } | null | undefined): string | undefined {
  const v = d?.dropoff?.verification_requirements?.pincode?.value;
  return typeof v === 'string' && /^\d{4,8}$/.test(v) ? v : undefined;
}

interface UberCreateResult {
  deliveryId:   string;
  trackingUrl:  string;
  feeCents:     number;
  status:       string;
  pickupEta?:   string;
  dropoffEta?:  string;
  pincode?:     string;
}

/**
 * POST /customers/{customer_id}/deliveries
 * Campos OBRIGATÓRIOS: pickup_name, pickup_address, pickup_phone_number,
 *                      dropoff_name, dropoff_address, dropoff_phone_number,
 *                      manifest_items (array)
 */
const attemptKey = (p: Pick<UberCreateParams, 'orderId' | 'attempt'>) => (p.attempt && p.attempt > 1 ? `${p.orderId}-${p.attempt}` : p.orderId);

/**
 * Status 4xx de uma criação de corrida recusada: a Uber respondeu que não
 * criou nada, então a próxima tentativa pode usar uma chave nova. null quando
 * o resultado é incerto (timeout, rede, 5xx) e a corrida pode ter sido criada.
 */
export function uberCreateRejectedStatus(err: unknown): number | null {
  const m = (err instanceof Error ? err.message : String(err)).match(/create delivery falhou: (4\d\d)\b/);
  return m ? Number(m[1]) : null;
}

/** Códigos de erro da Uber (doc da API) com o que a equipe precisa fazer. */
const UBER_ERRORS: Record<string, string> = {
  customer_suspended: 'a conta da Uber Direct está suspensa (confira o pagamento no painel da Uber)',
  customer_blocked: 'a conta da Uber Direct está bloqueada (pode faltar o formulário de imposto no painel da Uber)',
  customer_not_found: 'o Customer ID da Uber está errado nas configurações',
  customer_limited: 'a Uber limitou os pedidos por alguns instantes',
  unauthorized: 'as credenciais da Uber foram recusadas',
  request_timeout: 'a Uber demorou para responder',
  address_undeliverable: 'a Uber não entrega nesse endereço',
  address_undeliverable_limited_couriers: 'não há entregadores da Uber para esse endereço agora',
  couriers_busy: 'todos os entregadores da Uber estão ocupados agora',
  duplicate_delivery: 'já existe uma corrida para este pedido',
  noncancelable_delivery: 'a corrida já não pode ser cancelada',
};

/**
 * Motivo legível de um erro da Uber, sem dados do cliente: o código conhecido
 * traduzido, senão a mensagem da Uber, senão o status.
 */
export function uberErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code = msg.match(/"code"\s*:\s*"([a-z_]{1,80})"/)?.[1];
  if (code && Object.hasOwn(UBER_ERRORS, code)) return UBER_ERRORS[code];
  const status = msg.match(/falhou: (\d{3})/)?.[1];
  const byStatus: Record<string, string> = { '401': 'unauthorized', '402': 'customer_suspended', '403': 'customer_blocked', '408': 'request_timeout', '429': 'customer_limited' };
  if (status && byStatus[status]) return UBER_ERRORS[byStatus[status]];
  const m = msg.match(/"message"\s*:\s*"([^"]{1,160})"/);
  if (m) return m[1];
  if (code) return code;
  return status ? `erro ${status} da Uber` : 'sem resposta da Uber';
}

export async function uberCreateDelivery(params: UberCreateParams, sandbox: boolean): Promise<UberCreateResult> {
  const { customerId } = credentials(sandbox);
  if (!customerId) {
    throw new Error(sandbox ? 'UBER_DIRECT_SANDBOX_CUSTOMER_ID não configurado' : 'UBER_DIRECT_CUSTOMER_ID não configurado');
  }

  const token = await getUberToken(sandbox);

  const body: Record<string, unknown> = {
    // Pickup, OBRIGATÓRIOS
    pickup_name:         params.pickupName,
    pickup_address:      params.pickupAddress,
    pickup_phone_number: params.pickupPhoneNumber,
    // Dropoff, OBRIGATÓRIOS
    dropoff_name:         params.dropoffName,
    dropoff_address:      params.dropoffAddress,
    dropoff_phone_number: params.dropoffPhoneNumber,
    // Manifest, OBRIGATÓRIO (array de itens)
    manifest_items:       params.manifestItems,
    // Referência do pedido (visível para o entregador no app)
    manifest_reference:   params.orderId,
    // external_id e idempotency_key: únicos por tentativa (o mesmo pedido pode
    // ser redespachado depois de cancelar a corrida). A primeira continua só
    // com o id do pedido, como antes.
    external_id:          attemptKey(params),
    idempotency_key:      attemptKey(params),
  };

  if (params.quoteId)             body.quote_id            = params.quoteId;
  if (params.pickupNotes)         body.pickup_notes        = params.pickupNotes.slice(0, 280);
  if (params.dropoffNotes)        body.dropoff_notes       = params.dropoffNotes.slice(0, 280);
  if (params.manifestTotalValue)  body.manifest_total_value = params.manifestTotalValue;
  if (params.dropoffVerification) body.dropoff_verification = params.dropoffVerification;
  if (params.undeliverableAction) body.undeliverable_action = params.undeliverableAction;

  // Sandbox nunca despacha um entregador de verdade, sem isso a entrega
  // ficaria parada em "pending" pra sempre. O Robo Courier (feature oficial
  // de teste da Uber, só funciona em sandbox) simula um entregador de
  // verdade percorrendo pending → pickup → pickup_complete → dropoff →
  // delivered em ~2min30s, cada troca dispara o webhook real pro nosso
  // endpoint (com live_mode:false) — testa o fluxo inteiro (assinatura,
  // atualização do pedido, push, e-mail) sem custar nada e sem exigir
  // nenhuma ação manual. Detalhes: developer.uber.com/docs/deliveries/robocourier
  if (sandbox) {
    body.test_specifications = { robo_courier_specification: { mode: 'auto' } };
  }

  const res = await fetch(`${apiBase(sandbox)}/customers/${customerId}/deliveries`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body:    JSON.stringify(body),
    signal:  AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    // Chave já usada (doc da Uber: 409 duplicate_delivery): a corrida desta
    // tentativa já existe, criada por uma chamada que caiu sem resposta.
    // Devolve essa corrida em vez de falhar: nada de segundo entregador e
    // nada de pedido ou troca travado.
    if (res.status === 409 && /duplicate_delivery/.test(err)) {
      const existing = await findDeliveryByExternalId(customerId, token, String(body.external_id), sandbox).catch(() => null);
      if (existing) return existing;
    }
    throw new Error(`Uber Direct create delivery falhou: ${res.status} ${err.slice(0, 400)}`);
  }

  return toCreateResult(await res.json());
}

type UberDeliveryJson = { id: string; tracking_url?: string; fee?: number; status?: string; pickup_eta?: string; dropoff_eta?: string; external_id?: string;
  dropoff?: { verification_requirements?: { pincode?: { value?: unknown } } } };

function toCreateResult(data: UberDeliveryJson): UberCreateResult {
  return {
    deliveryId:  data.id,
    trackingUrl: data.tracking_url ?? '',
    feeCents:    data.fee ?? 0,
    status:      data.status ?? 'pending',
    pickupEta:   data.pickup_eta,
    dropoffEta:  data.dropoff_eta,
    pincode:     uberPincode(data),
  };
}

/**
 * GET /customers/{customer_id}/deliveries (List Deliveries): procura, nas
 * corridas dos últimos 2 dias, a que tem este external_id. A lista não filtra
 * por external_id, então pagina até 5 páginas de 100.
 */
async function findDeliveryByExternalId(customerId: string, token: string, externalId: string, sandbox: boolean): Promise<UberCreateResult | null> {
  const start = new Date(Date.now() - 2 * 86_400_000).toISOString();
  for (let page = 0; page < 5; page++) {
    const qs = new URLSearchParams({ start_dt: start, limit: '100', offset: String(page * 100) });
    const res = await fetch(`${apiBase(sandbox)}/customers/${customerId}/deliveries?${qs}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000), cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = await res.json() as { data?: UberDeliveryJson[]; next_href?: string };
    const hit = (json.data ?? []).find(d => d.external_id === externalId);
    if (hit) return toCreateResult(hit);
    if (!json.next_href || !json.data?.length) return null;
  }
  return null;
}

type LatLng = { lat?: number; lng?: number };

/** Corrida como a Uber devolve em GET /deliveries/{id} (só o que usamos). */
interface UberDelivery {
  id:            string;
  status?:       string;
  /** Custo da corrida em centavos (o valor final, depois de concluída). */
  fee?:          number;
  /** Corrida de volta criada quando ninguém recebe (doc: related_deliveries). */
  related_deliveries?: { id?: string; relationship?: string }[] | null;
  tracking_url?: string;
  pickup_eta?:   string;
  dropoff_eta?:  string;
  courier?: {
    name?:         string;
    phone_number?: string;
    img_href?:     string;
    vehicle_type?: string;
    vehicle_make?: string;
    vehicle_model?: string;
    vehicle_color?: string;
    vehicle_license_plate?: string;
    rating?:       number | string;
    location?:     LatLng;
    public_phone_info?: { phone_number?: string; pin_code?: string; formatted_phone_number?: string };
    /** Onde o entregador diz que parou ("parei ao lado da árvore"). */
    unmarked_location_description?: string;
  } | null;
  pickup?:  { location?: LatLng };
  dropoff?: { location?: LatLng; verification?: UberDropoffVerification; verification_requirements?: { pincode?: { value?: unknown } } };
}

type UberImage = { image_url?: string; signer_name?: string };

/** O que o entregador registrou na entrega (dropoff.verification). */
export interface UberDropoffVerification {
  picture?: UberImage;
  signature?: UberImage;
  /** Nome do campo no guia de comprovante; o webhook usa "signature". */
  signature_proof?: UberImage;
}

/**
 * GET /customers/{customer_id}/deliveries/{delivery_id}
 * Usado pra sincronizar o pedido sem depender só dos webhooks.
 */
export async function uberGetDelivery(deliveryId: string, sandbox: boolean): Promise<UberDelivery> {
  const { customerId } = credentials(sandbox);
  if (!customerId) {
    throw new Error(sandbox ? 'UBER_DIRECT_SANDBOX_CUSTOMER_ID não configurado' : 'UBER_DIRECT_CUSTOMER_ID não configurado');
  }

  const token = await getUberToken(sandbox);
  const res = await fetch(
    `${apiBase(sandbox)}/customers/${customerId}/deliveries/${encodeURIComponent(deliveryId)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000), cache: 'no-store' },
  );

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Uber Direct get delivery falhou: ${res.status} ${err.slice(0, 200)}`);
  }
  return await res.json() as UberDelivery;
}

// ── Cancelar ──────────────────────────────────────────────────────────────────

/**
 * POST /customers/{customer_id}/deliveries/{delivery_id}/cancel
 * Body: CancelDeliveryReq, cancelation_reason (obrigatório se reason=other) + additional_description
 * Valores válidos: out_of_items | store_closed | customer_called_to_cancel | store_too_busy |
 *                  courier_delayed_en_route_to_pickup | too_expensive |
 *                  customer_changed_order_requirements | delivery_vehicle_too_small |
 *                  no_courier_assigned | other
 */
export async function uberCancelDelivery(
  deliveryId: string,
  reason: string = 'customer_called_to_cancel',
  additionalDescription: string | undefined,
  sandbox: boolean,
): Promise<void> {
  const { customerId } = credentials(sandbox);
  if (!customerId) {
    throw new Error(sandbox ? 'UBER_DIRECT_SANDBOX_CUSTOMER_ID não configurado' : 'UBER_DIRECT_CUSTOMER_ID não configurado');
  }

  const token = await getUberToken(sandbox);
  const body: Record<string, string> = { cancelation_reason: reason };
  if (additionalDescription) body.additional_description = additionalDescription;

  const res = await fetch(
    `${apiBase(sandbox)}/customers/${customerId}/deliveries/${deliveryId}/cancel`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body:    JSON.stringify(body),
      signal:  AbortSignal.timeout(8000),
    }
  );

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Uber Direct cancel falhou: ${res.status} ${err.slice(0, 200)}`);
  }
}

/** Id da corrida de volta (ret_...) que a Uber cria quando o pacote não é entregue. */
export function uberReturnId(d: { related_deliveries?: { id?: unknown; relationship?: unknown }[] | null } | null | undefined): string | undefined {
  const r = (Array.isArray(d?.related_deliveries) ? d.related_deliveries : []).find(x => x?.relationship === 'return');
  return typeof r?.id === 'string' && /^ret_[\w-]{4,80}$/.test(r.id) ? r.id : undefined;
}

// ── Pedido de reembolso ───────────────────────────────────────────────────────

/** Motivos aceitos (doc: Refund Submission API, RefundReason) que cabem numa loja de enxoval. */
export const UBER_REFUND_REASONS = {
  uber_never_received_order: 'O cliente não recebeu, mas aparece como entregue',
  uber_entire_order_wrong: 'O cliente recebeu um pedido completamente errado',
  uber_missing_items: 'Faltou item na entrega',
  uber_damaged_item: 'Item chegou danificado',
  uber_order_delivered_late: 'Entregue fora do horário previsto',
  uber_never_pick_up: 'O entregador nunca buscou na loja',
  uber_courier_cancelled: 'O entregador cancelou e não houve volta',
  uber_return_trip_issue: 'O pacote de volta nunca chegou na loja',
} as const;
export type UberRefundReason = keyof typeof UBER_REFUND_REASONS;

/**
 * POST /direct/{customer_id}/submit_refund
 * Pede à Uber o reembolso de uma corrida. Exige acordo com a Uber: sem ele a
 * resposta é 403. O valor vai no formato e5 da doc (R$ 10,99 => 1099000).
 */
export async function uberSubmitRefund(p: {
  deliveryId: string; reason: UberRefundReason; amountCents: number; requesterEmail: string;
  notes?: string; items?: string[];
}, sandbox: boolean): Promise<void> {
  const { customerId } = credentials(sandbox);
  if (!customerId) {
    throw new Error(sandbox ? 'UBER_DIRECT_SANDBOX_CUSTOMER_ID não configurado' : 'UBER_DIRECT_CUSTOMER_ID não configurado');
  }
  const token = await getUberToken(sandbox);
  const body: Record<string, unknown> = {
    delivery_id: p.deliveryId,
    requester_email_id: p.requesterEmail,
    refund_reason: p.reason,
    total_refund_amount: { amount: Math.round(p.amountCents) * 1000, currency_code: 'BRL' },
  };
  if (p.notes) body.notes = p.notes.slice(0, 1000);
  if (p.reason === 'uber_missing_items' && p.items?.length) body.items_missing = p.items.slice(0, 30).map(i => i.slice(0, 120));
  const res = await fetch(`${apiBase(sandbox)}/direct/${customerId}/submit_refund`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Uber Direct refund falhou: ${res.status} ${err.slice(0, 300)}`);
  }
}
