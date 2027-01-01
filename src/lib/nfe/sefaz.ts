import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';

import type { NfeEnvironment } from './config';
import { generateDanfe, type DanfeOptions } from './danfe';

/**
 * Conversa com a SEFAZ pela nfewizard-io (gratuita, código aberto): assina a
 * nota com o certificado A1 e chama os webservices oficiais. Nenhum serviço
 * pago no meio. Cada função devolve um resultado já classificado, para o
 * service.ts decidir sem adivinhar.
 */

export interface SefazCert {
  pfx: Buffer;
  password: string;
}

type AuthorizeResult =
  | { kind: 'autorizada'; nProt: string; dhRecbto?: string; xml?: string; proc: unknown }
  | { kind: 'rejeitada'; cStat: string; motivo: string; passageira?: boolean }
  | { kind: 'denegada'; cStat: string; motivo: string }
  | { kind: 'duplicada' } // a SEFAZ já tem esta chave: consultar
  // 539: número e série já usados por outra chave (a chave dela vem no motivo).
  | { kind: 'numero_usado'; chaveExistente?: string; motivo: string }
  | { kind: 'incerta'; motivo: string }; // pode ter chegado: consultar antes de reenviar

type ConsultResult =
  | { kind: 'autorizada'; nProt: string; dhRecbto?: string; protNFe: unknown }
  | { kind: 'cancelada' }
  | { kind: 'denegada'; motivo: string }
  | { kind: 'inexistente' }
  | { kind: 'erro'; motivo: string };

const DENIED = new Set(['110', '205', '301', '302', '303']);

/**
 * Rejeições que não dependem da nota: serviço paralisado (108/109), erro não
 * catalogado (999) e consumo indevido (656, bloqueio temporário por excesso
 * de envios). A mesma nota pode ir de novo mais tarde.
 */
const TRANSIENT = new Set(['108', '109', '656', '999']);
export function isTransientRejection(cStat: string, reason: string): boolean {
  return TRANSIENT.has(cStat) || /servi[çc]o paralisado|erro n[ãa]o catalogado|consumo indevido/i.test(reason);
}
const rejected = (cStat: string, reason: string): AuthorizeResult => ({
  kind: 'rejeitada',
  cStat,
  motivo: reason,
  ...(isTransientRejection(cStat, reason) ? { passageira: true } : {}),
});

interface Wizard {
  NFE_LoadEnvironment(args: { config: unknown }): Promise<void>;
  NFE_Autorizacao(data: unknown): Promise<unknown>;
  NFE_ConsultaProtocolo(accessKey: string): Promise<Record<string, unknown>>;
  NFE_Cancelamento(data: unknown): Promise<unknown>;
  NFE_Inutilizacao(data: unknown): Promise<unknown>;
}

async function withWizard<T>(
  env: NfeEnvironment,
  cert: SefazCert,
  uf: string,
  cnpj: string,
  fn: (w: Wizard, dir: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'nfe-'));
  try {
    const mod = await import('nfewizard-io');
    const NFeWizard = (mod.default ?? mod) as unknown as new () => Wizard;
    const w = new NFeWizard();
    await silenceLibLogs();
    await w.NFE_LoadEnvironment({
      config: {
        dfe: {
          baixarXMLDistribuicao: false,
          armazenarXMLAutorizacao: false,
          pathXMLAutorizacao: dir,
          armazenarXMLRetorno: false,
          armazenarXMLConsulta: false,
          armazenarRetornoEmJSON: false,
          pathCertificado: cert.pfx,
          senhaCertificado: cert.password,
          UF: uf,
          CPFCNPJ: cnpj,
        },
        nfe: { ambiente: env === 'producao' ? 1 : 2, versaoDF: '4.00' },
        lib: {
          connection: { timeout: 30_000 },
          log: { exibirLogNoConsole: false, armazenarLogs: false },
          useOpenSSL: false,
          useForSchemaValidation: 'validateSchemaJsBased',
        },
      },
    });
    await silenceLibLogs();
    return await fn(w, dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const first = <T>(v: T | T[] | undefined): T | undefined => (Array.isArray(v) ? v[0] : v);
const text = (v: unknown) => (v == null ? undefined : String(first(v as unknown[]) ?? ''));

/**
 * Falha de comunicação (a requisição pode ou não ter sido processada) x
 * rejeição da SEFAZ. A SEFAZ responde rejeições com HTTP 200 e um cStat;
 * qualquer erro HTTP (403, 500, 503...) ou de rede é comunicação. A
 * biblioteca embrulha o erro do axios num Error comum, então vale a mensagem.
 */
function isNetworkError(err: unknown): boolean {
  const e = err as { isAxiosError?: boolean; code?: string; message?: string };
  if (e?.isAxiosError) return true;
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|ECONNABORTED|ENOTFOUND|EAI_AGAIN|EPROTO|CERT_|certificate|socket hang up|timeout of \d+ms exceeded|Network Error|Request failed with status code|status code \d{3}/i.test(
    String(e?.code ?? '') + ' ' + String(e?.message ?? ''),
  );
}

/** O que mostrar à equipe: falha de rede vem da biblioteca em inglês, e fica só no log. */
function failure(err: unknown): string {
  const message = String((err as Error)?.message ?? err);
  if (!isNetworkError(err)) return message.slice(0, 500);
  console.warn('[nfe] sem resposta da SEFAZ:', message.slice(0, 200));
  return /CERT_|certificate|EPROTO/i.test(message)
    ? 'conexão recusada, confira o certificado digital'
    : 'sem resposta agora';
}

/**
 * O logger da biblioteca jogaria no log do servidor a configuração (com o
 * certificado e a senha) e o XML (CPF, endereço). Ele é inicializado uma vez
 * por processo: inicializamos antes da biblioteca, sem destino, e calado.
 */
async function silenceLibLogs() {
  try {
    const shared = (await import('@nfewizard/shared')) as unknown as {
      logger?: { isInitialized?: boolean; initialize?: (c: unknown) => void; logger?: { silent?: boolean } };
    };
    const lg = shared.logger;
    if (!lg) return;
    if (!lg.isInitialized) lg.initialize?.({ exibirLogNoConsole: false, armazenarLogs: false });
    if (lg.logger) lg.logger.silent = true;
  } catch {
    /* sem o logger, nada a silenciar */
  }
}

/**
 * A biblioteca lança a rejeição só com o texto do xMotivo ("Rejeição: ..."),
 * ou "Rejeição com código N" sem ele. Códigos da reforma têm 4 dígitos. Um
 * número solto no texto não é código (seria lido como denegação, por exemplo).
 */
function rejectionCode(message: string): string | null {
  return message.match(/(?:c[óo]digo|cStat)\D{0,5}(\d{3,4})\b/i)?.[1] ?? null;
}

const accessKeyInReason = (reason: string) => reason.match(/chNFe\s*:?\s*(\d{44})/i)?.[1];
const NUMBER_ALREADY_USED = /duplicidade de nf-?e,? com diferen/i;

export async function authorize(
  env: NfeEnvironment,
  cert: SefazCert,
  uf: string,
  cnpj: string,
  nfe: unknown,
  accessKey: string,
): Promise<AuthorizeResult> {
  try {
    return await withWizard(env, cert, uf, cnpj, async w => {
      // A biblioteca altera o objeto recebido: sempre uma cópia (reenvios idênticos).
      const res = await w.NFE_Autorizacao(structuredClone(nfe));
      // 1.1.x devolve uma lista de { NFe, protNFe, xml, xmlAssinado }.
      const item = (Array.isArray(res) ? res[0] : res) as Record<string, unknown> | undefined;
      const infProt = first(
        (first(item?.protNFe as unknown[]) as Record<string, unknown> | undefined)?.infProt as unknown[],
      ) as Record<string, unknown> | undefined;
      const cStat = text(infProt?.cStat) ?? '';
      const reason = text(infProt?.xMotivo) ?? '';
      if (cStat === '100' || cStat === '150') {
        if (text(infProt?.chNFe) && text(infProt?.chNFe) !== accessKey) {
          return { kind: 'incerta', motivo: 'protocolo de outra chave' };
        }
        const xml = typeof item?.xml === 'string' ? item.xml : undefined;
        return {
          kind: 'autorizada',
          nProt: text(infProt?.nProt) ?? '',
          dhRecbto: text(infProt?.dhRecbto),
          xml,
          proc: item,
        };
      }
      if (DENIED.has(cStat)) return { kind: 'denegada', cStat, motivo: reason };
      if (cStat === '539') return { kind: 'numero_usado', chaveExistente: accessKeyInReason(reason), motivo: reason };
      if (cStat === '204') return { kind: 'duplicada' };
      if (!cStat) return { kind: 'incerta', motivo: 'resposta da SEFAZ sem protocolo' };
      return rejected(cStat, reason || 'sem motivo informado');
    });
  } catch (err) {
    if (isNetworkError(err)) return { kind: 'incerta', motivo: failure(err) };
    const message = String((err as Error)?.message ?? err).replace(/^NFE_\w+:\s*/, '');
    const reason = message.slice(0, 500);
    const code = rejectionCode(message);
    // A 539 ("Duplicidade de NF-e, com diferença na Chave de Acesso") vem antes
    // da 204: as duas começam com "Duplicidade de NF-e".
    if (code === '539' || NUMBER_ALREADY_USED.test(message)) {
      return { kind: 'numero_usado', chaveExistente: accessKeyInReason(message), motivo: reason };
    }
    if (code === '204' || /duplicidade de nf-?e/i.test(message)) return { kind: 'duplicada' };
    if ((code && DENIED.has(code)) || /uso denegado|denegad/i.test(message)) {
      return { kind: 'denegada', cStat: code && DENIED.has(code) ? code : '110', motivo: reason };
    }
    return rejected(code ?? '?', reason);
  }
}

export async function consult(
  env: NfeEnvironment,
  cert: SefazCert,
  uf: string,
  cnpj: string,
  accessKey: string,
): Promise<ConsultResult> {
  try {
    return await withWizard(env, cert, uf, cnpj, async w => {
      const res = await w.NFE_ConsultaProtocolo(accessKey);
      const cStat = text(res.cStat) ?? '';
      if (cStat === '217') return { kind: 'inexistente' };
      if (cStat === '101' || cStat === '151' || cStat === '155') return { kind: 'cancelada' };
      const protNFe = first(res.protNFe as unknown[]) as Record<string, unknown> | undefined;
      const infProt = first(protNFe?.infProt as unknown[]) as Record<string, unknown> | undefined;
      const protStat = text(infProt?.cStat) ?? cStat;
      if (protStat === '100' || protStat === '150') {
        return { kind: 'autorizada', nProt: text(infProt?.nProt) ?? '', dhRecbto: text(infProt?.dhRecbto), protNFe };
      }
      if (DENIED.has(protStat)) {
        return { kind: 'denegada', motivo: text(infProt?.xMotivo) ?? text(res.xMotivo) ?? '' };
      }
      return { kind: 'erro', motivo: `${cStat} ${text(res.xMotivo) ?? ''}`.trim() };
    });
  } catch (err) {
    const message = String((err as Error)?.message ?? err);
    if (/217|n[ãa]o consta/i.test(message)) return { kind: 'inexistente' };
    return { kind: 'erro', motivo: failure(err) };
  }
}

/**
 * cStat e xMotivo do evento no retorno da recepção de eventos. A biblioteca
 * só lança quando o motivo diz "Rejeição": o lote vem com 128 e o evento pode
 * ter sido recusado com outro texto. Sem retEvento no retorno: null.
 */
function eventResult(res: unknown): { cStat: string; motivo: string } | null {
  const visit = (v: unknown, insideRet: boolean): { cStat: string; motivo: string } | null => {
    if (Array.isArray(v)) {
      for (const x of v) {
        const r = visit(x, insideRet);
        if (r) return r;
      }
      return null;
    }
    if (!v || typeof v !== 'object') return null;
    const o = v as Record<string, unknown>;
    if (insideRet && o.infEvento && typeof o.infEvento === 'object') {
      const inf = first(o.infEvento as unknown[]) as Record<string, unknown>;
      const cStat = text(inf?.cStat);
      if (cStat) return { cStat, motivo: text(inf?.xMotivo) ?? '' };
    }
    for (const [k, x] of Object.entries(o)) {
      const r = visit(x, insideRet || k === 'retEvento');
      if (r) return r;
    }
    return null;
  };
  return visit(res, false);
}

// 135: evento registrado e vinculado; 155: cancelamento homologado fora de prazo.
const CANCELLATION_OK = new Set(['135', '155']);

export async function cancel(
  env: NfeEnvironment,
  cert: SefazCert,
  uf: string,
  cnpj: string,
  args: { chave: string; nProt: string; justificativa: string; dhEvento: string; ufCode: number },
): Promise<{ ok: true } | { ok: false; motivo: string }> {
  try {
    const res = await withWizard(env, cert, uf, cnpj, w =>
      w.NFE_Cancelamento({
        idLote: Date.now() % 1e15,
        modelo: '55',
        evento: [
          {
            cOrgao: args.ufCode,
            tpAmb: env === 'producao' ? 1 : 2,
            CNPJ: cnpj,
            chNFe: args.chave,
            dhEvento: args.dhEvento,
            tpEvento: '110111',
            nSeqEvento: 1,
            verEvento: '1.00',
            detEvento: { descEvento: 'Cancelamento', nProt: args.nProt, xJust: args.justificativa },
          },
        ],
      }),
    );
    const ret = eventResult(res);
    if (ret && !CANCELLATION_OK.has(ret.cStat)) {
      return { ok: false, motivo: `${ret.cStat} ${ret.motivo}`.trim().slice(0, 500) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, motivo: failure(err) };
  }
}

/** Inutiliza um número que ficou sem nota (rejeitada e o pedido cancelado). */
export async function voidNumberRange(
  env: NfeEnvironment,
  cert: SefazCert,
  uf: string,
  cnpj: string,
  args: { serie: number; numero: number; ano: string; justificativa: string; ufCode: number },
): Promise<{ ok: true } | { ok: false; motivo: string }> {
  try {
    await withWizard(env, cert, uf, cnpj, w =>
      w.NFE_Inutilizacao({
        cUF: args.ufCode,
        ano: args.ano, // dois dígitos (AA)
        CNPJ: cnpj,
        mod: '55',
        serie: String(args.serie),
        nNFIni: String(args.numero),
        nNFFin: String(args.numero),
        xJust: args.justificativa,
      }),
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, motivo: failure(err) };
  }
}

/** PDF da DANFE a partir do XML autorizado (nfeProc) ou do objeto NFe + protocolo. */
export async function danfePdf(proc: unknown, _accessKey: string, options: DanfeOptions = {}): Promise<Buffer> {
  return generateDanfe(proc, options);
}
