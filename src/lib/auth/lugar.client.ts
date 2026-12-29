import { CHAVE_DO_LUGAR, type Lugar } from './ceu';

/**
 * Onde a pessoa está, por alto, só para a luz da tela acompanhar o sol. Vem
 * do endereço de internet (/api/lugar), sem pedir permissão, e fica apenas
 * nesta aba. Sem resposta, vale a cidade do fuso do aparelho.
 */
const DO_FUSO: Record<string, [number, number]> = {
  Sao_Paulo: [-23.5, -46.6],
  Bahia: [-13, -38.5],
  Fortaleza: [-3.7, -38.5],
  Recife: [-8, -34.9],
  Maceio: [-9.7, -35.7],
  Belem: [-1.5, -48.5],
  Araguaina: [-7.2, -48.2],
  Santarem: [-2.4, -54.7],
  Manaus: [-3.1, -60],
  Cuiaba: [-15.6, -56.1],
  Campo_Grande: [-20.4, -54.6],
  Porto_Velho: [-8.8, -63.9],
  Boa_Vista: [2.8, -60.7],
  Rio_Branco: [-10, -67.8],
};

function lerLugar(texto: string | null): Lugar | null {
  const [lat, lon, ...mais] = (texto || 'x').split(',').map(Number);
  if (mais.length || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  return { lat, lon };
}
function guardado(): Lugar | null {
  try {
    return lerLugar(sessionStorage.getItem(CHAVE_DO_LUGAR));
  } catch {
    return null;
  }
}
function doFuso(): Lugar {
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone?.split('/').pop() ?? '';
  const [lat, lon] = DO_FUSO[fuso] ?? [-23.5, -new Date().getTimezoneOffset() / 4];
  return { lat, lon };
}

let achado: Lugar | null = null;
/** O melhor que se sabe agora. */
export const lugarDeAgora = () => (achado ??= guardado() ?? doFuso());

let pedido: Promise<void> | null = null;
/** Pergunta uma vez por aba. Nunca falha: na dúvida fica o fuso. */
export function descobrirLugar(): Promise<void> {
  if (guardado()) return Promise.resolve();
  return (pedido ??= fetch('/api/lugar', { signal: AbortSignal.timeout(2500) })
    .then(r => (r.ok ? r.json() : null))
    .then((d: { lugar?: Lugar | null } | null) => {
      const lugar = d?.lugar && lerLugar(`${d.lugar.lat},${d.lugar.lon}`);
      if (!lugar) return;
      achado = lugar;
      sessionStorage.setItem(CHAVE_DO_LUGAR, `${lugar.lat},${lugar.lon}`);
    })
    .catch(() => {}));
}
