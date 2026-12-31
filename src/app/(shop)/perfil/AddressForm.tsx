'use client';
import { useRef, useState } from 'react';

import { Select } from '@/components/ui/Select';
import { maskInput } from '@/lib/shared/maskInput';
import { maskCep, onlyDigits, isValidCep, BR_STATES } from '@/lib/shared/masks';
import {
  addressForCep,
  CEP_NOTE,
  cepNote,
  cepStateError,
  type CepAnswer,
  type CepPlace,
} from '@/lib/shipping/addressForCep';
import { fetchViaCep } from '@/lib/shipping/viaCep';
import type { Address } from '@/types';

// Formulário do endereço salvo no perfil (page.tsx).

type AddrKey = 'cep' | 'street' | 'number' | 'neighborhood' | 'city' | 'state';

// Mesmos campos e validação do endereço do checkout, com a busca do CEP.
export function AddressForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: Address;
  onSave: (a: Address) => Promise<void>;
  onCancel: () => void;
}) {
  const [addr, setAddr] = useState<Address>({ ...initial, cep: maskCep(initial.cep) });
  const [errors, setErrors] = useState<Partial<Record<AddrKey, string>>>({});
  const [cepLoading, setCepLoading] = useState(false);
  const [cepMsg, setCepMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const set = (k: keyof Address, v: string) => {
    setAddr(a => ({ ...a, [k]: v }));
    // O aviso "esse CEP é de outro estado" some também ao acertar a UF.
    setErrors(e => ({ ...e, [k]: undefined, ...(k === 'state' ? { cep: undefined } : {}) }));
  };

  // Só a resposta do último CEP digitado vale: corrigir o CEP rápido não
  // deixa a resposta atrasada do anterior sobrescrever o endereço.
  const lastCep = useRef('');
  // CEP de que é o endereço da tela.
  const cepPlace = useRef<CepPlace | null>(null);
  const addressCep = useRef(initial.street.trim() ? onlyDigits(initial.cep) : '');
  async function lookupCep(masked: string) {
    const c = onlyDigits(masked);
    if (c.length !== 8) return;
    lastCep.current = c;
    setCepLoading(true);
    setCepMsg('');
    try {
      const answer: CepAnswer = await fetchViaCep(c).then(
        d => d ?? 'miss',
        () => 'offline' as const,
      );
      if (lastCep.current !== c) return;
      const moved = !!addressCep.current && addressCep.current !== c;
      const found = typeof answer === 'object';
      cepPlace.current = found ? { cep: c, city: answer.city, state: answer.state } : null;
      setAddr(a => addressForCep(a, answer, moved));
      const note = cepNote(answer);
      if (note) setCepMsg(CEP_NOTE[note]);
      addressCep.current = c;
      if (!found) return;
      setErrors({});
      // Rua veio do CEP: o próximo campo útil é o número.
      if (!note) document.getElementById('perfil-number')?.focus();
    } finally {
      if (lastCep.current === c) setCepLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // CEP novo ainda sem resposta: salvar agora gravava o CEP novo com a rua
    // antiga. O Enter também passa por aqui.
    if (cepLoading) return;
    const errs: Partial<Record<AddrKey, string>> = {};
    const wrongPlace = cepStateError(cepPlace.current, addr);
    if (!isValidCep(addr.cep)) errs.cep = 'Confira o CEP (8 dígitos)';
    else if (wrongPlace) errs.cep = wrongPlace;
    if (!addr.street.trim()) errs.street = 'Informe o logradouro';
    if (!addr.number.trim()) errs.number = 'Informe o número (ou S/N)';
    if (!addr.neighborhood.trim()) errs.neighborhood = 'Informe o bairro';
    if (!addr.city.trim()) errs.city = 'Informe a cidade';
    if (!addr.state) errs.state = 'Escolha o estado';
    setErrors(errs);
    const first = (Object.keys(errs) as AddrKey[])[0];
    if (first) {
      document.getElementById(`perfil-${first}`)?.focus();
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      await onSave({
        cep: onlyDigits(addr.cep),
        street: addr.street.trim().slice(0, 120),
        number: addr.number.trim().slice(0, 20),
        complement: (addr.complement ?? '').trim().slice(0, 60),
        neighborhood: addr.neighborhood.trim().slice(0, 80),
        city: addr.city.trim().slice(0, 80),
        state: addr.state,
      });
    } catch {
      setSaveError('Não foi possível salvar o endereço. Verifique sua conexão e tente de novo.');
      setSaving(false);
    }
  }

  const field = (k: AddrKey | 'complement', label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
    const err = k !== 'complement' ? errors[k] : undefined;
    return (
      <div>
        <label htmlFor={`perfil-${k}`} className="label">
          {label}
        </label>
        <input
          id={`perfil-${k}`}
          value={addr[k] ?? ''}
          onChange={e => set(k, e.target.value)}
          aria-invalid={!!err}
          aria-describedby={err ? `perfil-${k}-err` : undefined}
          className={`input ${err ? '!border-red-400' : ''}`}
          {...props}
        />
        {err && (
          <p id={`perfil-${k}-err`} className="mt-1.5 text-[11.5px] text-red-600">
            {err}
          </p>
        )}
      </div>
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex animate-fade-in flex-col gap-4">
      <div>
        <label htmlFor="perfil-cep" className="label">
          CEP
        </label>
        <div className="relative max-w-[12rem]">
          <input
            id="perfil-cep"
            value={addr.cep}
            autoFocus
            onChange={e => {
              const m = maskInput(e, addr.cep, maskCep);
              set('cep', m);
              setCepMsg('');
              if (onlyDigits(m).length === 8) lookupCep(m);
            }}
            inputMode="numeric"
            maxLength={9}
            placeholder="00000-000"
            autoComplete="postal-code"
            aria-invalid={!!errors.cep}
            aria-describedby={errors.cep ? 'perfil-cep-err' : cepMsg ? 'perfil-cep-msg' : undefined}
            className={`input ${errors.cep ? '!border-red-400' : ''}`}
          />
          {cepLoading && (
            <span role="status" className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">
              <span className="spinner-dark h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Buscando o endereço do CEP…</span>
            </span>
          )}
        </div>
        {errors.cep && (
          <p id="perfil-cep-err" className="mt-1.5 text-[11.5px] text-red-600">
            {errors.cep}
          </p>
        )}
        {!errors.cep && cepMsg && (
          <p id="perfil-cep-msg" role="status" className="mt-1.5 text-[11.5px] text-mid">
            {cepMsg}
          </p>
        )}
      </div>
      {field('street', 'Logradouro', {
        maxLength: 120,
        placeholder: 'Rua, Avenida, Travessa…',
        autoComplete: 'address-line1',
      })}
      <div className="grid grid-cols-2 gap-3">
        {field('number', 'Número', { maxLength: 20, placeholder: '123 ou S/N', autoComplete: 'off' })}
        {field('complement', 'Complemento', { maxLength: 60, placeholder: 'Opcional', autoComplete: 'address-line2' })}
      </div>
      {field('neighborhood', 'Bairro', { maxLength: 80, autoComplete: 'address-level3' })}
      <div className="grid grid-cols-[1fr_96px] gap-3">
        {field('city', 'Cidade', { maxLength: 80, autoComplete: 'address-level2' })}
        <div>
          <label htmlFor="perfil-state" className="label">
            UF
          </label>
          <Select
            triggerId="perfil-state"
            name="state"
            value={addr.state}
            onChange={v => set('state', v)}
            options={[{ value: '', label: '--' }, ...BR_STATES.map(uf => ({ value: uf, label: uf }))]}
            triggerClassName={`w-full border px-3 py-3 text-sm bg-white dark:bg-warm focus:outline-none focus:ring-2 transition-[border-color,box-shadow] flex items-center justify-between gap-2 rounded-xl cursor-pointer ${errors.state ? 'border-red-400 focus:ring-red-100' : 'border-mist hover:border-ink/20 focus:border-ink/40 focus:ring-ink/5'}`}
          />
          {errors.state && <p className="mt-1.5 text-[11.5px] text-red-600">{errors.state}</p>}
        </div>
      </div>
      {saveError && (
        <p role="alert" className="text-[12.5px] text-red-600">
          {saveError}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button type="submit" disabled={saving || cepLoading} className="btn-primary">
          {saving ? (
            <>
              <span className="spinner h-3.5 w-3.5" /> Salvando…
            </>
          ) : (
            'Salvar endereço'
          )}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="btn-ghost">
          Cancelar
        </button>
      </div>
    </form>
  );
}
