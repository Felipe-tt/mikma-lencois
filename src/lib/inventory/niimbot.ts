/**
 * Impressão direta na NIIMBOT B1 pelo Bluetooth do navegador (Chrome no
 * Android ou no computador). A biblioteca entra só quando alguém imprime:
 * ela é grande e não tem nada a ver com o resto do painel.
 */
type Lib = typeof import('@mmote/niimbluelib');
type Client = InstanceType<Lib['NiimbotBluetoothClient']>;

let lib: Lib | null = null;
let client: Client | null = null;
let printerName = '';

export function bluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

async function loadLib(): Promise<Lib> {
  lib ??= await import('@mmote/niimbluelib');
  return lib;
}

/** Conecta (o navegador mostra a lista para escolher a impressora). */
async function connectPrinter(): Promise<string> {
  const l = await loadLib();
  if (!client?.isConnected()) {
    client = new l.NiimbotBluetoothClient();
    const info = await client.connect();
    printerName = info.deviceName ?? 'Impressora';
  }
  return printerName;
}

/** Nome da impressora conectada, ou vazio. */
export function connectedPrinter(): string {
  return client?.isConnected() ? printerName : '';
}

/**
 * Imprime as etiquetas na ordem. `onPagina` avisa o progresso (1, 2, ...).
 * Densidade de 1 a 5 (quanto mais alta, mais escuro). O padrão 4 deixa o
 * QR bem preto sem borrar no papel térmico.
 */
export async function printLabels(
  canvases: HTMLCanvasElement[],
  onPage?: (n: number) => void,
  density = 4,
): Promise<void> {
  const l = await loadLib();
  if (!client?.isConnected()) await connectPrinter();
  const c = client!;
  const taskType = c.getPrintTaskType() ?? 'B1';
  const task = c.protocol.newPrintTask(taskType, {
    totalPages: canvases.length,
    density: Math.min(5, Math.max(1, Math.round(density))),
    labelType: l.LabelType.WithGaps,
  });
  try {
    await task.printInit();
    for (let i = 0; i < canvases.length; i++) {
      const image = l.ImageEncoder.encodeCanvas(canvases[i], l.PageColorType.SingleColor, 'top');
      await task.printPage(image, 1);
      await task.waitForPageFinished();
      onPage?.(i + 1);
    }
    await task.waitForFinished();
  } finally {
    await c.protocol.printEnd().catch(() => undefined);
  }
}
