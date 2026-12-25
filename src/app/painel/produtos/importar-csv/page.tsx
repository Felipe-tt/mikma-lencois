'use client';

import type { CsvImportModel } from './csvImportModel';
import { useCsvStaging } from './csvStaging';
import { CsvUploadStep } from './CsvUploadStep';
import { useDraftActions } from './draftActions';
import { DraftsStep } from './DraftsStep';
import { ImportHeader } from './ImportHeader';
import { PublishedDrafts } from './PublishedDrafts';

export default function ImportarCsvPage() {
  const staging = useCsvStaging();
  const actions = useDraftActions(staging);
  const f: CsvImportModel = { ...staging, ...actions };

  return (
    <div className="mx-auto max-w-6xl">
      <ImportHeader />

      <CsvUploadStep f={f} />

      <DraftsStep f={f} />

      <PublishedDrafts f={f} />
    </div>
  );
}
