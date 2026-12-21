import { z } from 'zod';

export const maintenanceActionSchema = z.discriminatedUnion('action', [
  // active: o estado que a pessoa confirmou na tela. Sem ele, o toggle
  // invertia o que estivesse gravado: se outra pessoa ligou enquanto o
  // diálogo estava aberto, "Ligar manutenção" desligava.
  z.object({ action: z.literal('toggle'), active: z.boolean().optional() }),
  z.object({ action: z.literal('release'), ip: z.string().min(1).max(45) }),
  z.object({ action: z.literal('release_all') }),
  z.object({ action: z.literal('clear_queue') }),
]);
