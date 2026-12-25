import type { CsvStaging } from './csvStaging';
import type { DraftActions } from './draftActions';

// Tudo que as partes da importação leem: estado do CSV, rascunhos e ações.
export type CsvImportModel = CsvStaging & DraftActions;
