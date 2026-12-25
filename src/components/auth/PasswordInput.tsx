'use client';
import { useState, type InputHTMLAttributes } from 'react';

import { IconEye, IconEyeOff } from '@/components/ui/Icon';

// Campo de senha com o botão de mostrar/ocultar. O mesmo na página /entrar
// e no modal de login (antes só a página tinha o botão).
export function PasswordInput({ className = '', ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? 'text' : 'password'} className={`input pr-12 ${className}`} />
      <button
        type="button"
        onClick={() => setShow(s => !s)}
        aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}
        className="absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-faint transition-[color,transform] duration-150 hover:text-ink active:scale-90"
      >
        {show ? (
          <IconEye size={18} strokeWidth={1.5} strokeLinecap="butt" strokeLinejoin="miter" />
        ) : (
          <IconEyeOff size={18} strokeWidth={1.5} strokeLinecap="butt" strokeLinejoin="miter" />
        )}
      </button>
    </div>
  );
}
