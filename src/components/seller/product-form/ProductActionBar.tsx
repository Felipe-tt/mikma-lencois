import { confirmDialog } from '@/components/ui/ConfirmDialog';

import type { ProductFormModel } from './productForm';

type PhotoProgress = ProductFormModel['photoProgress'];

// Texto do botão enquanto salva: com foto nova, diz quantas já foram (no
// celular, com 3 ou 4 fotos, o "Salvando…" ficava parado e parecia travado).
function SavingLabel({ progress }: { progress: PhotoProgress }) {
  let text = 'Salvando…';
  if (progress && progress.total === 1) text = 'Enviando a foto…';
  else if (progress) text = `Enviando fotos: ${Math.min(progress.done + 1, progress.total)} de ${progress.total}`;
  return (
    <>
      <span className="spinner" />
      {text}
    </>
  );
}

// Barra de ação fixa: salvar, voltar e avançar.
export function ProductActionBar({ f }: { f: ProductFormModel }) {
  const {
    router,
    isEdit,
    active,
    saving,
    photoProgress,
    error,
    WIZARD_STEPS,
    wizardStep,
    fieldError,
    goNext,
    goBack,
    handleSubmit,
    touched,
    leaveEdit,
  } = f;
  // Cancelar na edição com algo mudado: pergunta antes (o aviso de sair sem
  // salvar só pegava links, e o Cancelar jogava a mudança fora calado).
  async function cancelEdit() {
    if (touched) {
      const { confirmed } = await confirmDialog({
        message: 'Sair sem salvar?',
        detail: 'O que você mudou neste produto vai se perder.',
        confirmLabel: 'Sair sem salvar',
        cancelLabel: 'Continuar editando',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    leaveEdit('/painel/produtos');
  }
  return (
    <div className="above-panel-tabbar border-mist fixed right-0 left-0 z-40 rounded-t-2xl border-t bg-paper/95 shadow-modal backdrop-blur-sm lg:left-64 lg:rounded-none lg:pb-[env(safe-area-inset-bottom)] lg:shadow-none">
      <div className="mx-auto flex max-w-xl flex-col gap-2 px-4 py-3">
        {photoProgress && photoProgress.total > 1 && (
          <progress
            value={photoProgress.done}
            max={photoProgress.total}
            aria-label="Fotos enviadas"
            className="h-1.5 w-full overflow-clip rounded-full accent-clay"
          />
        )}
        {(fieldError || error) && (
          <p role="status" className="text-center text-[15px] leading-snug font-medium text-red-600 sm:text-[12.5px]">
            {fieldError?.msg ?? error}
          </p>
        )}
        {isEdit ? (
          // Cancelar à esquerda e Salvar à direita, na mesma ordem do
          // cadastro (Cancelar/Voltar e Continuar): antes a edição invertia.
          <div className="flex items-center gap-3">
            <button
              onClick={cancelEdit}
              disabled={saving}
              className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
            >
              Cancelar
            </button>
            <button
              onClick={() => handleSubmit('list')}
              aria-disabled={saving || undefined}
              className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3"
            >
              {saving ? <SavingLabel progress={photoProgress} /> : 'Salvar alterações'}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            {wizardStep > 1 ? (
              <button
                onClick={goBack}
                disabled={saving}
                className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
              >
                Voltar
              </button>
            ) : (
              <button
                onClick={() => router.push('/painel/produtos')}
                className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
              >
                Cancelar
              </button>
            )}
            {wizardStep < WIZARD_STEPS.length ? (
              <button onClick={goNext} className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3">
                Continuar
              </button>
            ) : (
              <button
                onClick={() => handleSubmit('list')}
                aria-disabled={saving || undefined}
                className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3"
              >
                {saving ? <SavingLabel progress={photoProgress} /> : active ? 'Publicar na loja' : 'Salvar escondido'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
