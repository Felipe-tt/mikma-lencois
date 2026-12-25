// Regras e tipos da Uber Direct sem rede (o cliente HTTP fica em uberDirect.ts).
export interface UberManifestItem {
  name: string;
  quantity: number; // inteiro >= 1
  size?: 'small' | 'medium' | 'large' | 'xlarge'; // padrão: small
  price?: number; // centavos
  weight?: number; // gramas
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
  let box = [50, 40, 20];
  if (weightKg <= 2) box = [30, 25, 10];
  else if (weightKg <= 4) box = [40, 30, 15];
  return {
    weight: Math.max(1, Math.round(weightKg * 1000)),
    dimensions: { length: box[0], depth: box[1], height: box[2] },
  };
}

export type UberUndeliverableAction = 'return' | 'leave_at_door';

export interface UberDropoffVerificationRequest {
  picture?: boolean;
  signature_requirement?: { enabled: true; collect_signer_name: boolean; collect_signer_relationship: boolean };
  pincode?: { enabled: true };
}

/** Opções da loja para as exigências da entrega Uber (configurações do painel). */
interface UberDropoffSettings {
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
export function uberDropoffRules(
  s: UberDropoffSettings,
  itemsCents: number,
): {
  verification?: UberDropoffVerificationRequest;
  undeliverableAction: UberUndeliverableAction;
  pin: boolean;
} {
  const pin = !!s.uberPinEnabled && itemsCents >= Math.max(0, s.uberPinMinCents ?? 0);
  const signature = !!s.uberSignatureRequired;
  const verification: UberDropoffVerificationRequest = {};
  if (s.uberPictureRequired) verification.picture = true;
  if (signature) {
    verification.signature_requirement = {
      enabled: true,
      collect_signer_name: true,
      collect_signer_relationship: false,
    };
  }
  if (pin) verification.pincode = { enabled: true };
  const leave = s.uberUndeliverableAction === 'leave_at_door' && !pin && !signature;
  return {
    ...(Object.keys(verification).length ? { verification } : {}),
    undeliverableAction: leave ? 'leave_at_door' : 'return',
    pin,
  };
}

/** Código de 4 números que a Uber gerou para a entrega (verification_requirements.pincode). */
export function uberPincode(
  d: { dropoff?: { verification_requirements?: { pincode?: { value?: unknown } } } } | null | undefined,
): string | undefined {
  const v = d?.dropoff?.verification_requirements?.pincode?.value;
  return typeof v === 'string' && /^\d{4,8}$/.test(v) ? v : undefined;
}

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
  const byStatus: Record<string, string> = {
    '401': 'unauthorized',
    '402': 'customer_suspended',
    '403': 'customer_blocked',
    '408': 'request_timeout',
    '429': 'customer_limited',
  };
  if (status && byStatus[status]) return UBER_ERRORS[byStatus[status]];
  const m = msg.match(/"message"\s*:\s*"([^"]{1,160})"/);
  if (m) return m[1];
  if (code) return code;
  return status ? `erro ${status} da Uber` : 'sem resposta da Uber';
}

/** Id da corrida de volta (ret_...) que a Uber cria quando o pacote não é entregue. */
export function uberReturnId(
  d: { related_deliveries?: Array<{ id?: unknown; relationship?: unknown }> | null } | null | undefined,
): string | undefined {
  const r = (Array.isArray(d?.related_deliveries) ? d.related_deliveries : []).find(x => x?.relationship === 'return');
  return typeof r?.id === 'string' && /^ret_[\w-]{4,80}$/.test(r.id) ? r.id : undefined;
}

interface LatLng {
  lat?: number;
  lng?: number;
}

/** Corrida como a Uber devolve em GET /deliveries/{id} (só o que usamos). */
export interface UberDelivery {
  id: string;
  status?: string;
  /** Custo da corrida em centavos (o valor final, depois de concluída). */
  fee?: number;
  /** Corrida de volta criada quando ninguém recebe (doc: related_deliveries). */
  related_deliveries?: Array<{ id?: string; relationship?: string }> | null;
  tracking_url?: string;
  pickup_eta?: string;
  dropoff_eta?: string;
  courier?: {
    name?: string;
    phone_number?: string;
    img_href?: string;
    vehicle_type?: string;
    vehicle_make?: string;
    vehicle_model?: string;
    vehicle_color?: string;
    vehicle_license_plate?: string;
    rating?: number | string;
    location?: LatLng;
    public_phone_info?: { phone_number?: string; pin_code?: string; formatted_phone_number?: string };
    /** Onde o entregador diz que parou ("parei ao lado da árvore"). */
    unmarked_location_description?: string;
  } | null;
  pickup?: { location?: LatLng };
  dropoff?: {
    location?: LatLng;
    verification?: UberDropoffVerification;
    verification_requirements?: { pincode?: { value?: unknown } };
  };
}

interface UberImage {
  image_url?: string;
  signer_name?: string;
}

/** O que o entregador registrou na entrega (dropoff.verification). */
export interface UberDropoffVerification {
  picture?: UberImage;
  signature?: UberImage;
  /** Nome do campo no guia de comprovante; o webhook usa "signature". */
  signature_proof?: UberImage;
}
