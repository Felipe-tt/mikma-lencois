/**
 * Por que a câmera não abriu, em palavras de quem usa, e se vale tentar de
 * novo. Antes todo erro virava "toque no cadeado e libere a câmera", até
 * no aparelho sem câmera ou com a câmera presa em outro aplicativo.
 */
export interface CameraError {
  text: string;
  retry: boolean;
}

/** Recebe o erro do getUserMedia (ou qualquer coisa: lê só o nome). */
export function cameraError(err: unknown): CameraError {
  switch (err instanceof Error ? err.name : undefined) {
    case 'NotAllowedError':
    case 'SecurityError':
      return {
        text: 'O celular não deixou o painel usar a câmera. Toque no ícone ao lado do endereço do site, permita a câmera e toque em Tentar de novo. Ou digite o código abaixo.',
        retry: true,
      };
    case 'NotFoundError':
    case 'OverconstrainedError':
      return { text: 'Não achamos uma câmera neste aparelho. Digite o código da etiqueta abaixo.', retry: false };
    case 'NotReadableError':
    case 'AbortError':
      return {
        text: 'A câmera está aberta em outro aplicativo. Feche o outro aplicativo e toque em Tentar de novo. Ou digite o código abaixo.',
        retry: true,
      };
    default:
      return {
        text: 'Não deu para abrir a câmera. Toque em Tentar de novo ou digite o código abaixo.',
        retry: true,
      };
  }
}

/** Erros sem Tentar de novo: navegador sem câmera ou sem leitor, câmera bloqueada. */
export const NO_CAMERA_API: CameraError = {
  text: 'Este navegador não abre a câmera. Digite o código abaixo.',
  retry: false,
};
export const CAMERA_BLOCKED: CameraError = {
  text: 'A câmera está bloqueada nesta página. Feche e abra o painel de novo, ou digite o código abaixo.',
  retry: false,
};
export const NO_QR_READER: CameraError = {
  text: 'Este navegador não lê QR pela câmera. Digite o código abaixo.',
  retry: false,
};

export const isCameraError = (v: unknown): v is CameraError =>
  typeof v === 'object' && v !== null && 'retry' in v && 'text' in v;
