/**
 * src/lib/shipping/shippingPricing.ts
 *
 * Cálculo de frete, ÚNICA fonte de verdade de preço, usada tanto por
 * /api/shipping/quote (pra exibir as opções) quanto pelos endpoints de
 * pagamento (create-pix, create-checkout). NUNCA confie num priceCents
 * vindo do navegador: sempre recalcule aqui e use o valor retornado.
 */
import 'server-only';

import { nextDispatchWindow, parseBusinessHours } from '@/lib/content/businessHours';
import { adminDb } from '@/lib/firebase/admin';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { onlyDigits } from '@/lib/shared/masks';
import { businessDaysUntil } from '@/lib/shipping/deliveryDate';
import { freeShippingSuspended } from '@/lib/shipping/shippingLedger';
import type { PackageDimensions, ShippingOption } from '@/lib/shipping/types';
import { getUberToken, uberQuote, buildUberAddress, uberDirectConfigured } from '@/lib/shipping/uberDirect';
import { TIME_ZONE } from '@/lib/utils/format';

import {
  PLACEHOLDER,
  cepNotFound,
  quoteCarriersCorreios,
  quoteCarriersJadlog,
  quoteCarriersMelhorEnvio,
} from './carrierQuotes';

// ── Types ─────────────────────────────────────────────────────────────────────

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
  const clean = onlyDigits(cep);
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
  const clean = onlyDigits(cep);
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
  let box = [50, 40, 20];
  if (weightKg <= 2) box = [30, 25, 10];
  else if (weightKg <= 4) box = [40, 30, 15];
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
  // funciona sem teto (comportamento antigo). Ver src/lib/shipping/shippingLedger.ts.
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
  const sameRegion = !!fromCep && onlyDigits(destCep).slice(0, 3) === onlyDigits(fromCep).slice(0, 3);
  // Retirada e entrega local saem no horário da loja: de noite, no domingo ou
  // perto de fechar, só no próximo dia aberto (antes prometia "hoje").
  const now = new Date();
  const dispatchWindow = nextDispatchWindow(
    parseBusinessHours(settings.businessHours, settings.holidayHours),
    now,
    settings.businessHoursTimezone || TIME_ZONE,
  );
  // Dias úteis até sair (prazo do pedido e do e-mail). Antes era sempre 1:
  // pedido de sábado à tarde ou nas férias coletivas saía com prazo de um
  // dia. Pelo menos 1 quando não sai hoje (a loja pode abrir num domingo).
  const daysUntilDispatch =
    !dispatchWindow || dispatchWindow.today ? 0 : Math.max(1, businessDaysUntil(dispatchWindow.date, now));
  const whenText = (today: string, later: string) => {
    if (!dispatchWindow) return undefined;
    if (!dispatchWindow.today) return `${later} ${dispatchWindow.dayLabel}, a partir das ${dispatchWindow.from}`;
    return dispatchWindow.from ? `${today}, a partir das ${dispatchWindow.from}` : today;
  };
  if (isLocal || sameRegion) {
    options.push({
      carrier: 'pickup',
      label: 'Retirar na loja',
      priceCents: 0,
      estimatedDays: daysUntilDispatch,
      available: true,
      tag: 'local',
      whenLabel: whenText('Pronto para retirar hoje', 'Pronto para retirar'),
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
          // Sem "hoje": o nome fica gravado no pedido, que pode ser pago outro dia.
          label: 'Entrega expressa',
          priceCents: quote.feeCents,
          estimatedDays: daysUntilDispatch,
          whenLabel: whenText('Chega hoje', 'Chega'),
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
    const [contract, others] = await Promise.all([
      quoteCarriersCorreios(fromCep, destCep, pkg),
      meToken
        ? quoteCarriersMelhorEnvio(fromCep, destCep, pkg, productValueCents, meToken, sandbox)
        : quoteCarriersJadlog(fromCep, destCep, pkg, productValueCents),
    ]);
    const fromContract = new Set(contract.map(o => o.carrier));
    options.push(...contract, ...others.filter(o => !fromContract.has(o.carrier)));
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
