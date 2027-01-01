import { describe, expect, it } from 'vitest';

import { returnStatusBlock } from './returnStatus';

describe('returnStatusBlock', () => {
  it('aprova ou recusa só a solicitada', () => {
    expect(returnStatusBlock('solicitada', 'aprovada')).toBeNull();
    expect(returnStatusBlock('solicitada', 'recusada')).toBeNull();
    expect(returnStatusBlock('concluida', 'recusada')).not.toBeNull();
    expect(returnStatusBlock('recusada', 'aprovada')).not.toBeNull();
  });
  it('encerra sem as peças só a aprovada', () => {
    expect(returnStatusBlock('aprovada', 'recusada', true)).toBeNull();
    expect(returnStatusBlock('aprovada', 'recusada')).not.toBeNull();
    expect(returnStatusBlock('solicitada', 'recusada', true)).not.toBeNull();
    expect(returnStatusBlock('concluida', 'recusada', true)).not.toBeNull();
  });
  it('conclui só a aprovada', () => {
    expect(returnStatusBlock('aprovada', 'concluida')).toBeNull();
    expect(returnStatusBlock('solicitada', 'concluida')).toBe('Aprove a troca antes de concluir.');
    expect(returnStatusBlock('recusada', 'concluida')).not.toBeNull();
    expect(returnStatusBlock('concluida', 'concluida')).toBe('Essa troca já tinha sido concluída.');
  });
});
