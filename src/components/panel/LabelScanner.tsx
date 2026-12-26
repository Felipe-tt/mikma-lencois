'use client';
import { useEffect, useRef, useState } from 'react';

import { IconCamera } from '@/components/ui/Icon';
import { readCode } from '@/lib/inventory/pieceCodes';

import { cameraError, type CameraError } from './scanner/cameraError';
import { startDebugOverlay } from './scanner/debugOverlay';
import { createScanner, type Scanner } from './scanner/detector';
import { deviceTier, profileFor } from './scanner/device';
import { fingerDistance, isTap } from './scanner/gestures';
import { watchLight } from './scanner/light';
import {
  cameraPolicy,
  focusCamera,
  stepDownCamera,
  TorchButton,
  TypedCodeForm,
  ZoomButton,
  nextZoomStep,
  trackCaps,
  tuneTrack,
} from './scanner/ScannerControls';
import { Scene } from './scanner/scene';
import type { FeedbackKind } from './scanner/sceneDraw';

/** A mesma etiqueta só conta de novo depois de sair da frente da câmera e voltar, e não antes disso. */
const REPEAT_MS = 2500;
/** Sem aparecer por esse tempo, a etiqueta "saiu" da frente da câmera. */
const LEFT_MS = 1200;

/**
 * Resposta a uma leitura, desenhada em cima do próprio código: verde (ok),
 * vermelho (erro) ou amarelo (aviso), com `texto` numa etiqueta logo
 * abaixo. `codigo` diz de qual etiqueta é (com várias à vista, cada uma
 * fica com a sua cor). `n` muda a cada leitura.
 */
export interface ScanResult {
  tipo: FeedbackKind;
  n: number;
  texto?: string;
  codigo?: string;
}

/**
 * Leitor contínuo das etiquetas das peças, pela câmera traseira. Acha os
 * QR na imagem, vários de uma vez, e desenha em cima deles (ver
 * scanner/scene.ts). No Android usa o leitor do aparelho, por janelas e com
 * realce na GPU (scanner/motor.ts); senão, o jsQR num worker. Resolução da
 * câmera e ritmo da leitura seguem o celular (scanner/device.ts): no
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
export function LabelScanner({
  onCodigo,
  pausado = false,
  retorno,
}: {
  onCodigo: (code: string) => void;
  pausado?: boolean;
  retorno?: ScanResult | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const recent = useRef(new Map<string, number>());
  const seen = useRef(new Map<string, number>());
  const notify = useRef(onCodigo);
  const pausedRef = useRef(pausado);
  const [ready, setReady] = useState(false);
  const [error, setErrorState] = useState<CameraError | null>(null);
  const setError = (text: string) => setErrorState({ text, retry: false });
  /** Imagem escura há um tempo (ver scanner/light.ts). */
  const [dark, setDark] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [torch, setTorch] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState('');
  const [typing, setTyping] = useState(false);
  const [zoom, setZoom] = useState<{ min: number; max: number; step: number; atual: number } | null>(null);
  /** `?leitor=debug` na página: mostra quantas leituras por segundo, tempo de cada uma e onde achou. */
  const [diag, setDiag] = useState('');
  const scannerRef = useRef<Scanner | null>(null);
  const focusRestore = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** A luz acende sozinha no escuro; se a pessoa apagar, não acende de novo. */
  const turnedOffByHand = useRef(false);
  const torchRef = useRef(false);
  /** Zoom automático ligado (o timer que desfaz); `zoomManual`: a pessoa mexeu no zoom, o automático não mexe mais. */
  const zoomAuto = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zoomManual = useRef(false);
  function undoAutoZoom(t: MediaStreamTrack) {
    if (zoomAuto.current) clearTimeout(zoomAuto.current);
    zoomAuto.current = null;
    if (zoomManual.current) return;
    const z = (t.getCapabilities?.() ?? {}) as { zoom?: { min: number } };
    if (!z.zoom) return;
    t.applyConstraints({ advanced: [{ zoom: z.zoom.min } as MediaTrackConstraintSet] }).catch(() => undefined);
    setZoom(prev => (prev ? { ...prev, atual: prev.min } : prev));
  }

  useEffect(() => {
    notify.current = onCodigo;
  }, [onCodigo]);
  useEffect(() => {
    pausedRef.current = pausado;
    scannerRef.current?.pausar(pausado || document.hidden);
  }, [pausado]);
  useEffect(() => {
    if (retorno) scene.current?.retorno(retorno.tipo, retorno.texto, retorno.codigo);
  }, [retorno]);

  /** `digitado`: veio do campo, não da câmera, então não passa pelo filtro de repetição. */
  function deliver(text: string, manual = false): 'novo' | 'repetido' | null {
    const code = readCode(text);
    if (!code) return null;
    const now = Date.now();
    if (!manual) {
      // Parada na frente da lente, a etiqueta é lida várias vezes por
      // segundo: só conta de novo se saiu de vista e voltou.
      const lastSeen = seen.current.get(code) ?? 0;
      seen.current.set(code, now);
      const delivered = recent.current.get(code);
      if (delivered !== undefined && (now - lastSeen < LEFT_MS || now - delivered < REPEAT_MS)) return 'repetido';
    }
    recent.current.set(code, now);
    scene.current?.lendo(code);
    notify.current(code);
    return 'novo';
  }

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let scanner: Scanner | null = null;
    let stopLight: (() => void) | undefined;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Este navegador não abre a câmera. Digite o código abaixo.');
        return;
      }
      const policy = cameraPolicy();
      if (policy === 'reload') {
        window.location.reload();
        return;
      }
      if (policy === 'blocked') {
        setError('A câmera está bloqueada nesta página. Feche e abra o painel de novo, ou digite o código abaixo.');
        return;
      }
      // Resolução e ritmo pelo celular (scanner/device.ts). O leitor do
      // aparelho (Chrome no Android) lê por janelas (scanner/motor.ts) e tira
      // proveito de mais pixels; o jsQR roda na CPU e fica com menos. Nunca
      // 4K: no celular fraco a câmera, a GPU e a tela travariam juntas.
      const profile = profileFor(deviceTier());
      const hasNative = 'BarcodeDetector' in globalThis;
      const resJsqr = profile.nivel === 'fraco' ? { w: 960, h: 720 } : { w: 1280, h: 960 };
      const res = hasNative ? profile.camera : resJsqr;
      let failure: CameraError | null = null;
      const [l, s] = await Promise.all([
        createScanner(profile),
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
          .catch((err: unknown) => {
            failure = cameraError(err instanceof Error ? err.name : undefined);
            return null;
          }),
      ]);
      scanner = l;
      stream = s;
      if (stopped) {
        scanner?.fechar();
        stream?.getTracks().forEach(t => t.stop());
        return;
      }
      if (!stream) {
        setErrorState(failure ?? cameraError(undefined));
        return;
      }
      const t = stream.getVideoTracks()[0];
      await tuneTrack(t, !!scanner?.nativo, hasNative, res, resJsqr);
      track.current = t;
      const caps = trackCaps(t);
      setHasTorch(!!caps.torch);
      if (caps.zoom && caps.zoom.max > caps.zoom.min) {
        setZoom({ min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1, atual: caps.zoom.min });
      }
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      if (stopped) return;
      setReady(true);
      if (!scanner) {
        setError('Este navegador não lê QR pela câmera. Digite o código abaixo.');
        return;
      }
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (canvas.current) {
        scene.current = new Scene(canvas.current, v, reducedMotion, { dpr: profile.dpr, fps: profile.fpsCena });
      }
      // Escuro: acende a luz sozinho (o leitor não pede nada a ninguém).
      stopLight = watchLight(v, t, darkNow => {
        setDark(darkNow);
        if (!darkNow || !caps.torch || turnedOffByHand.current || torchRef.current) return;
        t.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] })
          .then(() => {
            torchRef.current = true;
            setTorch(true);
          })
          .catch(() => undefined);
      });

      scannerRef.current = scanner;
      scanner.iniciar(
        v,
        found => {
          if (!found.length) return;
          const read = found.map(a => ({ ...a, codigo: readCode(a.texto) }));
          scene.current?.detectou(
            read.map(a => ({ chave: a.codigo ?? a.texto, cantos: a.cantos, valido: !!a.codigo })),
          );
          let readNew = false;
          if (!pausedRef.current) for (const a of read) if (a.codigo && deliver(a.codigo) === 'novo') readNew = true;
          // Leu com o zoom automático: volta ao campo todo logo em seguida.
          if (readNew && zoomAuto.current) {
            clearTimeout(zoomAuto.current);
            zoomAuto.current = setTimeout(() => undoAutoZoom(t), 500);
          }
        },
        {
          // Leitura lenta demais para este celular: a câmera desce um degrau.
          baixar: () => stepDownCamera(t, v),
          // O motor viu cara de QR que não lê: foca ali, sem ninguém tocar.
          aoFocar: p => focusCamera(t, p, focusRestore),
          // Nem focando leu: zoom da câmera por 3 s (ou até ler), só se ninguém mexeu no zoom.
          aoAmpliar: p => {
            const z = caps.zoom;
            if (!z || zoomManual.current || zoomAuto.current) return;
            const target = Math.min(z.max, z.min * 2);
            if (target <= z.min) return;
            zoomAuto.current = setTimeout(() => undoAutoZoom(t), 3000);
            t.applyConstraints({ advanced: [{ zoom: target } as MediaTrackConstraintSet] }).catch(() => undefined);
            setZoom(current => (current ? { ...current, atual: target } : current));
            focusCamera(t, p, focusRestore);
          },
        },
      );
      scanner.pausar(pausedRef.current || document.hidden);
    }
    // Aba escondida (outro app, tela apagada): para de ler e desliga a
    // imagem da câmera; volta sozinho, sem pedir permissão de novo.
    const onVisibilityChange = () => {
      const hidden = document.hidden;
      const t = track.current;
      if (t) t.enabled = !hidden;
      scannerRef.current?.pausar(hidden || pausedRef.current);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    start();
    const restore = focusRestore;
    const auto = zoomAuto;
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearTimeout(restore.current);
      if (auto.current) clearTimeout(auto.current);
      stopLight?.();
      scanner?.fechar();
      scannerRef.current = null;
      scene.current?.destruir();
      scene.current = null;
      stream?.getTracks().forEach(t => t.stop());
      track.current = null;
    };
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('leitor') !== 'debug') return;
    return startDebugOverlay({ video, track, scene, scanner: scannerRef }, setDiag);
  }, []);

  async function toggleTorch() {
    const t = track.current;
    if (!t) return;
    const turnOn = !torch;
    try {
      await t.applyConstraints({ advanced: [{ torch: turnOn } as MediaTrackConstraintSet] });
      if (!turnOn) turnedOffByHand.current = true;
      torchRef.current = turnOn;
      setTorch(turnOn);
    } catch {
      setHasTorch(false);
    }
  }

  /** Zoom da própria câmera (mais pixels de verdade na etiqueta, não só ampliação). */
  const requestedZoom = useRef<number | null>(null);
  function applyZoom(amount: number) {
    const t = track.current;
    if (!t || !zoom) return;
    zoomManual.current = true;
    if (zoomAuto.current) {
      clearTimeout(zoomAuto.current);
      zoomAuto.current = null;
    }
    const z = Math.min(zoom.max, Math.max(zoom.min, Math.round(amount / zoom.step) * zoom.step));
    setZoom(current => (current ? { ...current, atual: z } : current));
    // Junta os pedidos do gesto: um applyConstraints por vez.
    const pending = requestedZoom.current !== null;
    requestedZoom.current = z;
    if (pending) return;
    const send = () => {
      const target = requestedZoom.current;
      if (target === null) return;
      t.applyConstraints({ advanced: [{ zoom: target } as MediaTrackConstraintSet] })
        .catch(() => undefined)
        .finally(() => {
          if (requestedZoom.current === target) requestedZoom.current = null;
          else send();
        });
    };
    send();
  }
  function nextZoom() {
    if (zoom) applyZoom(nextZoomStep(zoom));
  }

  // Pinça para o zoom; toque simples para focar naquele ponto.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; z0: number } | null>(null);
  const tap = useRef<{ x: number; y: number; t: number } | null>(null);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 2 && zoom) {
      pinch.current = { d0: fingerDistance(fingers.current), z0: zoom.atual };
      tap.current = null;
    } else if (fingers.current.size === 1) tap.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && fingers.current.size === 2) {
      applyZoom((pinch.current.z0 * fingerDistance(fingers.current)) / Math.max(1, pinch.current.d0));
    }
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!fingers.current.delete(e.pointerId)) return;
    if (fingers.current.size < 2) pinch.current = null;
    const tq = tap.current;
    tap.current = null;
    if (!isTap(tq, fingers.current.size, e)) return;
    focusAt(e.currentTarget, e.clientX, e.clientY);
  }
  function focusAt(el: HTMLElement, cx: number, cy: number) {
    const t = track.current,
      c = scene.current;
    if (!t || !c) return;
    const r = el.getBoundingClientRect();
    const x = cx - r.left,
      y = cy - r.top;
    const p = c.noVideo(x, y);
    if (!p) return;
    c.foco(x, y);
    focusCamera(t, p, focusRestore);
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <div className="border border-mist flex flex-col items-center gap-3 rounded-2xl border-dashed bg-warm px-6 py-8 text-center">
          <span className="bg-paper flex h-12 w-12 items-center justify-center rounded-full text-mid">
            <IconCamera size={20} />
          </span>
          <p className="max-w-xs text-[15px] leading-relaxed text-mid">{error.text}</p>
          {error.retry && (
            // Recarrega: a câmera só libera na página aberta do zero (ver
            // permissionsPolicy no proxy.ts).
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="border border-mist bg-paper min-h-12 rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
            >
              Tentar de novo
            </button>
          )}
        </div>
      ) : (
        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={`relative aspect-[4/3] overflow-hidden rounded-2xl bg-ink shadow-[0_12px_32px_-16px_rgb(0_0_0/0.5)] select-none ${zoom ? 'touch-none' : 'touch-pan-y'}`}
        >
          <video
            ref={video}
            muted
            playsInline
            className={`h-full w-full object-cover transition-opacity duration-500 ${ready ? 'opacity-100' : 'opacity-0'}`}
          />
          {!ready && (
            <p className="absolute inset-0 flex items-center justify-center text-[15px] text-white/80">
              Abrindo a câmera…
            </p>
          )}

          <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/40 to-transparent"
          />

          <p className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-4 py-2 text-[15px] font-semibold whitespace-nowrap text-white backdrop-blur-sm sm:text-[14px]">
            {pausado ? 'Salvando…' : 'Mostre as etiquetas aqui'}
          </p>

          {/* Escuro sem lanterna (ou com ela apagada): diz o que fazer, em
              vez de a câmera só não ler. */}
          {ready && dark && !torch && (
            <p className="absolute inset-x-6 top-16 rounded-xl bg-black/60 px-3 py-2 text-center text-[15px] font-semibold text-white backdrop-blur-sm sm:text-[14px]">
              {hasTorch ? 'Está escuro. Toque em Luz.' : 'Está escuro. Acenda a luz ou chegue perto da janela.'}
            </p>
          )}

          {diag && (
            <pre className="absolute top-14 left-3 rounded-lg bg-black/60 px-2 py-1 font-mono text-sm leading-snug text-white sm:text-[12px]">
              {diag}
            </pre>
          )}

          {zoom && <ZoomButton zoom={zoom} raised={hasTorch} onNext={nextZoom} />}

          {hasTorch && <TorchButton on={torch} onToggle={toggleTorch} />}
        </div>
      )}

      {!error && !typing ? (
        <button
          type="button"
          onClick={() => setTyping(true)}
          className="min-h-12 self-center px-4 text-[15px] font-semibold text-mid underline underline-offset-4 hover:text-ink sm:text-[14.5px]"
        >
          Não leu? Digite o código
        </button>
      ) : (
        <TypedCodeForm
          typed={typed}
          setTyped={setTyped}
          typing={typing}
          onSubmit={() => {
            if (deliver(typed, true)) {
              setTyped('');
              setTypedError('');
            } else setTypedError('Código inválido. São 8 letras e números, como 7H3K-9QXA.');
          }}
        />
      )}
      {typedError && (
        <p role="alert" className="-mt-1 text-[15px] font-medium text-red-700 sm:text-[14px]">
          {typedError}
        </p>
      )}
    </div>
  );
}
