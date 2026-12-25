import { downloadBlob } from '@/lib/shared/download';

/** Baixa o arquivo com tudo que a loja tem da pessoa (LGPD). Erro com mensagem só quando o login precisa ser refeito. */
export async function downloadMyData(idToken: string): Promise<void> {
  const res = await fetch('/api/user/export', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.code === 'login_check' ? data.error : '');
  }
  downloadBlob(await res.blob(), 'meus-dados.json');
}
