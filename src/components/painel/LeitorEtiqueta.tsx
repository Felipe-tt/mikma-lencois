'use client';
import { useEffect, useRef, useState } from 'react';

import { IconArrowRight, IconCamera } from '@/components/ui/Icon';
import { lerCodigo } from '@/lib/inventory/pecas';

import { degrauAbaixo, nivelDoAparelho, perfilDo } from './leitor/aparelho';
import { Cena, type TipoRetorno } from './leitor/cena';
import { criarLeitor, type Leitor } from './leitor/detector';
import { vigiarLuz } from './leitor/luz';

/** A mesma etiqueta só conta de novo depois de sair da frente da câmera e voltar, e não antes disso. */
const REPETIR_MS = 2500;
/** Sem aparecer por esse tempo, a etiqueta "saiu" da frente da câmera. */
const SAIU_MS = 1200;

/**
 * Resposta a uma leitura, desenhada em cima do próprio código: verde (ok),
 * vermelho (erro) ou amarelo (aviso), com `texto` numa etiqueta logo
 * abaixo. `codigo` diz de qual etiqueta é (com várias à vista, cada uma
 * fica com a sua cor). `n` muda a cada leitura.
 */
export interface RetornoLeitura {
  tipo: TipoRetorno;
  n: number;
  texto?: string;
  codigo?: string;
}

interface Volta {
  current: ReturnType<typeof setTimeout> | undefined;
}

/** Foca a câmera num ponto (fração do vídeo) e, 2,5 s depois, volta ao foco contínuo. */
function focarCamera(t: MediaStreamTrack, p: { x: number; y: number }, volta: Volta) {
  const caps = (t.getCapabilities?.() ?? {}) as { focusMode?: string[] };
  const modo = caps.focusMode?.includes('single-shot')
    ? 'single-shot'
    : caps.focusMode?.includes('continuous')
      ? 'continuous'
      : undefined;
  t.applyConstraints({
    advanced: [{ pointsOfInterest: [p], ...(modo ? { focusMode: modo } : {}) } as MediaTrackConstraintSet],
  }).catch(() => undefined);
  if (modo === 'single-shot' && caps.focusMode?.includes('continuous')) {
    clearTimeout(volta.current);
    volta.current = setTimeout(() => {
      t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
    }, 2500);
  }
}

function vezes(z: { min: number; atual: number }) {
  return `${(z.atual / z.min).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×`;
}

/**
 * Leitor contínuo das etiquetas das peças, pela câmera traseira. Acha os
 * QR na imagem, vários de uma vez, e desenha em cima deles (ver
 * leitor/cena.ts). No Android usa o leitor do aparelho, por janelas e com
 * realce na GPU (leitor/motor.ts); senão, o jsQR num worker. Resolução da
 * câmera e ritmo da leitura seguem o celular (leitor/aparelho.ts): no
 * fraco, a imagem continua fluida e a leitura espaça. Dois dedos dão
 * zoom na câmera; um toque foca naquele ponto. Cada etiqueta lida chama `onCodigo` uma vez; o som, a vibração
 * e o `retorno` ficam com quem usa, que sabe se a peça foi aceita. QR de
 * fora da loja ganha um contorno cinza e não conta. Sem câmera, sobra o
 * campo para digitar.
 *
 * `pausado` só para de ler: a câmera continua aberta, sem piscar a imagem
 * nem pedir permissão de novo entre uma baixa e outra. Com a aba escondida,
 * a leitura para e a câmera desliga a imagem até a pessoa voltar.
 */
export function LeitorEtiqueta({
  onCodigo,
  pausado = false,
  retorno,
}: {
  onCodigo: (codigo: string) => void;
  pausado?: boolean;
  retorno?: RetornoLeitura | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const cena = useRef<Cena | null>(null);
  const trilha = useRef<MediaStreamTrack | null>(null);
  const recentes = useRef(new Map<string, number>());
  const vistos = useRef(new Map<string, number>());
  const aviso = useRef(onCodigo);
  const pausadoRef = useRef(pausado);
  const [pronta, setPronta] = useState(false);
  const [erro, setErro] = useState('');
  const [temLanterna, setTemLanterna] = useState(false);
  const [lanterna, setLanterna] = useState(false);
  const [digitado, setDigitado] = useState('');
  const [erroDigitado, setErroDigitado] = useState('');
  const [digitar, setDigitar] = useState(false);
  const [zoom, setZoom] = useState<{ min: number; max: number; step: number; atual: number } | null>(null);
  /** `?leitor=debug` na página: mostra quantas leituras por segundo, tempo de cada uma e onde achou. */
  const [diag, setDiag] = useState('');
  const leitorRef = useRef<Leitor | null>(null);
  const voltaFoco = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** A luz acende sozinha no escuro; se a pessoa apagar, não acende de novo. */
  const apagouNaMao = useRef(false);
  const lanternaRef = useRef(false);
  /** Zoom automático ligado (o timer que desfaz); `zoomManual`: a pessoa mexeu no zoom, o automático não mexe mais. */
  const zoomAuto = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zoomManual = useRef(false);
  function desfazerZoomAuto(t: MediaStreamTrack) {
    if (zoomAuto.current) clearTimeout(zoomAuto.current);
    zoomAuto.current = null;
    if (zoomManual.current) return;
    const z = (t.getCapabilities?.() ?? {}) as { zoom?: { min: number } };
    if (!z.zoom) return;
    t.applyConstraints({ advanced: [{ zoom: z.zoom.min } as MediaTrackConstraintSet] }).catch(() => undefined);
    setZoom(atual => (atual ? { ...atual, atual: atual.min } : atual));
  }

  useEffect(() => {
    aviso.current = onCodigo;
  }, [onCodigo]);
  useEffect(() => {
    pausadoRef.current = pausado;
    leitorRef.current?.pausar(pausado || document.hidden);
  }, [pausado]);
  useEffect(() => {
    if (retorno) cena.current?.retorno(retorno.tipo, retorno.texto, retorno.codigo);
  }, [retorno]);

  /** `digitado`: veio do campo, não da câmera, então não passa pelo filtro de repetição. */
  function entregar(texto: string, digitado = false): 'novo' | 'repetido' | null {
    const codigo = lerCodigo(texto);
    if (!codigo) return null;
    const agora = Date.now();
    if (!digitado) {
      // Parada na frente da lente, a etiqueta é lida várias vezes por
      // segundo: só conta de novo se saiu de vista e voltou.
      const antes = vistos.current.get(codigo) ?? 0;
      vistos.current.set(codigo, agora);
      const entregue = recentes.current.get(codigo);
      if (entregue !== undefined && (agora - antes < SAIU_MS || agora - entregue < REPETIR_MS)) return 'repetido';
    }
    recentes.current.set(codigo, agora);
    cena.current?.lendo(codigo);
    aviso.current(codigo);
    return 'novo';
  }

  useEffect(() => {
    let parar = false;
    let stream: MediaStream | null = null;
    let leitor: Leitor | null = null;
    let pararLuz: (() => void) | undefined;

    async function iniciar() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErro('Este navegador não abre a câmera. Digite o código abaixo.');
        return;
      }
      // A política de câmera vale para a página aberta primeiro. Quem chegou
      // ao painel navegando pela loja precisa recarregar uma vez.
      const fp = (document as Document & { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
      if (fp?.allowsFeature('camera')) {
        try {
          sessionStorage.removeItem('leitor-recarregou');
        } catch {
          /* ok */
        }
      }
      if (fp && !fp.allowsFeature('camera')) {
        // Uma vez só: se nem recarregando liberar, mostra o aviso.
        let recarregou = false;
        try {
          recarregou = sessionStorage.getItem('leitor-recarregou') === '1';
          sessionStorage.setItem('leitor-recarregou', '1');
        } catch {
          recarregou = true;
        }
        if (!recarregou) {
          window.location.reload();
          return;
        }
        setErro('A câmera está bloqueada nesta página. Feche e abra o painel de novo.');
        return;
      }
      // Resolução e ritmo pelo celular (leitor/aparelho.ts). O leitor do
      // aparelho (Chrome no Android) lê por janelas (leitor/motor.ts) e tira
      // proveito de mais pixels; o jsQR roda na CPU e fica com menos. Nunca
      // 4K: no celular fraco a câmera, a GPU e a tela travariam juntas.
      const perfil = perfilDo(nivelDoAparelho());
      const temNativo = 'BarcodeDetector' in globalThis;
      const resJsqr = perfil.nivel === 'fraco' ? { w: 960, h: 720 } : { w: 1280, h: 960 };
      const res = temNativo ? perfil.camera : resJsqr;
      const [l, s] = await Promise.all([
        criarLeitor(perfil),
        navigator.mediaDevices
          .getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              // 4:3 é o formato do sensor: a imagem enche a área da câmera.
              width: { ideal: res.w },
              height: { ideal: res.h },
              frameRate: { ideal: 30 },
            },
            audio: false,
          })
          .catch(() => null),
      ]);
      leitor = l;
      stream = s;
      if (parar) {
        leitor?.fechar();
        stream?.getTracks().forEach(t => t.stop());
        return;
      }
      if (!stream) {
        setErro('Sem acesso à câmera. Toque no cadeado ao lado do endereço do site e libere a câmera.');
        return;
      }
      const t = stream.getVideoTracks()[0];
      if (!leitor?.nativo) {
        // Tinha o BarcodeDetector mas sem QR: o jsQR fica com a imagem menor.
        if (temNativo) {
          await t
            .applyConstraints({ width: { ideal: resJsqr.w }, height: { ideal: resJsqr.h }, frameRate: { ideal: 30 } })
            .catch(() => undefined);
        }
      } else {
        // Pouca luz: a câmera alonga a exposição e cai para 15 quadros por
        // segundo. Pedir no mínimo 24 deixa o vídeo fluido (a lanterna e a
        // compensação de exposição cuidam do resto).
        await t
          .applyConstraints({ width: { ideal: res.w }, height: { ideal: res.h }, frameRate: { min: 24, ideal: 30 } })
          .catch(() => undefined);
      }
      trilha.current = t;
      const caps = (t.getCapabilities?.() ?? {}) as MediaTrackCapabilities & {
        torch?: boolean;
        focusMode?: string[];
        zoom?: { min: number; max: number; step?: number };
      };
      setTemLanterna(!!caps.torch);
      if (caps.zoom && caps.zoom.max > caps.zoom.min) {
        setZoom({ min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1, atual: caps.zoom.min });
      }
      // Foco contínuo: etiqueta pequena perto da lente fica nítida.
      if (caps.focusMode?.includes('continuous')) {
        t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(
          () => undefined,
        );
      }
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      if (parar) return;
      setPronta(true);
      if (!leitor) {
        setErro('Este navegador não lê QR pela câmera. Digite o código abaixo.');
        return;
      }
      const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (tela.current) cena.current = new Cena(tela.current, v, reduzido, { dpr: perfil.dpr, fps: perfil.fpsCena });
      // Escuro: acende a luz sozinho (o leitor não pede nada a ninguém).
      pararLuz = vigiarLuz(v, t, escuroAgora => {
        if (!escuroAgora || !caps.torch || apagouNaMao.current || lanternaRef.current) return;
        t.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] })
          .then(() => {
            lanternaRef.current = true;
            setLanterna(true);
          })
          .catch(() => undefined);
      });

      leitorRef.current = leitor;
      leitor.iniciar(
        v,
        achados => {
          if (!achados.length) return;
          const lidos = achados.map(a => ({ ...a, codigo: lerCodigo(a.texto) }));
          cena.current?.detectou(
            lidos.map(a => ({ chave: a.codigo ?? a.texto, cantos: a.cantos, valido: !!a.codigo })),
          );
          let leuNova = false;
          if (!pausadoRef.current) for (const a of lidos) if (a.codigo && entregar(a.codigo) === 'novo') leuNova = true;
          // Leu com o zoom automático: volta ao campo todo logo em seguida.
          if (leuNova && zoomAuto.current) {
            clearTimeout(zoomAuto.current);
            zoomAuto.current = setTimeout(() => desfazerZoomAuto(t), 500);
          }
        },
        {
          // Leitura lenta demais para este celular: a câmera desce um degrau.
          baixar: () => {
            const st = t.getSettings?.() ?? {};
            const d = degrauAbaixo(st.width ?? v.videoWidth, st.height ?? v.videoHeight);
            if (d) {
              t.applyConstraints({
                width: { ideal: d.w },
                height: { ideal: d.h },
                frameRate: { min: 24, ideal: 30 },
              }).catch(() => undefined);
            }
          },
          // O motor viu cara de QR que não lê: foca ali, sem ninguém tocar.
          aoFocar: p => focarCamera(t, p, voltaFoco),
          // Nem focando leu: zoom da câmera por 3 s (ou até ler), só se ninguém mexeu no zoom.
          aoAmpliar: p => {
            const z = caps.zoom;
            if (!z || zoomManual.current || zoomAuto.current) return;
            const alvo = Math.min(z.max, z.min * 2);
            if (alvo <= z.min) return;
            zoomAuto.current = setTimeout(() => desfazerZoomAuto(t), 3000);
            t.applyConstraints({ advanced: [{ zoom: alvo } as MediaTrackConstraintSet] }).catch(() => undefined);
            setZoom(atual => (atual ? { ...atual, atual: alvo } : atual));
            focarCamera(t, p, voltaFoco);
          },
        },
      );
      leitor.pausar(pausadoRef.current || document.hidden);
    }
    // Aba escondida (outro app, tela apagada): para de ler e desliga a
    // imagem da câmera; volta sozinho, sem pedir permissão de novo.
    const aoMudarVisibilidade = () => {
      const escondida = document.hidden;
      const t = trilha.current;
      if (t) t.enabled = !escondida;
      leitorRef.current?.pausar(escondida || pausadoRef.current);
    };
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    iniciar();
    const volta = voltaFoco;
    const auto = zoomAuto;
    return () => {
      parar = true;
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      clearTimeout(volta.current);
      if (auto.current) clearTimeout(auto.current);
      pararLuz?.();
      leitor?.fechar();
      leitorRef.current = null;
      cena.current?.destruir();
      cena.current = null;
      stream?.getTracks().forEach(t => t.stop());
      trilha.current = null;
    };
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('leitor') !== 'debug') return;
    // Quadros que o <video> mostra por segundo: diz se o lento é a câmera ou a tela.
    let quadrosVideo = 0,
      rv = 0,
      vivo = true;
    const contar = () => {
      const v = video.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }) | null;
      if (!vivo || !v?.requestVideoFrameCallback) return;
      rv = v.requestVideoFrameCallback(() => {
        quadrosVideo++;
        contar();
      });
    };
    contar();
    let t0 = performance.now();
    const id = setInterval(() => {
      const agora = performance.now();
      const cam = (quadrosVideo * 1000) / (agora - t0);
      quadrosVideo = 0;
      t0 = agora;
      if (!rv) contar();
      const tr = trilha.current;
      const cp = tr?.getCapabilities?.();
      const fr = tr?.getSettings?.().frameRate;
      const fps = `câmera ${cam.toFixed(0)} fps (pede ${fr ? fr.toFixed(0) : '?'}) · tela ${(cena.current?.fps ?? 0).toFixed(0)} fps\nmáx ${cp?.width?.max ?? '?'}x${cp?.height?.max ?? '?'}`;
      const e = leitorRef.current?.estatistica();
      if (!e) {
        setDiag(`${leitorRef.current ? 'leitor no worker do jsQR' : 'abrindo…'}\n${fps}`);
        return;
      }
      const onde = Object.entries(e.janelas)
        .map(([k, n]) => `${k} ${n}`)
        .join(' · ');
      setDiag(
        `${fps}\n${e.porSegundo.toFixed(0)}/s · ${e.mediaMs.toFixed(0)} ms · ${e.leitores} leitores\nvídeo ${e.video} · inteiro ${e.inteiro}${e.movendo ? ' · mexendo' : ''}\nfocos ${e.focos} · nitidez ${(e.nitidez * 100).toFixed(0)}\n${onde}`,
      );
    }, 1000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, []);

  async function alternarLanterna() {
    const t = trilha.current;
    if (!t) return;
    const ligar = !lanterna;
    try {
      await t.applyConstraints({ advanced: [{ torch: ligar } as MediaTrackConstraintSet] });
      if (!ligar) apagouNaMao.current = true;
      lanternaRef.current = ligar;
      setLanterna(ligar);
    } catch {
      setTemLanterna(false);
    }
  }

  /** Zoom da própria câmera (mais pixels de verdade na etiqueta, não só ampliação). */
  const zoomPedido = useRef<number | null>(null);
  function aplicarZoom(valor: number) {
    const t = trilha.current;
    if (!t || !zoom) return;
    zoomManual.current = true;
    if (zoomAuto.current) {
      clearTimeout(zoomAuto.current);
      zoomAuto.current = null;
    }
    const z = Math.min(zoom.max, Math.max(zoom.min, Math.round(valor / zoom.step) * zoom.step));
    setZoom(atual => (atual ? { ...atual, atual: z } : atual));
    // Junta os pedidos do gesto: um applyConstraints por vez.
    const pendente = zoomPedido.current !== null;
    zoomPedido.current = z;
    if (pendente) return;
    const enviar = () => {
      const alvo = zoomPedido.current;
      if (alvo === null) return;
      t.applyConstraints({ advanced: [{ zoom: alvo } as MediaTrackConstraintSet] })
        .catch(() => undefined)
        .finally(() => {
          if (zoomPedido.current === alvo) zoomPedido.current = null;
          else enviar();
        });
    };
    enviar();
  }
  function proximoZoom() {
    if (!zoom) return;
    const passos = [1, 2, 3].map(f => zoom.min * f).filter(z => z <= zoom.max + 0.01);
    const i = passos.findIndex(z => z > zoom.atual + 0.05);
    aplicarZoom(i === -1 ? passos[0] : passos[i]);
  }

  // Pinça para o zoom; toque simples para focar naquele ponto.
  const dedos = useRef(new Map<number, { x: number; y: number }>());
  const pinca = useRef<{ d0: number; z0: number } | null>(null);
  const toque = useRef<{ x: number; y: number; t: number } | null>(null);
  function distDedos() {
    const [a, b] = [...dedos.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  function aoTocar(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dedos.current.size === 2 && zoom) {
      pinca.current = { d0: distDedos(), z0: zoom.atual };
      toque.current = null;
    } else if (dedos.current.size === 1) toque.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }
  function aoMover(e: React.PointerEvent<HTMLDivElement>) {
    if (!dedos.current.has(e.pointerId)) return;
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinca.current && dedos.current.size === 2) {
      aplicarZoom((pinca.current.z0 * distDedos()) / Math.max(1, pinca.current.d0));
    }
  }
  function aoSoltar(e: React.PointerEvent<HTMLDivElement>) {
    if (!dedos.current.delete(e.pointerId)) return;
    if (dedos.current.size < 2) pinca.current = null;
    const tq = toque.current;
    toque.current = null;
    if (!tq || dedos.current.size || e.timeStamp - tq.t > 350 || Math.hypot(e.clientX - tq.x, e.clientY - tq.y) > 12) {
      return;
    }
    focarEm(e.currentTarget, e.clientX, e.clientY);
  }
  function focarEm(el: HTMLElement, cx: number, cy: number) {
    const t = trilha.current,
      c = cena.current;
    if (!t || !c) return;
    const r = el.getBoundingClientRect();
    const x = cx - r.left,
      y = cy - r.top;
    const p = c.noVideo(x, y);
    if (!p) return;
    c.foco(x, y);
    focarCamera(t, p, voltaFoco);
  }

  return (
    <div className="flex flex-col gap-3">
      {erro ? (
        <div className="border border-mist flex flex-col items-center gap-3 rounded-2xl border-dashed bg-warm px-6 py-8 text-center">
          <span className="bg-paper flex h-12 w-12 items-center justify-center rounded-full text-mid">
            <IconCamera size={20} />
          </span>
          <p className="max-w-xs text-[15px] leading-relaxed text-mid">{erro}</p>
        </div>
      ) : (
        <div
          onPointerDown={aoTocar}
          onPointerMove={aoMover}
          onPointerUp={aoSoltar}
          onPointerCancel={aoSoltar}
          className={`relative aspect-[4/3] overflow-hidden rounded-2xl bg-ink shadow-[0_12px_32px_-16px_rgb(0_0_0/0.5)] select-none ${zoom ? 'touch-none' : 'touch-pan-y'}`}
        >
          <video
            ref={video}
            muted
            playsInline
            className={`h-full w-full object-cover transition-opacity duration-500 ${pronta ? 'opacity-100' : 'opacity-0'}`}
          />
          {!pronta && (
            <p className="absolute inset-0 flex items-center justify-center text-[15px] text-white/80">
              Abrindo a câmera…
            </p>
          )}

          <canvas ref={tela} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/40 to-transparent"
          />

          <p className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-4 py-2 text-[15px] font-semibold whitespace-nowrap text-white backdrop-blur-sm sm:text-[14px]">
            {pausado ? 'Salvando…' : 'Mostre as etiquetas aqui'}
          </p>

          {diag && (
            <pre className="absolute top-14 left-3 rounded-lg bg-black/60 px-2 py-1 font-mono text-[13px] leading-snug text-white sm:text-[12px]">
              {diag}
            </pre>
          )}

          {zoom && (
            <button
              type="button"
              onClick={proximoZoom}
              aria-label={`Zoom da câmera: ${vezes(zoom)}. Toque para mudar, ou abra dois dedos na imagem.`}
              className={`tabular-nums absolute right-3 flex h-12 min-w-12 items-center justify-center rounded-full bg-black/50 px-3 text-[15px] font-semibold text-white backdrop-blur-sm sm:text-[14px] ${temLanterna ? 'bottom-[4.25rem]' : 'bottom-3'}`}
            >
              {vezes(zoom)}
            </button>
          )}

          {temLanterna && (
            <button
              type="button"
              onClick={alternarLanterna}
              aria-pressed={lanterna}
              aria-label={lanterna ? 'Apagar a luz' : 'Acender a luz'}
              className={`absolute right-3 bottom-3 flex h-12 items-center justify-center gap-1.5 rounded-full px-4 text-[15px] font-semibold backdrop-blur-sm transition-colors sm:text-[14px] ${lanterna ? 'bg-white text-ink' : 'bg-black/50 text-white'}`}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6c0 2-2 2-2 4v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V10c0-2-2-2-2-4V2h12z" />
                <line x1="6" y1="6" x2="18" y2="6" />
                <line x1="12" y1="12" x2="12" y2="12" />
              </svg>
              <span aria-hidden="true">Luz</span>
            </button>
          )}
        </div>
      )}

      {!erro && !digitar ? (
        <button
          type="button"
          onClick={() => setDigitar(true)}
          className="self-center px-3 py-2 text-[15px] font-semibold text-mid underline underline-offset-4 hover:text-ink sm:text-[14.5px]"
        >
          Não leu? Digite o código
        </button>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault();
            if (entregar(digitado, true)) {
              setDigitado('');
              setErroDigitado('');
            } else setErroDigitado('Código inválido. São 8 letras e números, como 7H3K-9QXA.');
          }}
        >
          <input
            value={digitado}
            onChange={e => setDigitado(e.target.value)}
            placeholder="Código da etiqueta"
            autoFocus={digitar}
            aria-label="Código da etiqueta"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            className="border border-mist bg-paper h-14 min-w-0 flex-1 rounded-2xl px-4 font-mono !text-[18px] tracking-wider text-ink uppercase placeholder:font-sans placeholder:text-[15.5px] placeholder:tracking-normal placeholder:text-faint placeholder:normal-case focus:border-ink focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Conferir o código"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-ink text-paper transition-colors hover:bg-ink/80"
          >
            <IconArrowRight size={22} />
          </button>
        </form>
      )}
      {erroDigitado && (
        <p role="alert" className="-mt-1 text-[15px] font-medium text-red-700 sm:text-[14px]">
          {erroDigitado}
        </p>
      )}
    </div>
  );
}
