'use client';
import { useEffect, useRef, useState } from 'react';
import { lerCodigo } from '@/lib/pecas';
import { IconArrowRight, IconCamera } from '@/components/ui/Icon';
import { criarDetector, type Achado } from './leitor/detector';
import { Cena, type TipoRetorno } from './leitor/cena';

/** A mesma etiqueta só conta de novo depois de sair da frente da câmera e voltar, e não antes disso. */
const REPETIR_MS = 2500;
/** Sem aparecer por esse tempo, a etiqueta "saiu" da frente da câmera. */
const SAIU_MS = 1200;

/**
 * Resposta à última leitura, desenhada em cima do código: verde (ok),
 * vermelho (erro) ou amarelo (aviso), com `texto` numa etiqueta logo
 * abaixo. `n` muda a cada leitura.
 */
export interface RetornoLeitura { tipo: TipoRetorno; n: number; texto?: string }

/** O maior código à vista (o mais perto da câmera) é o que ganha o desenho. */
function maior(achados: Achado[]): Achado | null {
  let melhor: Achado | null = null, area = 0;
  for (const a of achados) {
    const [p0, p1, p2] = a.cantos;
    const ar = Math.hypot(p1.x - p0.x, p1.y - p0.y) * Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (ar > area) { area = ar; melhor = a; }
  }
  return melhor;
}

/**
 * Leitor contínuo das etiquetas das peças, pela câmera traseira. Acha o QR
 * na imagem e desenha em cima dele (ver leitor/cena.ts). Usa o leitor do
 * próprio navegador quando existe e, senão, o jsQR num worker, o que inclui
 * o iPhone. Cada etiqueta lida chama `onCodigo` uma vez; o som, a vibração
 * e o `retorno` ficam com quem usa, que sabe se a peça foi aceita. QR de
 * fora da loja ganha um contorno cinza e não conta. Sem câmera, sobra o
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

  useEffect(() => { aviso.current = onCodigo; }, [onCodigo]);
  useEffect(() => { pausadoRef.current = pausado; }, [pausado]);
  useEffect(() => { if (retorno) cena.current?.retorno(retorno.tipo, retorno.texto); }, [retorno]);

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
    cena.current?.lendo();
    aviso.current(codigo);
    return 'novo';
  }

  useEffect(() => {
    let parar = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let detector: Awaited<ReturnType<typeof criarDetector>> = null;

    async function iniciar() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErro('Este navegador não abre a câmera. Digite o código abaixo.');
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
      const caps = (t.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
      setTemLanterna(!!caps.torch);
      // Foco contínuo: etiqueta pequena perto da lente fica nítida.
      if (caps.focusMode?.includes('continuous')) {
        t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
      }
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      setPronta(true);
      detector = await criarDetector();
      if (parar) { detector?.fechar(); return; }
      if (!detector) {
        setErro('Este navegador não lê QR pela câmera. Digite o código abaixo.');
        return;
      }
      const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (tela.current) cena.current = new Cena(tela.current, v, reduzido);
      const d = detector;

      // Lê sem parar (o leitor nativo dá conta); o worker já leva o tempo dele.
      const ler = async () => {
        if (parar) return;
        if (v.readyState >= 2) {
          try {
            const achados = await d.ler(v);
            const principal = maior(achados);
            cena.current?.detectou(principal?.cantos ?? null, principal ? !!lerCodigo(principal.texto) : false);
            if (!pausadoRef.current) for (const a of achados) entregar(a.texto);
          } catch { /* quadro ruim: tenta no próximo */ }
        }
        timer = setTimeout(ler, d.nativo ? 40 : 0);
      };
      ler();
    }
    iniciar();
    return () => {
      parar = true;
      clearTimeout(timer);
      detector?.fechar();
      cena.current?.destruir();
      cena.current = null;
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

          <canvas ref={tela} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/40 to-transparent" />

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
