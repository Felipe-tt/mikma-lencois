/**
 * O que está escrito na página, copiado para uma imagem: é o que
 * a onda leva embora quando o passo troca. Entende o que estas telas têm: texto,
 * campos, botões, caixa de marcar e ícones de traço.
 */
/** Recado de erro e força da senha não viram estampa do lençol. */
const FORA = '.aut-erro, .aut-recado, [role=alert], .aut-forca, .aut-forca + .aut-dica, .sr-only, [hidden]';

/**
 * O que se copia de um campo. Senha nunca: nem as letras, nem as bolinhas
 * (contariam quantas letras tem), nem quando a pessoa tocou em "Mostrar".
 */
export function textoDoCampo(campo: { type: string; value: string; placeholder: string; autocomplete: string }) {
  if (campo.type === 'password' || campo.autocomplete.includes('password')) return '';
  return campo.value || campo.placeholder;
}

const px = (v: string) => parseFloat(v) || 0;
const visivel = (cor: string) => cor !== 'transparent' && !/^rgba\(.*, 0\)$/.test(cor);

export function fotografar(pagina: HTMLElement, densidade: number) {
  const tela = document.createElement('canvas');
  const origem = pagina.getBoundingClientRect();
  tela.width = Math.round(pagina.clientWidth * densidade);
  tela.height = Math.round(pagina.offsetHeight * densidade);
  const x = tela.getContext('2d')!;
  x.scale(densidade, densidade);
  x.translate(-origem.left, -origem.top);

  const letra = (s: CSSStyleDeclaration, cor = s.color) => {
    x.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    if ('letterSpacing' in x) x.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing;
    x.fillStyle = cor;
  };
  const caixa = (r: DOMRect, raio: number, dentro: number) => {
    const [l, t, w, h] = [r.left + dentro, r.top + dentro, r.width - 2 * dentro, r.height - 2 * dentro];
    x.beginPath();
    if (typeof x.roundRect === 'function') x.roundRect(l, t, w, h, Math.min(raio, h / 2));
    else x.rect(l, t, w, h);
  };
  /** Fundo e borda; o botão principal leva a sombra dele junto. */
  function fundo(el: Element, r: DOMRect, s: CSSStyleDeclaration) {
    const raio = px(s.borderTopLeftRadius);
    if (visivel(s.backgroundColor)) {
      x.save();
      if (el.matches('.aut-botao') && s.boxShadow !== 'none') {
        x.shadowColor = 'rgb(20 10 4 / 0.34)';
        x.shadowBlur = 9 * densidade;
        x.shadowOffsetY = 4 * densidade;
      }
      x.fillStyle = s.backgroundColor;
      caixa(r, raio, 0);
      x.fill();
      x.restore();
    }
    const borda = px(s.borderTopWidth);
    if (!borda || s.borderTopStyle === 'none') return;
    x.strokeStyle = s.borderTopColor;
    x.lineWidth = borda;
    caixa(r, raio - borda / 2, borda / 2);
    x.stroke();
  }
  function traco(el: SVGPathElement, s: CSSStyleDeclaration) {
    const svg = el.ownerSVGElement;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const v = svg.viewBox.baseVal;
    const p = new Path2D(el.getAttribute('d') ?? '');
    x.save();
    x.translate(r.left, r.top);
    x.scale(r.width / v.width, r.height / v.height);
    if (s.fill !== 'none') {
      x.fillStyle = s.fill;
      x.fill(p);
    }
    if (s.stroke !== 'none') {
      x.strokeStyle = s.stroke;
      x.lineWidth = px(s.strokeWidth);
      x.lineCap = x.lineJoin = 'round';
      x.stroke(p);
    }
    x.restore();
  }
  function campo(el: HTMLInputElement, r: DOMRect, s: CSSStyleDeclaration) {
    const t = textoDoCampo(el);
    if (!t) return;
    x.save();
    caixa(r, 0, px(s.borderTopWidth));
    x.clip();
    letra(s, el.value ? s.color : getComputedStyle(el, '::placeholder').color);
    const m = x.measureText(t);
    const y = r.top + (r.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
    x.fillText(t, r.left + px(s.paddingLeft) + px(s.borderLeftWidth), y);
    x.restore();
  }
  /** Palavra por palavra: a quebra de linha é a do navegador. */
  function texto(no: Text, s: CSSStyleDeclaration) {
    const faixa = document.createRange();
    letra(s);
    for (const p of no.data.matchAll(/\S+/g)) {
      faixa.setStart(no, p.index);
      faixa.setEnd(no, p.index + p[0].length);
      const r = faixa.getBoundingClientRect();
      const palavra = s.textTransform === 'capitalize' ? p[0][0].toUpperCase() + p[0].slice(1) : p[0];
      const m = x.measureText(palavra);
      const y = r.top + (r.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
      x.fillText(palavra, r.left, y);
      if (s.textDecorationLine !== 'underline') continue;
      const segue = p.index + p[0].length < no.data.trimEnd().length ? px(s.fontSize) * 0.28 : 0;
      x.fillStyle = s.textDecorationColor;
      x.fillRect(r.left, y + px(s.textUnderlineOffset), r.width + segue, Math.max(1, px(s.textDecorationThickness)));
      x.fillStyle = s.color;
    }
  }

  for (const el of pagina.querySelectorAll('.aut-passo *')) {
    if (el.closest(FORA)) continue;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (!r.width || s.visibility === 'hidden') continue;
    if (el instanceof SVGPathElement) {
      traco(el, s);
      continue;
    }
    fundo(el, r, s);
    if (el instanceof HTMLInputElement) {
      campo(el, r, s);
      continue;
    }
    for (const no of el.childNodes) if (no instanceof Text) texto(no, s);
  }
  return tela;
}

/** O pedaço do pano que se vê na janela. */
export function recortar(pano: HTMLCanvasElement, pagina: HTMLElement) {
  const k = pano.width / pagina.clientWidth;
  const c = document.createElement('canvas');
  c.width = pano.width;
  c.height = Math.round(innerHeight * k);
  c.getContext('2d')!.drawImage(pano, 0, Math.round(pagina.getBoundingClientRect().top * k));
  return c;
}
