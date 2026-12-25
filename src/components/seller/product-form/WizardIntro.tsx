import { IconAlert } from '@/components/ui/Icon';

import type { ProductFormModel } from './productForm';

// Topo do formulário: progresso do passo a passo, rascunho, duplicar e erro.
export function WizardIntro({ f }: { f: ProductFormModel }) {
  const {
    isEdit,
    hasMixedLegacySizes,
    error,
    WIZARD_STEPS,
    wizardStep,
    draftBannerDismissed,
    pendingDraft,
    restoreDraft,
    discardDraft,
    setDuplicateModalOpen,
  } = f;
  return (
    <>
      {/* ── Progresso do passo a passo ── */}
      {!isEdit && (
        <div className="mb-5">
          {/* Só "Passo 2 de 4": o nome do passo, ao lado, repetia o título logo
              abaixo ("O que é" e "Que produto é esse?") e saía cortado. */}
          <div className="mb-2">
            <p aria-live="polite" className="text-[15px] font-semibold text-ink sm:text-[13px]">
              Passo {wizardStep} de {WIZARD_STEPS.length}
              <span className="sr-only">: {WIZARD_STEPS[wizardStep - 1]}</span>
            </p>
          </div>
          <div className="flex gap-1.5" aria-hidden="true">
            {WIZARD_STEPS.map((_, i) => (
              <div
                key={i}
                className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i < wizardStep ? 'bg-clay' : 'bg-mist'}`}
              />
            ))}
          </div>
        </div>
      )}

      {!isEdit && wizardStep === 1 && pendingDraft && !draftBannerDismissed && (
        <div className="border mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[4px] border-clay/30 bg-clay/5 px-4 py-3">
          <p className="text-[15px] text-ink sm:text-[12px]">
            Encontramos um rascunho não finalizado{pendingDraft.name ? ` de "${pendingDraft.name}"` : ''}.
          </p>
          <div className="flex shrink-0 gap-2">
            <button
              onClick={restoreDraft}
              className="min-h-12 rounded-lg px-2 text-[15px] font-semibold text-clay hover:bg-clay/10 hover:text-clay-d sm:text-[12px]"
            >
              Continuar rascunho
            </button>
            <button
              onClick={discardDraft}
              className="min-h-12 rounded-lg px-2 text-[15px] font-semibold text-mid hover:bg-warm hover:text-ink sm:text-[12px] sm:text-faint sm:hover:text-mid"
            >
              Descartar
            </button>
          </div>
        </div>
      )}

      {!isEdit && wizardStep === 1 && (
        <button
          type="button"
          onClick={() => setDuplicateModalOpen(true)}
          className="border border-mist mb-5 flex w-full items-center justify-center gap-2 rounded-xl border-dashed px-4 py-2.5 text-[15px] font-semibold text-mid transition-colors hover:border-clay/50 hover:bg-clay/5 hover:text-clay sm:text-[12px]"
        >
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <rect x="9" y="9" width="13" height="13" rx="2" />
            <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
          </svg>
          Começar a partir de um produto parecido
        </button>
      )}

      {hasMixedLegacySizes && (
        <div className="border mb-5 rounded-[4px] border-amber-300 bg-amber-50 px-4 py-3">
          <p className="text-[15px] leading-relaxed text-amber-800 sm:text-[12px]">
            Este produto tem variações com tamanhos diferentes cadastradas de um jeito antigo. Ao salvar, todas as
            variações passam a usar o tamanho escolhido abaixo.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="border mb-5 flex items-center gap-2 rounded-[4px] border-red-200 bg-red-50 px-4 py-3 text-[15px] text-red-600 sm:text-sm"
        >
          <IconAlert size={15} className="shrink-0" />
          {error}
        </div>
      )}
    </>
  );
}
