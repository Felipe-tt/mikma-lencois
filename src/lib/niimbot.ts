/**
 * Impressão direta na NIIMBOT B1 pelo Bluetooth do navegador (Chrome no
 * Android ou no computador). A biblioteca entra só quando alguém imprime:
 * ela é grande e não tem nada a ver com o resto do painel.
 */
type Lib = typeof import('@mmote/niimbluelib');
type Client = InstanceType<Lib['NiimbotBluetoothClient']>;

let lib: Lib | null = null;
let client: Client | null = null;
let nome = '';

export function bluetoothDisponivel(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

async function carregar(): Promise<Lib> {
  lib ??= await import('@mmote/niimbluelib');
  return lib;
}

/** Conecta (o navegador mostra a lista para escolher a impressora). */
export async function conectarImpressora(): Promise<string> {
  const l = await carregar();
  if (!client?.isConnected()) {
    client = new l.NiimbotBluetoothClient();
    const info = await client.connect();
    nome = info.deviceName ?? 'Impressora';
  }
  return nome;
}

/** Nome da impressora conectada, ou vazio. */
export function impressoraConectada(): string {
  return client?.isConnected() ? nome : '';
}

/**
 * Imprime as etiquetas na ordem. `onPagina` avisa o progresso (1, 2, ...).
 * Densidade de 1 a 5 (quanto mais alta, mais escuro). O padrão 4 deixa o
 * QR bem preto sem borrar no papel térmico.
 */
export async function imprimirEtiquetas(
  canvases: HTMLCanvasElement[],
  onPagina?: (n: number) => void,
  densidade = 4,
): Promise<void> {
  const l = await carregar();
  if (!client?.isConnected()) await conectarImpressora();
  const c = client!;
  const tipo = c.getPrintTaskType() ?? 'B1';
  const tarefa = c.protocol.newPrintTask(tipo, {
    totalPages: canvases.length,
    density: Math.min(5, Math.max(1, Math.round(densidade))),
    labelType: l.LabelType.WithGaps,
  });
  try {
    await tarefa.printInit();
    for (let i = 0; i < canvases.length; i++) {
      const imagem = l.ImageEncoder.encodeCanvas(canvases[i], l.PageColorType.SingleColor, 'top');
      await tarefa.printPage(imagem, 1);
      await tarefa.waitForPageFinished();
      onPagina?.(i + 1);
    }
    await tarefa.waitForFinished();
  } finally {
    await c.protocol.printEnd().catch(() => undefined);
  }
}
