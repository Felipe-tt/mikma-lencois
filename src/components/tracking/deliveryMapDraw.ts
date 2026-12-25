import type { StyleSpecification } from 'maplibre-gl';

export interface Pt {
  lat: number;
  lng: number;
}

// Mapa vetorial claro, no estilo do app da Uber. OpenFreeMap: gratuito, sem
// chave e sem limite de uso. Se não carregar, cai pros tiles do OSM.
export const VECTOR_STYLE = 'https://tiles.openfreemap.org/styles/positron';
export const RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap',
    },
  },
  layers: [
    { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.85, 'raster-brightness-min': 0.15 } },
  ],
};

export const INK = '#111111';
// Leva quase o intervalo entre posições (10s): o carro anda sem parar, como na Uber.
export const ANIM_MS = 9000;

export function el(html: string, className = ''): HTMLDivElement {
  const d = document.createElement('div');
  d.className = className;
  d.innerHTML = html;
  return d;
}

// Pino no estilo da Uber: ponto preto com etiqueta preta ao lado.
export function pinHtml(kind: 'store' | 'home', label: string): string {
  const esc = label.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<span class="sd-dot sd-dot-${kind}"></span><span class="sd-tag"><span class="sd-eta" hidden></span><span class="sd-tag-text">${esc}</span></span>`;
}

// Ícones vistos de cima, frente pra cima (rumo 0 = norte), como no app da
// Uber. Depois da coleta aparece o pacote verde em cima, como na Uber.
const BOX = '#06C167';
function boxSvg(x: number, y: number, w: number, h: number): string {
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.6" fill="${BOX}" stroke="#04883F" stroke-width="1"/>` +
    `<path d="M${x + w / 2} ${y + 1}V${y + h - 1}M${x + 1} ${y + h / 2}H${x + w - 1}" stroke="#fff" stroke-opacity=".75" stroke-width="1.2"/>`
  );
}

const CAR_ICON = (loaded: boolean) => `<svg viewBox="0 0 24 44" width="21" height="38" aria-hidden="true">
  <rect x="2" y="2" width="20" height="40" rx="7" fill="#fff" stroke="${INK}" stroke-width="1.6"/>
  <rect x="5" y="9" width="14" height="6.5" rx="2.5" fill="${INK}"/>
  <rect x="5.5" y="31" width="13" height="4.5" rx="2" fill="${INK}" opacity=".8"/>
  ${loaded ? boxSvg(5.5, 16.5, 13, 12.5) : ''}
</svg>`;

// Moto: roda da frente, guidão, banco e roda de trás; o baú vai na traseira.
const MOTORCYCLE_ICON = (loaded: boolean) => `<svg viewBox="0 0 24 44" width="19" height="35" aria-hidden="true">
  <rect x="9.5" y="2" width="5" height="9" rx="2.5" fill="${INK}"/>
  <path d="M4 12.5h16" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
  <rect x="7.5" y="11" width="9" height="19" rx="4.5" fill="#fff" stroke="${INK}" stroke-width="1.6"/>
  <rect x="9.5" y="16" width="5" height="9" rx="2.5" fill="${INK}" opacity=".85"/>
  <rect x="9.5" y="31" width="5" height="10" rx="2.5" fill="${INK}"/>
  ${loaded ? boxSvg(5, 27, 14, 13) : ''}
</svg>`;

// Bicicleta: mais fina, com a mochila de entrega nas costas do entregador.
const BIKE_ICON = (loaded: boolean) => `<svg viewBox="0 0 24 44" width="18" height="33" aria-hidden="true">
  <rect x="10.5" y="2" width="3" height="11" rx="1.5" fill="${INK}"/>
  <path d="M5 13h14" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
  <path d="M12 13v17" stroke="${INK}" stroke-width="2"/>
  <circle cx="12" cy="21" r="4.5" fill="#fff" stroke="${INK}" stroke-width="1.6"/>
  <rect x="10.5" y="30" width="3" height="12" rx="1.5" fill="${INK}"/>
  ${loaded ? boxSvg(5.5, 19, 13, 11) : ''}
</svg>`;

export function courierIcon(vehicle: string | undefined, loaded: boolean): string {
  const v = (vehicle ?? 'car').toLowerCase();
  if (v === 'motorcycle' || v === 'scooter' || v === 'moto') return MOTORCYCLE_ICON(loaded);
  if (v === 'bicycle' || v === 'walker') return BIKE_ICON(loaded);
  return CAR_ICON(loaded);
}

export function bearing(a: Pt, b: Pt): number {
  const r = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x =
    Math.cos(a.lat * r) * Math.sin(b.lat * r) -
    Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

export function metersBetween(a: Pt, b: Pt): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r,
    dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(h));
}

/** Índice do ponto da rota mais perto do entregador (pra separar o já andado). */
export function nearestIndex(route: Pt[], p: Pt): number {
  let best = 0,
    bestD = Infinity;
  route.forEach((q, i) => {
    const d = (q.lat - p.lat) ** 2 + (q.lng - p.lng) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export const line = (pts: Pt[]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates: pts.map(p => [p.lng, p.lat]) },
});
