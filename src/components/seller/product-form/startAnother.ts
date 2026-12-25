import type { FormStatus } from './formStatus';
import type { ProductBasics } from './productBasics';
import type { ProductVariants } from './productVariants';
import { smoothScroll } from './shared';

export function useStartAnother({
  setName,
  setNameEditedManually,
  setDescription,
  setPrice,
  setImages,
  setRemovedUrls,
  rows,
  setRows,
  rowMemoryRef,
  setTags,
  setCreated,
  setWizardStep,
}: ProductBasics & ProductVariants & FormStatus) {
  // Cadastro em lote: mantém tipo, tamanho, peso e especificações (o que se
  // repete entre produtos parecidos), limpa o que é deste item: nome, fotos,
  // preço, cor e quantidade. Volta para a primeira etapa.
  function startAnother() {
    setName('');
    setNameEditedManually(false);
    setDescription('');
    setPrice('');
    setImages([]);
    setRemovedUrls([]);
    const resetRows = rows.map(r => ({ fabric: r.fabric, color: '#E8DCC8', colorName: '', qty: 1 }));
    setRows(resetRows);
    rowMemoryRef.current = new Map(resetRows.map(r => [r.fabric, r]));
    setTags('');
    setCreated(null);
    setWizardStep(1);
    window.scrollTo({ top: 0, behavior: smoothScroll() });
  }

  return { startAnother };
}

export type StartAnother = ReturnType<typeof useStartAnother>;
