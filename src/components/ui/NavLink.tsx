'use client';
import type { LinkProps } from 'next/link';
import Link from 'next/link';
import React from 'react';

import { useNavigation } from '@/components/providers/NavigationContext';

type NavLinkProps = LinkProps & {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
  'aria-current'?: React.AriaAttributes['aria-current'];
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  onMouseEnter?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  onMouseLeave?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLAnchorElement>) => void;
  onTouchStart?: (e: React.TouchEvent<HTMLAnchorElement>) => void;
};

export function NavLink({ children, onClick, ...props }: NavLinkProps) {
  const { startNavigation } = useNavigation();

  function handleClick(e: React.MouseEvent<HTMLAnchorElement>) {
    // Only trigger if navigating to a different page
    const href = typeof props.href === 'string' ? props.href : (props.href?.pathname ?? '');
    const targetPath = href.split('?')[0];
    if (targetPath !== window.location.pathname) {
      startNavigation();
    }
    onClick?.(e);
  }

  return (
    <Link {...props} onClick={handleClick}>
      {children}
    </Link>
  );
}
