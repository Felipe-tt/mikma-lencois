/**
 * Baixa um arquivo gerado no navegador. O endereço temporário só é liberado
 * depois: liberar logo após o clique pode cancelar o download em alguns
 * navegadores (Safari e Firefox começam a baixar depois do clique).
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
