import { useEffect, useState } from 'react';

import { attachmentPath } from '@/lib/email/attachments';
import type { EmailAttachment } from '@/types';

/**
 * Endereço de cada anexo. Os anexos ficam privados no Storage: só a equipe
 * logada consegue o endereço (storage.rules). Anexo antigo, ainda sem o
 * endereço privado, usa a URL pública de antes até a limpeza diária fechar.
 */
export function useAttachmentUrls(attachments: EmailAttachment[]): Array<string | null> {
  const [urls, setUrls] = useState<Array<string | null>>([]);
  const key = attachments.map(a => a.path ?? a.url ?? '').join('|');
  useEffect(() => {
    if (!key) return;
    let alive = true;
    (async () => {
      const [{ storage }, { ref, getDownloadURL }] = await Promise.all([
        import('@/lib/firebase/storage'),
        import('firebase/storage'),
      ]);
      const out = await Promise.all(
        attachments.map(async a => {
          const path = attachmentPath(a);
          const url = path ? await getDownloadURL(ref(storage, path)).catch(() => null) : null;
          return url ?? a.url ?? null;
        }),
      );
      if (alive) setUrls(out);
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}
