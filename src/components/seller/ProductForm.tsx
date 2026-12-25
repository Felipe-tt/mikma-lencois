'use client';

/**
 * Cadastro de produto — v2.
 *
 * Redesenhado em cima da estrutura real dos dados: o SKU de cada variação
 * é gerado só por tamanho+tecido (ver makeVariantId), ou seja, um produto
 * SEMPRE tem um único tamanho, e cada tecido tem exatamente uma cor. O
 * form antigo escondia isso e tratava tamanho como algo por-variação,
 * obrigando a redigitar o mesmo tamanho pra cada tecido/cor adicionado.
 *
 * Mudanças principais:
 * 1. Tamanho é campo único do produto (não mais repetido por variação).
 * 2. Tecido é sempre malha 100% algodão: o produto novo já vem com a linha
 *    (cor + estoque) pronta, sem escolher tecido.
 * 3. "Duplicar produto existente" — começa o cadastro a partir de um
 *    produto parecido (nome, categoria, tamanho, tecidos, peso, specs).
 * 4. Rascunho automático (localStorage) só pra criação de produto novo,
 *    recuperável se a aba fechar ou a página recarregar sem querer.
 * 5. Barra de ação fixa (sempre visível) + atalho Ctrl/Cmd+Enter salva.
 * 6. Produto novo é um passo a passo (Fotos → O que é → Nome e preço →
 *    Conferir) e termina numa tela de sucesso; a edição é uma página só.
 */

import { IconAlert, IconCheck } from '@/components/ui/Icon';

import { ProductActionBar } from './product-form/ProductActionBar';
import { ProductCreated } from './product-form/ProductCreated';
import { ProductEditLayout } from './product-form/ProductEditLayout';
import { useProductForm, type ProductFormModel } from './product-form/productForm';
import { ProductFormModals } from './product-form/ProductFormModals';
import { ProductWizard } from './product-form/ProductWizard';
import type { FieldKey, Props } from './product-form/shared';
import { WizardIntro } from './product-form/WizardIntro';

export default function ProductForm({ initial }: Props) {
  const form = useProductForm(initial);
  const { isEdit, fieldError, created, markTouched, successToast } = form;
  const fieldErr = (field: FieldKey) =>
    fieldError?.field === field ? (
      <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-[15px] font-medium text-red-600 sm:text-[12px]">
        <IconAlert size={15} className="shrink-0" />
        {fieldError.msg}
      </p>
    ) : null;
  const f: ProductFormModel = { ...form, fieldErr };

  if (created) {
    return <ProductCreated f={f} />;
  }

  return (
    <>
      <ProductFormModals f={f} />

      <div className="mx-auto max-w-xl px-0 pb-40" onInput={markTouched} onChange={markTouched}>
        <WizardIntro f={f} />

        {isEdit ? (
          <ProductEditLayout f={f} />
        ) : (
          // Cada etapa entra num esmaecer curto (antes trocava de estalo e parecia
          // que a tela só piscou); key reinicia a animação a cada passo.
          <ProductWizard f={f} />
        )}
      </div>

      {/* Toast de sucesso — só aparece no fluxo "cadastrar outro", já que
          não há navegação de página que sirva de confirmação nesse caso */}
      {successToast && (
        <div role="status" className="fixed top-[calc(env(safe-area-inset-top)+1rem)] left-1/2 z-50 -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-[15px] font-medium text-paper shadow-lg motion-safe:animate-fade-down sm:text-[13px]">
            <IconCheck size={15} strokeWidth={2.5} strokeLinecap="butt" strokeLinejoin="miter" />
            {successToast}
          </div>
        </div>
      )}

      {/* Barra de ação fixa — sempre visível, sem precisar rolar até o fim.
          No mobile ela fica ACIMA da barra de navegação inferior do painel
          via .above-panel-tabbar (ver globals.css), senão as duas disputam
          o bottom:0 e ficam sobrepostas. */}
      <ProductActionBar f={f} />
    </>
  );
}
