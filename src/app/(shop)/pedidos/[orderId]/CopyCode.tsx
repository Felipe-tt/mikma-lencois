import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';
import { IconCheckDraw } from '@/components/ui/Icon';
import { SwapText } from '@/components/ui/SwapText';

export function CopyCode({ code }: { code: string }) {
  // Clicar de novo reinicia o tempo; o aviso vai na região viva abaixo.
  const { copied, failed, message, copy } = useCopyStatus(1800);
  const state = copied ? 'copied' : failed ? 'failed' : 'idle';
  return (
    <>
      <button
        type="button"
        aria-label={`Copiar código de rastreio ${code}`}
        onClick={async () => {
          // copyText tem o plano B dos navegadores de app (Instagram,
          // WhatsApp); se nem assim der, avisa: o código está visível.
          await copy(code, 'code', { ok: 'Código copiado', fail: 'Não deu para copiar. Selecione o código e copie.' });
        }}
        className="border inline-flex h-11 items-center gap-1.5 rounded-full border-mist-d px-4 text-[12.5px] font-medium text-ink transition-[border-color,background-color,transform] duration-150 hover:border-ink hover:bg-warm/60 active:scale-[0.97] sm:h-9 sm:px-3.5"
      >
        {state === 'copied' && <IconCheckDraw size={12} strokeWidth={3} className="text-emerald-700" />}
        <SwapText
          show={state === 'copied' ? 'Copiado' : state === 'failed' ? 'Copie à mão' : 'Copiar'}
          options={['Copiar', 'Copiado', 'Copie à mão']}
        />
      </button>
      <CopyStatus message={message} />
    </>
  );
}
