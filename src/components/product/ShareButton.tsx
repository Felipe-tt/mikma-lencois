'use client';

import { useState } from 'react';

import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';

/**
 * Mandar o produto para alguém (o normal é no WhatsApp, para quem vai dar
 * de presente ou dividir a compra). No celular abre a folha de
 * compartilhar do aparelho; onde ela não existe, copia o link e diz isso
 * na tela e ao leitor de tela.
 */
export function ShareButton({ path, title }: { path: string; title: string }) {
  const { copied, failed, message, copy } = useCopyStatus(2500);
  // O texto fica no aviso enquanto ele some (sem a pílula vazia no fade).
  const [tip, setTip] = useState('Link copiado');

  async function share() {
    const url = new URL(path, window.location.origin).href;
    const data = { title, text: title, url };
    if (typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(data))) {
      try {
        await navigator.share(data);
        return;
      } catch (err) {
        // Fechou a folha sem escolher: não é erro, nada a fazer.
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Bloqueado (navegador embutido, permissão): cai no copiar.
      }
    }
    const ok = await copy(url, 'link', { ok: 'Link copiado', fail: 'Não deu para copiar o link' });
    setTip(ok ? 'Link copiado' : 'Não deu para copiar');
  }

  const visible = !!(copied || failed);
  const text = failed ? 'Não deu para copiar' : copied ? 'Link copiado' : tip;
  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={share}
        aria-label="Compartilhar produto"
        className="flex size-11 items-center justify-center rounded-full text-mid transition-[background-color,color,scale] duration-150 ease-out hover:bg-warm hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.94] motion-reduce:active:scale-100"
      >
        {copied ? (
          <svg
            aria-hidden="true"
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : (
          // Seta saindo da caixa: o desenho de "compartilhar" do iPhone e do Android novo.
          <svg
            aria-hidden="true"
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3v12" />
            <path d="m7.5 7.5 4.5-4.5 4.5 4.5" />
            <path d="M8 10.5H6.5A1.5 1.5 0 0 0 5 12v7.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16" />
          </svg>
        )}
      </button>
      {/* Aviso visível perto do botão (some sozinho); o leitor de tela
          recebe o mesmo texto pela região viva abaixo. */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-full right-0 z-10 mt-1 rounded-lg bg-ink px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap text-paper transition-[opacity,translate] duration-150 ease-out motion-reduce:translate-y-0 ${visible ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0'}`}
      >
        {text}
      </span>
      <CopyStatus message={message} />
    </span>
  );
}
