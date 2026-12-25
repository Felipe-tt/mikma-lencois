import type React from 'react';

export function FormSection({
  step,
  title,
  hint,
  children,
}: {
  step: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-baseline gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-paper sm:h-5 sm:w-5 sm:text-[10px]">
          {step}
        </span>
        <h2 className="text-[17px] font-bold text-ink sm:text-[13px] sm:tracking-[0.02em]">{title}</h2>
      </div>
      {hint && <p className="-mt-2 ml-0 text-[15px] text-mid sm:ml-[30px] sm:text-[13.5px]">{hint}</p>}
      <div className="ml-0 flex flex-col gap-4 sm:ml-[30px]">{children}</div>
    </section>
  );
}

/* ───────────────────────────── Form principal ──────────────────────────── */
