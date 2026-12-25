// Cotação nas transportadoras (Melhor Envio, Jadlog, Correios contrato), com
// cache por CEP. Quem junta tudo e decide o preço é shippingPricing.ts.
import 'server-only';

import { onlyDigits } from '@/lib/shared/masks';
import { quoteCorreiosContract, correiosContractConfigured } from '@/lib/shipping/correiosContract';
import { cachedCarrierQuote } from '@/lib/shipping/shippingQuoteCache';
import type { PackageDimensions, ShippingOption } from '@/lib/shipping/types';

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

// Serviços do Melhor Envio que a loja conhece pelo id; o resto vai com o
// nome que a API manda.
const ME_SERVICES = new Map<string, Pick<ShippingOption, 'carrier' | 'label' | 'tag'>>([
  ['1', { carrier: 'correios_pac', label: 'Correios PAC', tag: 'economico' }],
  ['2', { carrier: 'correios_sedex', label: 'Correios SEDEX', tag: 'rapido' }],
  ['7', { carrier: 'jadlog_package', label: 'Jadlog Package', tag: 'economico' }],
  ['18', { carrier: 'jadlog_expresso', label: 'Jadlog Expresso', tag: 'rapido' }],
]);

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
    from: { postal_code: onlyDigits(fromCep) },
    to: { postal_code: onlyDigits(toCep) },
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
        const known = ME_SERVICES.get(id);
        return {
          carrier: known?.carrier ?? `melhor_envio_${id}`,
          label: known?.label ?? s.name,
          priceCents: Math.round(price * 100),
          estimatedDays: days,
          available: true,
          tag: known?.tag,
        } satisfies ShippingOption;
      });
  } catch (e) {
    console.warn('[MelhorEnvio] erro de rede/timeout, transportadora omitida:', e instanceof Error ? e.message : e);
    return [];
  }
}

// Preço fixo de reserva (sem cotação de verdade da transportadora).
export const PLACEHOLDER = new WeakSet<ShippingOption>();
const placeholder = (o: ShippingOption) => {
  PLACEHOLDER.add(o);
  return o;
};

/**
 * True só quando o ViaCEP responde que o CEP não existe. Fora do ar ou
 * lento conta como "não sei" (false), para a venda não parar.
 */
export async function cepNotFound(cep: string): Promise<boolean> {
  const clean = onlyDigits(cep);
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
            cepOrigem: onlyDigits(fromCep),
            cepDestino: onlyDigits(toCep),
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
      const value = parseFloat(data?.frete?.vlfrete ?? '0');
      const deadline = parseInt(data?.frete?.prazo ?? '7', 10);
      if (value <= 0) continue;
      results.push({
        carrier: svc.modalidade === 3 ? 'jadlog_package' : 'jadlog_expresso',
        label: svc.label,
        priceCents: Math.round(value * 100),
        estimatedDays: deadline,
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

// ── Cotações das transportadoras pelo cache (src/lib/shipping/shippingQuoteCache.ts) ──
// Só o preço e o prazo crus da transportadora. Frete grátis, cupom, caixa de
// frete, prazo de postagem e Uber são aplicados depois, a cada cotação.

export function quoteCarriersCorreios(
  fromCep: string,
  toCep: string,
  pkg: PackageDimensions,
): Promise<ShippingOption[]> {
  if (!correiosContractConfigured()) return quoteCorreiosContract(fromCep, toCep, pkg);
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
    () => quoteCorreiosContract(fromCep, toCep, pkg),
    // PAC e SEDEX juntos: se um falhou, o Melhor Envio cobre agora e o
    // contrato é tentado de novo na próxima cotação.
    { cacheable: o => o.length === 2 },
  );
}

export function quoteCarriersMelhorEnvio(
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

export function quoteCarriersJadlog(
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
