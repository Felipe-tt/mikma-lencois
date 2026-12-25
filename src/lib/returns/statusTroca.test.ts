import { describe, expect, it } from 'vitest';

import { bloqueioStatusTroca } from './statusTroca';

describe('bloqueioStatusTroca', () => {
  it('aprova ou recusa só a solicitada', () => {
    expect(bloqueioStatusTroca('solicitada', 'aprovada')).toBeNull();
    expect(bloqueioStatusTroca('solicitada', 'recusada')).toBeNull();
    expect(bloqueioStatusTroca('concluida', 'recusada')).not.toBeNull();
    expect(bloqueioStatusTroca('recusada', 'aprovada')).not.toBeNull();
  });
  it('conclui só a aprovada', () => {
    expect(bloqueioStatusTroca('aprovada', 'concluida')).toBeNull();
    expect(bloqueioStatusTroca('solicitada', 'concluida')).toBe('Aprove a troca antes de concluir.');
    expect(bloqueioStatusTroca('recusada', 'concluida')).not.toBeNull();
    expect(bloqueioStatusTroca('concluida', 'concluida')).toBe('Essa troca já tinha sido concluída.');
  });
});
