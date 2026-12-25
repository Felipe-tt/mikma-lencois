import type { StockCount } from './stockCount';
import type { StockMovements } from './stockMovements';
import type { StockState } from './stockState';

// Tudo que as partes do estoque leem: estado, movimentos e contagem.
export type StockModel = StockState & StockMovements & StockCount;
