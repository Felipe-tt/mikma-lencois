import { PhotoCaptureModal } from '../PhotoCaptureModal';
import { DefaultWeightsModal, DuplicateProductModal } from './lazyModals';
import type { ProductFormModel } from './productForm';

// Câmera, pesos padrão e duplicar produto.
export function ProductFormModals({ f }: { f: ProductFormModel }) {
  const {
    size,
    setWeightKg,
    weightEditedManually,
    defaultWeightsBySize,
    weightsModalOpen,
    setWeightsModalOpen,
    showCamera,
    setShowCamera,
    duplicateModalOpen,
    setDuplicateModalOpen,
    applyDuplicateSource,
    handlePhotosCaptured,
  } = f;
  return (
    <>
      {showCamera && <PhotoCaptureModal onDone={handlePhotosCaptured} onClose={() => setShowCamera(false)} />}
      {weightsModalOpen && (
        <DefaultWeightsModal
          current={defaultWeightsBySize}
          onClose={() => setWeightsModalOpen(false)}
          onSaved={next => {
            if (!weightEditedManually) {
              const updated = next[size as keyof typeof next];
              if (updated) setWeightKg(String(updated));
            }
          }}
        />
      )}
      {duplicateModalOpen && (
        <DuplicateProductModal onPick={applyDuplicateSource} onClose={() => setDuplicateModalOpen(false)} />
      )}
    </>
  );
}
