import { Fragment } from 'react';

import { STEP_LABELS } from './checkoutHelpers';
import type { CheckoutModel } from './checkoutModel';
import { Crumb, CrumbDivider } from './Crumb';

// Barra do topo: etapa atual e progresso.
export function CheckoutTopBar({ f }: { f: CheckoutModel }) {
  const { step } = f;
  return (
    <>
      {/* ── Top bar ── */}
      {/* Fica logo abaixo do header (60px): com top-0 sumia atrás dele ao rolar. */}
      <div className="border-mist sticky top-[60px] z-30 border-b bg-paper/90 backdrop-blur-md">
        <div className="container-shop flex h-14 items-center justify-between gap-4">
          {/* Celular: etapa atual + barra de progresso. As 4 etapas com
              rótulo não cabem e só sobravam barras soltas. */}
          <div className="flex w-full items-center justify-between gap-4 sm:hidden">
            <span key={step} className="animate-fade-in text-[13px] font-semibold text-ink">
              {STEP_LABELS[step - 1]}
            </span>
            <span className="flex shrink-0 items-center gap-2.5">
              <span className="sr-only">Etapa {step} de 3</span>
              <span className="tabular-nums text-[11px] font-semibold text-faint" aria-hidden="true">
                {step}/3
              </span>
              <span className="flex gap-1" aria-hidden="true">
                {[1, 2, 3].map(n => (
                  <span
                    key={n}
                    className={`h-1 w-6 rounded-full transition-colors duration-300 ${n <= step ? 'bg-ink' : 'bg-mist'}`}
                  />
                ))}
              </span>
            </span>
          </div>
          <div className="hidden items-center gap-3 sm:flex">
            <Crumb state="done" label="Carrinho" />
            <CrumbDivider />
            {STEP_LABELS.map((label, i) => {
              const n = i + 1;
              return (
                <Fragment key={label}>
                  <Crumb state={step > n ? 'done' : step === n ? 'active' : 'pending'} label={label} />
                  {n < 3 && <CrumbDivider />}
                </Fragment>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
