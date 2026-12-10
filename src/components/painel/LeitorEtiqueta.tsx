'use client';
import { useEffect, useRef, useState } from 'react';
import { lerCodigo } from '@/lib/pecas';
import { IconArrowRight, IconCamera } from '@/components/ui/Icon';

/** O que o Chrome expõe; o TypeScript ainda não traz o tipo. */
type Detector = { detect(src: CanvasImageSource): Promise<Array<{ rawValue: string }>> };
declare global {
  interface Window { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }
}

/** Mesma etiqueta parada na frente da câmera não conta de novo antes disso. */
const REPETIR_MS = 2500;

/** Resultado da última leitura, para a mira piscar verde ou vermelho. `n` muda a cada leitura. */
export interface RetornoLeitura { tipo: 'ok' | 'erro'; n: number }

/**
 * Leitor contínuo das etiquetas das peças, pela câmera traseira. Usa o
 * leitor de QR do próprio Chrome (rápido, sem biblioteca). Cada etiqueta
 * lida chama `onCodigo` uma vez; o som, a vibração e o `retorno` (verde ou
 * vermelho na mira) ficam com quem usa, que sabe se a peça foi aceita. QR
 * de fora da loja é ignorado. Sem câmera ou sem leitor no navegador, sobra o
 * campo para digitar.
 *
 * `pausado` só para de ler: a câmera continua aberta, sem piscar a imagem
 * nem pedir permissão de novo entre uma baixa e outra.
 */
export function LeitorEtiqueta({ onCodigo, pausado = false, retorno }: {
  onCodigo: (codigo: string) => void
  pausado?: boolean
  retorno?: RetornoLeitura | null
}) {
  const video = useRef<HTMLVideoElement>(null);
  const trilha = useRef<MediaStreamTrack | null>(null);
  const recentes = useRef(new Map<string, number>());
  const aviso = useRef(onCodigo);
  const pausadoRef = useRef(pausado);
  const [pronta, setPronta] = useState(false);
  const [erro, setErro] = useState('');
  const [temLanterna, setTemLanterna] = useState(false);
  const [lanterna, setLanterna] = useState(false);
  const [digitado, setDigitado] = useState('');
  const [erroDigitado, setErroDigitado] = useState('');
  const [digitar, setDigitar] = useState(false);

  useEffect(() => { aviso.current = onCodigo; }, [onCodigo]);
  useEffect(() => { pausadoRef.current = pausado; }, [pausado]);

  /** `digitado`: veio do campo, não da câmera, então não passa pelo filtro de repetição. */
  function entregar(texto: string, digitado = false): boolean {
    const codigo = lerCodigo(texto);
    if (!codigo) return false;
    const agora = Date.now();
    if (!digitado && agora - (recentes.current.get(codigo) ?? 0) < REPETIR_MS) return true;
    recentes.current.set(codigo, agora);
    aviso.current(codigo);
    return true;
  }

  useEffect(() => {
    let parar = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function iniciar() {
      if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
        setErro('Este navegador não lê QR pela câmera. Use o Chrome no celular ou digite o código abaixo.');
        return;
      }
      // A política de câmera vale para a página aberta primeiro. Quem chegou
      // ao painel navegando pela loja precisa recarregar uma vez.
      const fp = (document as Document & { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
      if (fp?.allowsFeature('camera')) { try { sessionStorage.removeItem('leitor-recarregou'); } catch { /* ok */ } }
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
        setErro('Sem acesso à câmera. Toque no cadeado ao lado do endereço do site e libere a câmera.');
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
      setPronta(true);
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });

      const ler = async () => {
        if (parar) return;
        if (!pausadoRef.current && v.readyState >= 2) {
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
    };
  }, []);

  async function alternarLanterna() {
    const t = trilha.current;
    if (!t) return;
    const ligar = !lanterna;
    try {
      await t.applyConstraints({ advanced: [{ torch: ligar } as MediaTrackConstraintSet] });
      setLanterna(ligar);
    } catch { setTemLanterna(false); }
  }

  const cor = retorno?.tipo === 'erro' ? 'border-red-400' : retorno?.tipo === 'ok' ? 'border-emerald-400' : 'border-white';
  const canto = `absolute h-9 w-9 ${cor} transition-colors duration-300`;

  return (
    <div className="flex flex-col gap-3">
      {erro ? (
        <div className="border border-mist flex flex-col items-center gap-3 rounded-2xl border-dashed bg-warm px-6 py-8 text-center">
          <span className="bg-paper flex h-12 w-12 items-center justify-center rounded-full text-mid"><IconCamera size={20} /></span>
          <p className="max-w-xs text-[15px] leading-relaxed text-mid">{erro}</p>
        </div>
      ) : (
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-ink shadow-[0_12px_32px_-16px_rgb(0_0_0/0.5)]">
          <video ref={video} muted playsInline className={`h-full w-full object-cover transition-opacity duration-500 ${pronta ? 'opacity-100' : 'opacity-0'}`} />
          {!pronta && <p className="absolute inset-0 flex items-center justify-center text-[15px] text-white/80">Abrindo a câmera…</p>}

          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/50 to-transparent" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 to-transparent" />

          {/* Mira: quadrado no meio com os quatro cantos e a linha que varre. */}
          <div aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 aspect-square w-[52%] -translate-x-1/2 -translate-y-1/2">
            <span className={`${canto} top-0 left-0 rounded-tl-2xl border-t-[3px] border-l-[3px]`} />
            <span className={`${canto} top-0 right-0 rounded-tr-2xl border-t-[3px] border-r-[3px]`} />
            <span className={`${canto} bottom-0 left-0 rounded-bl-2xl border-b-[3px] border-l-[3px]`} />
            <span className={`${canto} right-0 bottom-0 rounded-br-2xl border-r-[3px] border-b-[3px]`} />
            {pronta && !pausado && (
              <span className="leitor-linha absolute inset-x-3 top-1/2 h-0.5 rounded-full bg-gradient-to-r from-transparent via-white to-transparent shadow-[0_0_12px_2px_rgb(255_255_255/0.6)]" />
            )}
          </div>

          {retorno && (
            <span key={retorno.n} aria-hidden="true"
              className={`leitor-flash pointer-events-none absolute inset-0 ${retorno.tipo === 'ok' ? 'bg-emerald-400/25' : 'bg-red-500/30'}`} />
          )}

          <p className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-4 py-2 text-[14px] font-semibold whitespace-nowrap text-white backdrop-blur-sm">
            {pausado ? 'Salvando…' : 'Mostre a etiqueta aqui'}
          </p>

          {temLanterna && (
            <button type="button" onClick={alternarLanterna} aria-pressed={lanterna} aria-label={lanterna ? 'Apagar a luz' : 'Acender a luz'}
              className={`absolute right-3 bottom-3 flex h-12 items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-semibold backdrop-blur-sm transition-colors ${lanterna ? 'bg-white text-ink' : 'bg-black/50 text-white'}`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 6c0 2-2 2-2 4v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V10c0-2-2-2-2-4V2h12z" /><line x1="6" y1="6" x2="18" y2="6" /><line x1="12" y1="12" x2="12" y2="12" />
              </svg>
              <span aria-hidden="true">Luz</span>
            </button>
          )}
        </div>
      )}

      {!erro && !digitar ? (
        <button type="button" onClick={() => setDigitar(true)}
          className="self-center px-3 py-2 text-[14.5px] font-semibold text-mid underline underline-offset-4 hover:text-ink">
          Não leu? Digite o código
        </button>
      ) : (
      <form className="flex gap-2" onSubmit={e => {
        e.preventDefault();
        if (entregar(digitado, true)) { setDigitado(''); setErroDigitado(''); }
        else setErroDigitado('Código inválido. São 8 letras e números, como 7H3K-9QXA.');
      }}>
        <input value={digitado} onChange={e => setDigitado(e.target.value)} placeholder="Código da etiqueta" autoFocus={digitar}
          aria-label="Código da etiqueta" autoCapitalize="characters" autoComplete="off" spellCheck={false} enterKeyHint="done"
          className="border border-mist bg-paper h-14 min-w-0 flex-1 rounded-2xl px-4 font-mono !text-[18px] tracking-wider text-ink uppercase placeholder:font-sans placeholder:text-[15.5px] placeholder:tracking-normal placeholder:text-faint placeholder:normal-case focus:border-ink focus:outline-none" />
        <button type="submit" aria-label="Conferir o código"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-ink text-paper transition-colors hover:bg-ink/80">
          <IconArrowRight size={22} />
        </button>
      </form>
      )}
      {erroDigitado && <p role="alert" className="-mt-1 text-[14px] font-medium text-red-700">{erroDigitado}</p>}
    </div>
  );
}
