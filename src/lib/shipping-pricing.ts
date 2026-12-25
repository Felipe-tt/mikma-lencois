/**
 * src/lib/shipping-pricing.ts
 *
 * Cálculo de frete, ÚNICA fonte de verdade de preço, usada tanto por
 * /api/shipping/quote (pra exibir as opções) quanto pelos endpoints de
 * pagamento (create-pix, create-checkout). NUNCA confie num priceCents
 * vindo do navegador: sempre recalcule aqui e use o valor retornado.
 */
import { nextDispatchWindow, parseBusinessHours } from '@/lib/business-hours';
import { quoteCorreiosContrato, correiosContratoConfigured } from '@/lib/correiosContrato';
import { businessDaysUntil } from '@/lib/deliveryDate';
import { adminDb } from '@/lib/firebase/admin';
import { freeShippingSuspended } from '@/lib/shipping-ledger';
import { cachedCarrierQuote } from '@/lib/shippingQuoteCache';
import type { StoreSettings } from '@/lib/store-settings';
import { getUberToken, uberQuote, buildUberAddress, uberDirectConfigured } from '@/lib/uber-direct';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ShippingOption {
  carrier: string;
  label: string;
  priceCents: number;
  estimatedDays: number;
  /** Só o transporte (Correios/Jadlog), sem os dias para postar. */
  transitDays?: number;
  /** Retirada e entrega local: quando fica pronto ou chega, no horário da loja. */
  whenLabel?: string;
  available: boolean;
  tag?: 'local' | 'economico' | 'rapido';
  error?: string;
  /** Uber Direct: quoteId retornado pela API para garantir o preço cotado no despacho */
  quoteId?: string;
  /**
   * Custo real do envio, SEMPRE preenchido no retorno de computeShippingOptions()
   *, mesmo quando priceCents é zerado por frete grátis. É o valor que a loja
   * de fato paga (ou vai pagar) pra transportadora. Opcional aqui porque é
   * preenchido de forma centralizada, não em cada função de cotação individual.
   * Nunca deve ser exposto ao cliente; usado internamente para registrar o
   * "caixa de frete" e travar despachos sem saldo. Ver src/lib/shipping-ledger.ts.
   */
  realPriceCents?: number;
}

export interface PackageDimensions {
  weightKg: number;
  heightCm: number;
  widthCm: number;
  lengthCm: number;
}

interface ShippingQuoteResult {
  options: ShippingOption[];
  distKm: number;
  isLocal: boolean;
  freeShipping: boolean;
  uberDebug?: string;
  uberSandbox: boolean;
}

// ── Geocode + cache ───────────────────────────────────────────────────────────

export async function geocodeCep(cep: string): Promise<{ lat: number; lng: number } | null> {
  const clean = cep.replace(/\D/g, '');
  if (clean.length !== 8) return null;

  try {
    const cacheSnap = await adminDb.collection('geocache').doc(clean).get();
    if (cacheSnap.exists) {
      const d = cacheSnap.data()!;
      if (typeof d.lat === 'number' && typeof d.lng === 'number') return { lat: d.lat, lng: d.lng };
    }
  } catch {
    /* cache miss */
  }

  try {
    const v = await fetch(`https://viacep.com.br/ws/${clean}/json/`, { signal: AbortSignal.timeout(4000) });
    const d = await v.json();
    if (d.erro) return null;
    const q = encodeURIComponent(`${d.logradouro ?? ''}, ${d.localidade}, ${d.uf}, Brasil`);
    const g = await fetch(`https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`, {
      headers: { 'User-Agent': 'MikmaLencoisShipping/1.0 (+https://mikma.com.br)' },
      signal: AbortSignal.timeout(5000),
    });
    const [hit] = await g.json();
    if (!hit) return null;
    const coords = { lat: parseFloat(hit.lat), lng: parseFloat(hit.lon) };
    // expireAt: o TTL do Firestore apaga em 30 dias (se voltar, busca de novo).
    adminDb
      .collection('geocache')
      .doc(clean)
      .set({
        ...coords,
        cep: clean,
        cachedAt: new Date().toISOString(),
        expireAt: new Date(Date.now() + 30 * 86_400_000),
      })
      .catch(() => {});
    return coords;
  } catch {
    return null;
  }
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Uber Direct ───────────────────────────────────────────────────────────────

/**
 * Monta string de endereço para a API do Uber Direct a partir dos dados do ViaCEP.
 * O número da casa não está disponível na etapa de cotação (só temos o CEP),
 * então usamos o logradouro sem número, suficiente para estimativa de preço.
 * Na criação real da entrega (delivery/route.ts) usamos o endereço completo do pedido.
 */
async function buildDropoffAddress(cep: string): Promise<string> {
  const clean = cep.replace(/\D/g, '');
  try {
    const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`, {
      signal: AbortSignal.timeout(3000),
    });
    const d = await res.json();
    if (d.erro) {
      return JSON.stringify({ street_address: [clean], city: '', state: '', zip_code: clean, country: 'BR' });
    }
    return buildUberAddress({
      street: d.logradouro ?? '',
      neighborhood: d.bairro ?? '',
      city: d.localidade ?? '',
      state: d.uf ?? '',
      zipCode: clean,
    });
  } catch {
    return JSON.stringify({ street_address: [''], city: '', state: '', zip_code: clean, country: 'BR' });
  }
}

// ── Melhor Envio, só cotação (PAC + SEDEX Correios + Jadlog, sem saldo) ─────

interface MEShipment {
  id: number | string;
  name: string;
  price: string;
  custom_price: string;
  delivery_time: number;
  custom_delivery_time: number;
  error?: string;
}

async function quoteMelhorEnvio(
  fromCep: string,
  toCep: string,
  pkg: PackageDimensions,
  productValueCents: number,
  token: string,
  sandbox: boolean,
): Promise<ShippingOption[]> {
  const base = sandbox ? 'https://sandbox.melhorenvio.com.br' : 'https://melhorenvio.com.br';

  const body = {
    from: { postal_code: fromCep.replace(/\D/g, '') },
    to: { postal_code: toCep.replace(/\D/g, '') },
    package: {
      height: pkg.heightCm,
      width: pkg.widthCm,
      length: pkg.lengthCm,
      weight: Math.max(0.3, pkg.weightKg),
    },
    options: {
      receipt: false,
      own_hand: false,
      insurance_value: productValueCents / 100,
    },
    services: '1,2,7,18', // 1=PAC, 2=SEDEX, 7=Jadlog Package, 18=Jadlog Expresso
  };

  try {
    const res = await fetch(`${base}/api/v2/me/shipment/calculate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'MikmaLencois/1.0 (contato@mikma.com.br)',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      console.warn('[MelhorEnvio] quote failed:', res.status, await res.text().catch(() => ''));
      return [];
    }

    const data: MEShipment[] = await res.json();

    for (const s of data) {
      if (s.error) {
        console.warn(`[MelhorEnvio] serviço ${s.id} (${s.name ?? '?'}) indisponível: ${s.error}`);
      }
    }

    return data
      .filter(s => !s.error && parseFloat(s.custom_price ?? s.price ?? '0') > 0)
      .map(s => {
        const price = parseFloat(s.custom_price ?? s.price);
        const days = s.custom_delivery_time ?? s.delivery_time ?? 7;
        const id = String(s.id);
        const isPac = id === '1';
        const isSedex = id === '2';
        const isJadPkg = id === '7';
        const isJadExp = id === '18';
        return {
          carrier: isPac
            ? 'correios_pac'
            : isSedex
              ? 'correios_sedex'
              : isJadPkg
                ? 'jadlog_package'
                : isJadExp
                  ? 'jadlog_expresso'
                  : `melhor_envio_${id}`,
          label: isPac
            ? 'Correios PAC'
            : isSedex
              ? 'Correios SEDEX'
              : isJadPkg
                ? 'Jadlog Package'
                : isJadExp
                  ? 'Jadlog Expresso'
                  : s.name,
          priceCents: Math.round(price * 100),
          estimatedDays: days,
          available: true,
          tag: isPac || isJadPkg ? 'economico' : isSedex || isJadExp ? 'rapido' : undefined,
        } satisfies ShippingOption;
      });
  } catch (e) {
    console.warn('[MelhorEnvio] erro de rede/timeout, transportadora omitida:', e instanceof Error ? e.message : e);
    return [];
  }
}

// Preço fixo de reserva (sem cotação de verdade da transportadora).
const PLACEHOLDER = new WeakSet<ShippingOption>();
const placeholder = (o: ShippingOption) => {
  PLACEHOLDER.add(o);
  return o;
};

/**
 * True só quando o ViaCEP responde que o CEP não existe. Fora do ar ou
 * lento conta como "não sei" (false), para a venda não parar.
 */
async function cepNotFound(cep: string): Promise<boolean> {
  const clean = cep.replace(/\D/g, '');
  if (clean.length !== 8) return true;
  try {
    const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return false;
    const d = await res.json();
    return !!d?.erro;
  } catch {
    return false;
  }
}

// ── Jadlog (fallback direto sem Melhor Envio) ────────────────────────────────

async function quoteJadlog(
  fromCep: string,
  toCep: string,
  pkg: PackageDimensions,
  productValueCents: number,
): Promise<ShippingOption[]> {
  const token = process.env.JADLOG_TOKEN;
  const account = process.env.JADLOG_ACCOUNT;
  if (!token || !account) {
    return [
      placeholder({
        carrier: 'jadlog_package',
        label: 'Jadlog Package',
        priceCents: 3200,
        estimatedDays: 5,
        available: true,
        tag: 'economico' as const,
      }),
    ];
  }

  const services = [
    { modalidade: 3, label: 'Jadlog Package', tag: 'economico' as const },
    { modalidade: 0, label: 'Jadlog Expresso', tag: 'rapido' as const },
  ];

  const results: ShippingOption[] = [];
  for (const svc of services) {
    try {
      const res = await fetch('https://www.jadlog.com.br/embarcador/api/frete/valor', {
        method: 'POST',
        // Sem timeout, transportadora lenta segurava a requisição (e a vaga no servidor).
        signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          frete: {
            modalidade: svc.modalidade,
            tipoFrete: 'C',
            cepOrigem: fromCep.replace(/\D/g, ''),
            cepDestino: toCep.replace(/\D/g, ''),
            valor: (productValueCents / 100).toFixed(2),
            peso: Math.max(0.3, pkg.weightKg),
            conta: account,
            contaCorrente: account,
            vlColeta: 0,
          },
        }),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const valor = parseFloat(data?.frete?.vlfrete ?? '0');
      const prazo = parseInt(data?.frete?.prazo ?? '7', 10);
      if (valor <= 0) continue;
      results.push({
        carrier: svc.modalidade === 3 ? 'jadlog_package' : 'jadlog_expresso',
        label: svc.label,
        priceCents: Math.round(valor * 100),
        estimatedDays: prazo,
        available: true,
        tag: svc.tag,
      });
    } catch {
      /* serviço indisponível */
    }
  }

  if (results.length === 0) {
    results.push(
      placeholder({
        carrier: 'jadlog_package',
        label: 'Jadlog Package',
        priceCents: 3200,
        estimatedDays: 5,
        available: true,
        tag: 'economico',
      }),
    );
  }

  return results;
}

// ── Cotações das transportadoras pelo cache (src/lib/shippingQuoteCache.ts) ──
// Só o preço e o prazo crus da transportadora. Frete grátis, cupom, caixa de
// frete, prazo de postagem e Uber são aplicados depois, a cada cotação.

function quoteCarriersCorreios(fromCep: string, toCep: string, pkg: PackageDimensions): Promise<ShippingOption[]> {
  if (!correiosContratoConfigured()) return quoteCorreiosContrato(fromCep, toCep, pkg);
  return cachedCarrierQuote(
    {
      carrier: 'correios',
      sandbox: false,
      fromCep,
      toCep,
      pkg,
      services: '03298,03220',
      account: process.env.CORREIOS_CARTAO,
    },
    () => quoteCorreiosContrato(fromCep, toCep, pkg),
    // PAC e SEDEX juntos: se um falhou, o Melhor Envio cobre agora e o
    // contrato é tentado de novo na próxima cotação.
    { cacheable: o => o.length === 2 },
  );
}

function quoteCarriersMelhorEnvio(
  fromCep: string,
  toCep: string,
  pkg: PackageDimensions,
  productValueCents: number,
  token: string,
  sandbox: boolean,
): Promise<ShippingOption[]> {
  return cachedCarrierQuote(
    {
      carrier: 'melhorenvio',
      sandbox,
      fromCep,
      toCep,
      pkg,
      declaredValueCents: productValueCents,
      services: '1,2,7,18',
      account: token,
    },
    () => quoteMelhorEnvio(fromCep, toCep, pkg, productValueCents, token, sandbox),
    { cacheable: () => true },
  );
}

function quoteCarriersJadlog(
  fromCep: string,
  toCep: string,
  pkg: PackageDimensions,
  productValueCents: number,
): Promise<ShippingOption[]> {
  const token = process.env.JADLOG_TOKEN;
  const account = process.env.JADLOG_ACCOUNT;
  // Sem conta é sempre o preço de reserva: nem gasta comando do Redis.
  if (!token || !account) return quoteJadlog(fromCep, toCep, pkg, productValueCents);
  return cachedCarrierQuote(
    {
      carrier: 'jadlog',
      sandbox: false,
      fromCep,
      toCep,
      pkg,
      declaredValueCents: productValueCents,
      services: '3,0',
      account: `${account}:${token}`,
    },
    () => quoteJadlog(fromCep, toCep, pkg, productValueCents),
    // Preço de reserva não é cotação: não guarda, e a cópia continua marcada.
    {
      cacheable: o => !o.some(x => PLACEHOLDER.has(x)),
      copy: o => (PLACEHOLDER.has(o) ? placeholder({ ...o }) : { ...o }),
    },
  );
}

/**
 * Peso de uma unidade para o frete: o do cadastro, senão o padrão das
 * Configurações, senão 0,8 kg. Mesma regra na página do produto, no
 * carrinho, no checkout e na etiqueta: antes a página do produto cotava
 * com 0,5 kg e o checkout cobrava com o padrão, e um produto com peso 0
 * saía com o mínimo dos Correios.
 */
export function unitWeightKg(weightKg: unknown, defaultKg?: number): number {
  const w = Number(weightKg);
  if (weightKg != null && Number.isFinite(w) && w > 0) return w;
  return defaultKg && Number.isFinite(defaultKg) && defaultKg > 0 ? defaultKg : 0.8;
}

/**
 * Caixa pelo peso do pedido. Antes era sempre 50x40x20 cm, que pelos
 * Correios pesa 6,7 kg (peso cúbico) e quase dobrava o frete de um jogo de
 * 1,5 kg. Cada faixa tem peso cúbico (C x L x A / 6000) perto do limite de
 * peso dela, então o frete sai pelo peso real.
 */
export function packageFor(weightKg: number): PackageDimensions {
  const box = weightKg <= 2 ? [30, 25, 10] : weightKg <= 4 ? [40, 30, 15] : [50, 40, 20];
  return { weightKg, lengthCm: box[0], widthCm: box[1], heightCm: box[2] };
}

// ── Função principal, fonte única de verdade de preço de frete ─────────────

export async function computeShippingOptions(
  destCep: string,
  settings: StoreSettings,
  productValueCents: number,
  totalWeightKg: number,
  // Saldo atual do "caixa de frete" (collectedCents - spentCents já gasto de
  // verdade nas transportadoras). Opcional, quando omitido, o frete grátis
  // funciona sem teto (comportamento antigo). Ver src/lib/shipping-ledger.ts.
  ledgerBalanceCents?: number,
  // Valor que conta para o frete grátis: produtos menos o cupom (regra da
  // loja). Separado de productValueCents, que é o valor declarado no seguro
  // das transportadoras e continua sendo o valor cheio dos produtos.
  freeShippingBaseCents: number = productValueCents,
): Promise<ShippingQuoteResult> {
  const pkg = packageFor(totalWeightKg);

  const freeThreshold = settings.freeShippingThresholdCents ?? 0;
  const thresholdMet = freeThreshold > 0 && freeShippingBaseCents >= freeThreshold;

  // Blindagem silenciosa: se o prejuízo acumulado no caixa de frete já
  // ultrapassou o teto configurado, o frete grátis é desligado nessa
  // cotação, sem qualquer sinal disso pro cliente (ele só vê o frete
  // normal, como se o threshold não tivesse sido atingido).
  const withinBudget = !freeShippingSuspended(settings, ledgerBalanceCents);
  const freeShipping = thresholdMet && withinBudget;

  const [originCoords, destCoords] = await Promise.all([
    settings.originLat && settings.originLng
      ? Promise.resolve({ lat: settings.originLat, lng: settings.originLng })
      : geocodeCep(settings.originCep),
    geocodeCep(destCep),
  ]);

  const distKm =
    originCoords && destCoords ? haversineKm(originCoords.lat, originCoords.lng, destCoords.lat, destCoords.lng) : 9999;

  // O painel (settings.localDeliveryRadiusKm) é a fonte de verdade, a env var
  // UBER_DIRECT_RADIUS_KM só serve de fallback caso o documento de settings não
  // tenha o campo definido (nunca deve sobrepor o valor salvo no painel).
  const radiusKm = settings.localDeliveryRadiusKm || parseInt(process.env.UBER_DIRECT_RADIUS_KM ?? '0') || 10;
  const isLocal = distKm <= radiusKm;
  const fromCep = settings.originCep || '';

  const options: ShippingOption[] = [];

  // Retirada só para quem está perto: antes aparecia (e vinha marcada, por
  // ser grátis) até para CEP de São Paulo, a 600 km da loja. Mesmo prefixo
  // de CEP cobre o caso de a geolocalização falhar para um vizinho.
  const sameRegion = !!fromCep && destCep.replace(/\D/g, '').slice(0, 3) === fromCep.replace(/\D/g, '').slice(0, 3);
  // Retirada e entrega local saem no horário da loja: de noite, no domingo ou
  // perto de fechar, só no próximo dia aberto (antes prometia "hoje").
  const agora = new Date();
  const janela = nextDispatchWindow(
    parseBusinessHours(settings.businessHours, settings.holidayHours),
    agora,
    settings.businessHoursTimezone || 'America/Sao_Paulo',
  );
  // Dias úteis até sair (prazo do pedido e do e-mail). Antes era sempre 1:
  // pedido de sábado à tarde ou nas férias coletivas saía com prazo de um
  // dia. Pelo menos 1 quando não sai hoje (a loja pode abrir num domingo).
  const diasAteSair = !janela || janela.today ? 0 : Math.max(1, businessDaysUntil(janela.date, agora));
  const quando = (hoje: string, depois: string) =>
    !janela
      ? undefined
      : janela.today
        ? janela.from
          ? `${hoje}, a partir das ${janela.from}`
          : hoje
        : `${depois} ${janela.dayLabel}, a partir das ${janela.from}`;
  if (isLocal || sameRegion) {
    options.push({
      carrier: 'pickup',
      label: 'Retirar na loja',
      priceCents: 0,
      estimatedDays: diasAteSair,
      available: true,
      tag: 'local',
      whenLabel: quando('Pronto para retirar hoje', 'Pronto para retirar'),
    });
  }

  // ── Uber Direct (entrega local no mesmo dia) ──────────────────────────────
  const uberSandbox = !!settings.uberDirectSandboxMode;
  let uberDebug: string | undefined;
  if (isLocal) {
    if (uberDirectConfigured(uberSandbox)) {
      try {
        const token = await getUberToken(uberSandbox);
        void token;
        const pickupAddr = buildUberAddress({
          street: settings.storeAddress ?? '',
          number: settings.storeNumber ?? '',
          complement: settings.storeComplement,
          neighborhood: settings.storeNeighborhood,
          city: settings.storeCity ?? '',
          state: settings.storeState ?? '',
          zipCode: fromCep,
        });
        const dropoffAddr = await buildDropoffAddress(destCep);
        const quote = await uberQuote(pickupAddr, dropoffAddr, uberSandbox);
        options.push({
          carrier: 'uber_direct',
          label: !janela || janela.today ? 'Entrega hoje · Entrega expressa' : 'Entrega expressa',
          priceCents: quote.feeCents,
          estimatedDays: diasAteSair,
          whenLabel: quando('Chega hoje', 'Chega'),
          available: true,
          tag: 'local',
          quoteId: quote.quoteId,
        });
      } catch (e) {
        uberDebug = e instanceof Error ? e.message : String(e);
        console.warn(
          '[uber-direct] quote falhou (%s), opção omitida:',
          uberSandbox ? 'sandbox' : 'produção',
          uberDebug,
        );
      }
    } else {
      uberDebug = uberSandbox
        ? 'UBER_DIRECT_SANDBOX_CLIENT_ID / SECRET / CUSTOMER_ID não configurados no ambiente'
        : 'UBER_DIRECT_CLIENT_ID / SECRET / CUSTOMER_ID não configurados no ambiente';
    }
  }

  const meToken = process.env.MELHOR_ENVIO_TOKEN;
  const sandbox = process.env.MELHOR_ENVIO_SANDBOX === 'true';

  // PAC e SEDEX vêm do contrato da loja (é o que ela paga na agência). O
  // Melhor Envio cota a Jadlog e cobre os Correios se o contrato falhar.
  if (fromCep) {
    const [contrato, others] = await Promise.all([
      quoteCarriersCorreios(fromCep, destCep, pkg),
      meToken
        ? quoteCarriersMelhorEnvio(fromCep, destCep, pkg, productValueCents, meToken, sandbox)
        : quoteCarriersJadlog(fromCep, destCep, pkg, productValueCents),
    ]);
    const fromContract = new Set(contrato.map(o => o.carrier));
    options.push(...contrato, ...others.filter(o => !fromContract.has(o.carrier)));
  }

  // Remove duplicatas (mesmo carrier), mantém o mais barato
  const seen = new Map<string, ShippingOption>();
  for (const o of options) {
    const existing = seen.get(o.carrier);
    if (!existing || o.priceCents < existing.priceCents) seen.set(o.carrier, o);
  }
  let deduped = Array.from(seen.values());

  // Nenhuma transportadora cotou de verdade e o ViaCEP diz que o CEP não
  // existe: sem os preços fixos de reserva. Antes um CEP inexistente
  // recebia PAC, SEDEX e Jadlog a preço fixo, o pedido era pago e a
  // etiqueta não saía. Só a retirada na loja continua (não usa o CEP).
  const realQuote = deduped.some(o => o.carrier !== 'pickup' && !PLACEHOLDER.has(o));
  const invalidCep = !realQuote && (await cepNotFound(destCep));
  if (invalidCep) deduped = deduped.filter(o => o.carrier === 'pickup');

  if (freeShipping) {
    for (const o of deduped) {
      o.realPriceCents = o.priceCents;
      o.priceCents = 0;
    }
  } else for (const o of deduped) o.realPriceCents = o.priceCents;

  // Fallback se correios/jadlog não retornaram (sem credenciais configuradas)
  const hasCarrier = deduped.some(o => o.carrier !== 'pickup');
  if (!hasCarrier && !invalidCep) {
    deduped.push(
      {
        carrier: 'correios_pac',
        label: 'Correios PAC',
        priceCents: freeShipping ? 0 : 2500,
        realPriceCents: 2500,
        estimatedDays: 10,
        available: true,
        tag: 'economico',
      },
      {
        carrier: 'correios_sedex',
        label: 'Correios SEDEX',
        priceCents: freeShipping ? 0 : 4500,
        realPriceCents: 4500,
        estimatedDays: 3,
        available: true,
        tag: 'rapido',
      },
      {
        carrier: 'jadlog_package',
        label: 'Jadlog Package',
        priceCents: freeShipping ? 0 : 3200,
        realPriceCents: 3200,
        estimatedDays: 5,
        available: true,
        tag: 'economico',
      },
    );
  }

  // O prazo mostrado conta também os dias para postar (settings.handlingDays):
  // o prazo dos Correios começa na postagem, e o site prometia a entrega um
  // dia antes do possível. Retirada e entrega local saem no mesmo dia.
  const handling = Math.max(0, Math.min(10, Math.round(settings.handlingDays ?? 0)));
  for (const o of deduped) {
    if (o.carrier === 'pickup' || o.carrier === 'uber_direct') continue;
    o.transitDays = o.estimatedDays;
    o.estimatedDays += handling;
  }

  // Ordena depois do fallback: antes as opções padrão entravam no fim, fora
  // de ordem (PAC 25, SEDEX 45, Jadlog 32).
  deduped.sort((a, b) =>
    a.priceCents !== b.priceCents ? a.priceCents - b.priceCents : a.estimatedDays - b.estimatedDays,
  );

  return { options: assignRelativeTags(deduped), distKm, isLocal, freeShipping, uberDebug, uberSandbox };
}

/**
 * "Mais econômico" e "Mais rápido" valem em relação às opções que o cliente
 * está vendo, não ao tipo de serviço: antes PAC e Jadlog Package vinham os
 * dois como "mais econômico". Entre as transportadoras (retirada e entrega
 * local ficam com a tag "local"), a mais barata ganha "economico" e a mais
 * rápida ganha "rapido"; com uma opção só, ou quando a mesma é as duas
 * coisas, fica só "economico".
 */
export function assignRelativeTags(options: ShippingOption[]): ShippingOption[] {
  const carriers = options.filter(o => o.tag !== 'local');
  for (const o of carriers) delete o.tag;
  if (carriers.length < 2) return options;
  const price = (o: ShippingOption) => o.realPriceCents ?? o.priceCents;
  const cheapest = [...carriers].sort((a, b) => price(a) - price(b) || a.estimatedDays - b.estimatedDays)[0];
  const fastest = [...carriers].sort((a, b) => a.estimatedDays - b.estimatedDays || price(a) - price(b))[0];
  cheapest.tag = 'economico';
  if (fastest !== cheapest && fastest.estimatedDays < cheapest.estimatedDays) fastest.tag = 'rapido';
  return options;
}
