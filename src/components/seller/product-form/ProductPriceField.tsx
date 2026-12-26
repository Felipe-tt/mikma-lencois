import { sitePriceCents } from '@/lib/catalog/sitePrice';
import { parseBRL, maskBRL } from '@/lib/shared/parseBRL';
import { formatCurrency } from '@/lib/utils/format';

import type { ProductFormModel } from './productForm';

// Preço da loja física, preço no site e a sugestão de preço.
export function ProductPriceField({ f }: { f: ProductFormModel }) {
  const { price, setPrice, priceRule, priceSuggestion, fieldError, priceInputRef, priceValid, fieldErr } = f;
  return (
    <div>
      <label htmlFor={f.fid('preco')} className="label">
        {priceRule.pct > 0 || (priceRule.feeCents ?? 0) > 0 ? 'Preço na loja' : 'Preço de venda'}
      </label>
      <div className="relative max-w-[14rem]">
        <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-[17px] text-mid">R$</span>
        <input
          id={f.fid('preco')}
          ref={priceInputRef}
          value={price}
          onChange={e => setPrice(maskBRL(e.target.value))}
          placeholder="0,00"
          inputMode="numeric"
          aria-invalid={fieldError?.field === 'preco' || (!!price && !priceValid)}
          className={`input pl-12 text-[18px] ${(price && !priceValid) || fieldError?.field === 'preco' ? 'border-red-400' : ''}`}
        />
      </div>
      {!price && priceSuggestion === null && fieldError?.field !== 'preco' && (
        <p className="mt-1 text-[15px] text-faint sm:text-[12.5px]">Só os números, sem vírgula: 8990 vira R$ 89,90.</p>
      )}
      {price && !priceValid && fieldError?.field !== 'preco' && (
        <p className="mt-1 text-[15px] text-red-600 sm:text-[11.5px]">
          Digite o valor, por exemplo 8990 para R$ 89,90.
        </p>
      )}
      {fieldErr('preco')}
      {(priceRule.pct > 0 || (priceRule.feeCents ?? 0) > 0) && priceValid && (
        <p className="mt-2 text-[15px] text-mid sm:text-[12.5px]">
          O cliente paga{' '}
          <strong className="font-semibold text-ink">
            {formatCurrency(sitePriceCents(Math.round(parseBRL(price) * 100), priceRule))}
          </strong>{' '}
          no site.
          <span className="mt-0.5 block text-sm text-faint sm:mt-0 sm:text-[11.5px]">
            Já soma{priceRule.pct > 0 ? ` ${String(priceRule.pct).replace('.', ',')}%` : ''}
            {priceRule.pct > 0 && (priceRule.feeCents ?? 0) > 0 ? ' e' : ''}
            {(priceRule.feeCents ?? 0) > 0 ? ` ${formatCurrency(priceRule.feeCents ?? 0)} da taxa do PIX` : ''}. Dá para
            mudar em Configurações.
          </span>
        </p>
      )}
      {priceSuggestion !== null && !price && (
        <button
          type="button"
          onClick={() => setPrice(maskBRL(String(priceSuggestion)))}
          className="border mt-2 inline-flex min-h-12 items-center gap-1.5 rounded-full border-clay/30 bg-clay/5 px-3.5 py-1.5 text-[15px] font-semibold text-clay transition-[background-color,transform] duration-150 hover:bg-clay/10 active:scale-[0.97] sm:text-[12px]"
        >
          Usar {formatCurrency(priceSuggestion)}
          <span className="font-normal text-faint">· média dos parecidos</span>
        </button>
      )}
    </div>
  );
}
