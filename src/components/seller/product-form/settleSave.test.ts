import { beforeEach, expect, it, vi } from 'vitest';

const savedOrQueued = vi.fn();
vi.mock('@/lib/platform/queuedWrite', () => ({ QUEUED_TEXT: 'guardado', savedOrQueued }));
const confirmDialog = vi.fn(async (..._a: unknown[]) => ({ confirmed: true }));
vi.mock('@/components/ui/ConfirmDialog', () => ({ confirmDialog }));
vi.mock('@/lib/platform/callApi', () => ({ callApi: vi.fn(async () => ({})) }));
const deletePhotos = vi.fn(async (..._a: unknown[]) => {});
vi.mock('./productPhotos', () => ({ deletePhotos }));
const { settleSave } = await import('./settleSave');

beforeEach(() => vi.clearAllMocks());

it('sem sinal: avisa, solta a tela e só apaga as fotos antigas quando grava', async () => {
  savedOrQueued.mockResolvedValue('queued');
  let confirmWrite = () => {};
  const work = new Promise<void>(resolve => (confirmWrite = resolve));
  await settleSave(work, 'p1', ['foto-antiga']);
  expect(confirmDialog).toHaveBeenCalledOnce();
  expect(deletePhotos).not.toHaveBeenCalled();
  confirmWrite();
  await vi.waitFor(() => expect(deletePhotos).toHaveBeenCalledWith(['foto-antiga']));
});

it('gravou: apaga as fotos antigas sem aviso', async () => {
  savedOrQueued.mockResolvedValue('saved');
  await settleSave(Promise.resolve(), 'p1', ['foto-antiga']);
  expect(deletePhotos).toHaveBeenCalledOnce();
  expect(confirmDialog).not.toHaveBeenCalled();
});
