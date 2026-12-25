import Link from 'next/link';
import type { ReactNode } from 'react';

interface Action {
  label: string;
  href?: string;
  onClick?: () => void;
  variant?: 'primary' | 'outline';
}

interface Props {
  icon?: ReactNode;
  title: string;
  description?: string;
  actions?: Action[];
  className?: string;
}

export function EmptyState({ icon, title, description, actions, className = '' }: Props) {
  return (
    <div
      className={`border flex flex-col items-center justify-center rounded-3xl border-dashed border-mist-d px-6 py-20 text-center sm:py-28 ${className}`}
    >
      {icon && (
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-warm text-mid [&_svg]:h-7 [&_svg]:w-7">
          {icon}
        </div>
      )}
      <p className="font-display mb-2 text-2xl font-normal text-ink">{title}</p>
      {description && <p className="mb-6 max-w-[32ch] text-[14px] leading-relaxed text-mid">{description}</p>}
      {!description && actions && <div className="mb-6" />}
      {actions && actions.length > 0 && (
        <div className="flex flex-wrap justify-center gap-3">
          {actions.map((action, i) => {
            const cls =
              action.variant === 'outline'
                ? 'btn-outline text-[13px]'
                : i === 0
                  ? 'btn-primary text-[13px]'
                  : 'btn-outline text-[13px]';
            if (action.href) {
              return (
                <Link key={i} href={action.href} className={cls}>
                  {action.label}
                </Link>
              );
            }
            return (
              <button key={i} type="button" onClick={action.onClick} className={cls}>
                {action.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
