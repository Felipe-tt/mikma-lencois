import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

export const base = (paths: React.ReactNode, size = 16) => {
  const Icon = ({ size: s = size, ...props }: IconProps) => (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={props['aria-label'] ? undefined : true}
      {...props}
    >
      {paths}
    </svg>
  );
  Icon.displayName = 'Icon';
  return Icon;
};

/** Ícone cheio (fill, sem traço), na grade do viewBox dado. */
export const solid = (paths: React.ReactNode, viewBox = '0 0 24 24') => {
  const Icon = ({ size: s = 16, ...props }: IconProps) => (
    <svg
      width={s}
      height={s}
      viewBox={viewBox}
      fill="currentColor"
      aria-hidden={props['aria-label'] ? undefined : true}
      {...props}
    >
      {paths}
    </svg>
  );
  Icon.displayName = 'Icon';
  return Icon;
};
