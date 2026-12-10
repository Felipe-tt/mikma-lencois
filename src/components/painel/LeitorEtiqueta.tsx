'use client';
import { useEffect, useRef, useState } from 'react';
import { lerCodigo } from '@/lib/pecas';

/** O que o Chrome expõe; o TypeScript ainda não traz o tipo. */
type Detector = { detect(src: CanvasImageSource): Promise<Array<{ rawValue: string }>> };
declare global {
  interface Window { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }
}

/** Mesma etiqueta parada na frente da câmera não conta de novo antes disso. */
const REPETIR_MS = 2500;

/**
 * Leitor contínuo das etiquetas das peças, pela câmera traseira. Usa o
 * leitor de QR do próprio Chrome (rápido, sem biblioteca). Cada etiqueta
 * lida vibra e chama `onCodigo` uma vez; QR de fora da loja é ignorado.
 * Sem câmera ou sem leitor no navegador, sobra o campo para digitar.
 */
export function LeitorEtiqueta({ onCodigo, pausado = false }: { onCodigo: (codigo: string) => void; pausado?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const trilha = useRef<MediaStreamTrack | null>(null);
  const recentes = useRef(new Map<string, number>());
  const aviso = useRef(onCodigo);
  const [erro, setErro] = useState('');
  const [temLanterna, setTemLanterna] = useState(false);
  const [lanterna, setLanterna] = useState(false);
  const [digitado, setDigitado] = useState('');
  const [erroDigitado, setErroDigitado] = useState('');

  useEffect(() => { aviso.current = onCodigo; }, [onCodigo]);

  /** `digitado`: veio do campo, não da câmera, então não passa pelo filtro de repetição. */
  function entregar(texto: string, digitado = false): boolean {
    const codigo = lerCodigo(texto);
    if (!codigo) return false;
    const agora = Date.now();
    if (!digitado && agora - (recentes.current.get(codigo) ?? 0) < REPETIR_MS) return true;
    recentes.current.set(codigo, agora);
    navigator.vibrate?.(60);
    aviso.current(codigo);
    return true;
  }

  useEffect(() => {
    if (pausado) return;
    let parar = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function iniciar() {
      if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
        setErro('Este navegador não lê QR pela câmera. Use o Chrome no celular ou digite o código.');
        return;
      }
      // A política de câmera vale para a página aberta primeiro. Quem chegou
      // ao painel navegando pela loja precisa recarregar uma vez.
      const fp = (document as Document & { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
      if (fp && !fp.allowsFeature('camera')) {
        // Uma vez só: se nem recarregando liberar, mostra o aviso.
        let recarregou = false;
        try { recarregou = sessionStorage.getItem('leitor-recarregou') === '1'; sessionStorage.setItem('leitor-recarregou', '1'); } catch { recarregou = true; }
        if (!recarregou) { window.location.reload(); return; }
        setErro('A câmera está bloqueada nesta página. Feche e abra o painel de novo.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        setErro('Sem acesso à câmera. Libere a câmera para este site nas configurações do Chrome.');
        return;
      }
      if (parar) { stream.getTracks().forEach(t => t.stop()); return; }
      const t = stream.getVideoTracks()[0];
      trilha.current = t;
      const caps = (t.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
      setTemLanterna(!!caps.torch);
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });

      const ler = async () => {
        if (parar) return;
        if (v.readyState >= 2) {
          try {
            for (const r of await detector.detect(v)) entregar(r.rawValue);
          } catch { /* quadro ruim: tenta no próximo */ }
        }
        timer = setTimeout(ler, 120);
      };
      ler();
    }
    iniciar();
    return () => {
      parar = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(t => t.stop());
      trilha.current = null;
      setLanterna(false);
    };
  }, [pausado]);

  async function alternarLanterna() {
    const t = trilha.current;
    if (!t) return;
    const ligar = !lanterna;
    try {
      await t.applyConstraints({ advanced: [{ torch: ligar } as MediaTrackConstraintSet] });
      setLanterna(ligar);
    } catch { setTemLanterna(false); }
  }

  return (
    <div className="flex flex-col gap-3">
      {!erro && !pausado && (
        <div className="relative overflow-hidden rounded-xl bg-black">
          <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-[18%] rounded-lg border-2 border-white/80" />
          {temLanterna && (
            <button type="button" onClick={alternarLanterna}
              className="absolute right-3 bottom-3 rounded-full bg-black/60 px-3 py-2 text-[12px] font-semibold text-white">
              {lanterna ? 'Apagar luz' : 'Acender luz'}
            </button>
          )}
        </div>
      )}
      {erro && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">{erro}</p>}
      <form className="flex gap-2" onSubmit={e => {
        e.preventDefault();
        if (entregar(digitado, true)) { setDigitado(''); setErroDigitado(''); }
        else setErroDigitado('Código inválido. São 8 letras e números, como 7H3K-9QXA.');
      }}>
        <input value={digitado} onChange={e => setDigitado(e.target.value)} placeholder="Ou digite o código"
          aria-label="Código da etiqueta" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          className="border border-mist bg-white h-11 min-w-0 flex-1 rounded-lg px-3 font-mono text-[15px] uppercase dark:bg-warm" />
        <button type="submit" className="border border-mist h-11 rounded-lg px-4 text-[13px] font-semibold">Ok</button>
      </form>
      {erroDigitado && <p role="alert" className="text-[12.5px] text-red-700">{erroDigitado}</p>}
    </div>
  );
}
