import type React from 'react';

import { useColorCheck } from './colorCheck';
import { useFormDraft } from './formDraft';
import { useFormNavigation } from './formNavigation';
import { useFormStatus } from './formStatus';
import { usePriceSuggestion } from './priceSuggestion';
import { useProductBasics } from './productBasics';
import { useProductSpecs } from './productSpecs';
import { useProductSubmit } from './productSubmit';
import { useProductVariants } from './productVariants';
import { useProductWeight } from './productWeight';
import type { FieldKey, Props } from './shared';
import { useStartAnother } from './startAnother';
import { useSubmitShortcut } from './submitShortcut';
import { useWizardHistory } from './wizardHistory';

// Todo o estado do cadastro de produto, na mesma ordem de antes: cada parte
// recebe o que as anteriores já definiram.
export function useProductForm(initial: Props['initial']) {
  const basics = useProductBasics(initial);
  const suggestion = usePriceSuggestion(basics);
  const specs = useProductSpecs(basics);
  const weight = useProductWeight(basics);
  const variants = useProductVariants(basics);
  const colors = useColorCheck({ ...basics, ...variants });
  const status = useFormStatus(basics);
  const draft = useFormDraft({ ...basics, ...specs, ...weight, ...variants, ...status });
  const nav = useFormNavigation({ ...basics, ...specs, ...weight, ...variants, ...colors, ...status });
  const another = useStartAnother({ ...basics, ...variants, ...status });
  const submit = useProductSubmit({
    ...basics,
    ...specs,
    ...weight,
    ...variants,
    ...colors,
    ...status,
    ...draft,
    ...nav,
    ...another,
  });
  useSubmitShortcut({ ...status, ...submit });
  useWizardHistory({ ...basics, ...status, ...another });
  return {
    ...basics,
    ...suggestion,
    ...specs,
    ...weight,
    ...variants,
    ...colors,
    ...status,
    ...draft,
    ...nav,
    ...another,
    ...submit,
  };
}

export type ProductFormModel = ReturnType<typeof useProductForm> & {
  fieldErr: (field: FieldKey) => React.ReactNode;
};
