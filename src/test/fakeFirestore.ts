/**
 * Firestore e Auth do Admin SDK em memória, para os testes de rota.
 *
 * Uso no teste:
 *   vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
 *   vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
 *
 * Cobre o que as rotas usam: doc/collection, get/set/update/create/delete,
 * where('=='/'in'/'>=')/orderBy/limit/select, collectionGroup, getAll, add,
 * runTransaction e batch (escritas aplicadas no fim) e os FieldValue
 * increment, arrayUnion, serverTimestamp e delete. Transação concorrente que
 * leu um documento que outra mudou antes dela gravar roda de novo (até 5
 * vezes), como no Firestore; consulta lida na transação não entra nessa
 * conferência, só documento. orderBy não ordena, mas
 * deixa de fora o documento sem o campo, como o Firestore faz.
 */
import { NextRequest } from 'next/server';
import { vi } from 'vitest';

type Data = Record<string, unknown>;

const OP = Symbol('fieldValue');
interface FieldOp {
  [OP]: 'inc' | 'union' | 'ts' | 'del';
  v?: unknown;
}

const FieldValue = {
  increment: (n: number): FieldOp => ({ [OP]: 'inc', v: n }),
  arrayUnion: (...v: unknown[]): FieldOp => ({ [OP]: 'union', v }),
  serverTimestamp: (): FieldOp => ({ [OP]: 'ts' }),
  delete: (): FieldOp => ({ [OP]: 'del' }),
};

const SERVER_TS = 'SERVER_TIMESTAMP';

/**
 * Versão de cada documento, para a transação conferir no fim se o que leu
 * mudou (como o Firestore: a transação concorrente perde e roda de novo).
 */
const versions = new Map<string, number>();
class VersionedDocs extends Map<string, Data> {
  set(path: string, data: Data) {
    versions.set(path, (versions.get(path) ?? 0) + 1);
    return super.set(path, data);
  }
  delete(path: string) {
    versions.set(path, (versions.get(path) ?? 0) + 1);
    return super.delete(path);
  }
}
const docs = new VersionedDocs();
let autoId = 0;
/** Documentos lidos por consulta e getAll (o teste confere o custo). */
export const reads = { docs: 0 };

export function seed(path: string, data: Data): void {
  docs.set(path, structuredClone(data));
}
export function read(path: string): Data | undefined {
  return docs.get(path);
}
export function paths(prefix: string): string[] {
  return [...docs.keys()].filter(p => p.startsWith(prefix));
}
export function resetDb(): void {
  docs.clear();
  autoId = 0;
  reads.docs = 0;
}

function isOp(v: unknown): v is FieldOp {
  return !!v && typeof v === 'object' && OP in v;
}

function applyValue(current: unknown, value: unknown): unknown {
  if (!isOp(value)) return structuredClone(value);
  switch (value[OP]) {
    case 'inc':
      return (typeof current === 'number' ? current : 0) + (value.v as number);
    case 'union': {
      const arr = Array.isArray(current) ? [...current] : [];
      for (const item of value.v as unknown[]) {
        if (!arr.some(x => JSON.stringify(x) === JSON.stringify(item))) arr.push(structuredClone(item));
      }
      return arr;
    }
    case 'ts':
      return SERVER_TS;
    case 'del':
      return undefined;
  }
}

function setPath(obj: Data, key: string, value: unknown): void {
  const parts = key.split('.');
  let cur = obj;
  for (const p of parts.slice(0, -1)) {
    if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p] as Data;
  }
  const last = parts[parts.length - 1];
  const next = applyValue(cur[last], value);
  if (next === undefined) delete cur[last];
  else cur[last] = next;
}

function getPath(obj: Data | undefined, key: string): unknown {
  return key.split('.').reduce<unknown>((o, p) => (o && typeof o === 'object' ? (o as Data)[p] : undefined), obj);
}

function deepMerge(target: Data, patch: Data): void {
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && !isOp(v)) {
      if (!target[k] || typeof target[k] !== 'object') target[k] = {};
      deepMerge(target[k] as Data, v as Data);
    } else {
      // No set a chave é literal (ponto não vira caminho, igual ao Firestore).
      const next = applyValue(target[k], v);
      if (next === undefined) delete target[k];
      else target[k] = next;
    }
  }
}

function snapshot(ref: FakeDocRef) {
  const data = docs.get(ref.path);
  return {
    exists: data !== undefined,
    id: ref.id,
    ref,
    data: () => (data === undefined ? undefined : structuredClone(data)),
    get: (field: string) => getPath(data, field),
  };
}

export class FakeDocRef {
  constructor(public readonly path: string) {}
  get id(): string {
    return this.path.split('/').pop()!;
  }
  /** Coleção do documento ({ id, parent: documento acima ou null }). */
  get parent(): { id: string; parent: FakeDocRef | null } {
    const parts = this.path.split('/');
    const up = parts.slice(0, -2).join('/');
    return { id: parts[parts.length - 2], parent: up ? new FakeDocRef(up) : null };
  }
  collection(name: string) {
    return new FakeQuery(`${this.path}/${name}`);
  }
  async get() {
    return snapshot(this);
  }
  async set(data: Data, opts?: { merge?: boolean; mergeFields?: string[] }) {
    writeSet(this, data, opts);
  }
  async update(data: Data) {
    writeUpdate(this, data);
  }
  async create(data: Data) {
    writeCreate(this, data);
  }
  async delete() {
    docs.delete(this.path);
  }
}

function checkId(id: string): void {
  if (!id || id.includes('/')) throw new Error(`id de documento inválido: ${id}`);
}

function writeSet(ref: FakeDocRef, data: Data, opts?: { merge?: boolean; mergeFields?: string[] }) {
  if (opts?.mergeFields) {
    // Só os campos listados mudam, cada um por inteiro (sem fundir mapas).
    const base = structuredClone(docs.get(ref.path) ?? {});
    for (const f of opts.mergeFields) setPath(base, f, getPath(data, f));
    docs.set(ref.path, base);
    return;
  }
  const base = opts?.merge ? structuredClone(docs.get(ref.path) ?? {}) : {};
  deepMerge(base, data);
  docs.set(ref.path, base);
}
function writeUpdate(ref: FakeDocRef, data: Data) {
  const cur = docs.get(ref.path);
  if (!cur) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
  const next = structuredClone(cur);
  for (const [k, v] of Object.entries(data)) setPath(next, k, v);
  docs.set(ref.path, next);
}
function writeCreate(ref: FakeDocRef, data: Data) {
  if (docs.has(ref.path)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
  writeSet(ref, data);
}

type Filter = [string, string, unknown];

export class FakeQuery {
  constructor(
    public readonly path: string,
    private filters: Filter[] = [],
    private max = Infinity,
    private group = false,
  ) {}
  doc(id?: string) {
    const docId = id ?? `auto${++autoId}`;
    checkId(docId);
    return new FakeDocRef(`${this.path}/${docId}`);
  }
  where(field: string, op: string, value: unknown) {
    return new FakeQuery(this.path, [...this.filters, [field, op, value]], this.max, this.group);
  }
  orderBy(field: string) {
    return new FakeQuery(this.path, [...this.filters, [field, 'exists', null]], this.max, this.group);
  }
  select() {
    return this;
  }
  limit(n: number) {
    return new FakeQuery(this.path, this.filters, n, this.group);
  }
  async add(data: Data) {
    const ref = this.doc();
    writeSet(ref, data);
    return ref;
  }
  async get() {
    const depth = this.path.split('/').length + 1;
    const inScope = this.group
      ? (p: string) => {
          const parts = p.split('/');
          return parts.length % 2 === 0 && parts[parts.length - 2] === this.path;
        }
      : (p: string) => p.startsWith(`${this.path}/`) && p.split('/').length === depth;
    const matches = [...docs.keys()]
      .filter(inScope)
      .filter(p =>
        this.filters.every(([f, op, v]) => {
          const actual = getPath(docs.get(p), f);
          if (op === 'exists') return actual !== undefined;
          if (op === '==') return actual === v;
          if (op === 'in') return (v as unknown[]).includes(actual);
          // Como no Firestore: só compara valores do mesmo tipo.
          if (op === '>=') return typeof actual === typeof v && (actual as string) >= (v as string);
          throw new Error(`operador não suportado no fake: ${op}`);
        }),
      )
      .slice(0, this.max)
      .map(p => snapshot(new FakeDocRef(p)));
    reads.docs += matches.length;
    return { empty: matches.length === 0, size: matches.length, docs: matches };
  }
}

async function runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const writes: Array<() => void> = [];
    // Versão de cada documento no momento da leitura (síncrono, antes do await).
    const seen = new Map<string, number>();
    const track = (ref: FakeDocRef) => {
      if (!seen.has(ref.path)) seen.set(ref.path, versions.get(ref.path) ?? 0);
    };
    const tx = {
      get: (ref: FakeDocRef | FakeQuery) => {
        if (ref instanceof FakeDocRef) track(ref);
        return ref.get();
      },
      getAll: (...refs: FakeDocRef[]) => {
        refs.forEach(track);
        return Promise.all(refs.map(r => r.get()));
      },
      update: (ref: FakeDocRef, data: Data) => {
        writes.push(() => writeUpdate(ref, data));
        return tx;
      },
      set: (ref: FakeDocRef, data: Data, opts?: { merge?: boolean }) => {
        writes.push(() => writeSet(ref, data, opts));
        return tx;
      },
      create: (ref: FakeDocRef, data: Data) => {
        writes.push(() => writeCreate(ref, data));
        return tx;
      },
      delete: (ref: FakeDocRef) => {
        writes.push(() => docs.delete(ref.path));
        return tx;
      },
    };
    const result = await fn(tx);
    const changed = [...seen].some(([path, v]) => (versions.get(path) ?? 0) !== v);
    if (changed) {
      if (attempt >= 5) throw Object.assign(new Error('ABORTED'), { code: 10 });
      continue;
    }
    for (const w of writes) w();
    return result;
  }
}

function batch() {
  const writes: Array<() => void> = [];
  const b = {
    update: (ref: FakeDocRef, data: Data) => {
      writes.push(() => writeUpdate(ref, data));
      return b;
    },
    set: (ref: FakeDocRef, data: Data, opts?: { merge?: boolean }) => {
      writes.push(() => writeSet(ref, data, opts));
      return b;
    },
    delete: (ref: FakeDocRef) => {
      writes.push(() => docs.delete(ref.path));
      return b;
    },
    commit: async () => {
      for (const w of writes) w();
    },
  };
  return b;
}

export const adminDb = {
  collection: (name: string) => new FakeQuery(name),
  collectionGroup: (name: string) => new FakeQuery(name, [], Infinity, true),
  doc: (path: string) => new FakeDocRef(path),
  /** Como no Admin SDK: referências e, por último, opções ({ fieldMask }), ignoradas aqui. */
  getAll: async (...args: unknown[]) => {
    const refs = args.filter((a): a is FakeDocRef => a instanceof FakeDocRef);
    if (!refs.length) throw new Error('getAll sem documentos');
    reads.docs += refs.length;
    return Promise.all(refs.map(r => r.get()));
  },
  runTransaction,
  batch,
};

// ── Auth ────────────────────────────────────────────────────────────────────
// TOTP aprovado: o id do fator está no claim mfaOk (lib/staff/staffMfa.ts).
const MFA = { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: 'fator1' };

/** Token -> conteúdo decodificado. Token fora da lista: inválido. */
export const TOKENS: Record<string, Data> = {
  cliente: { uid: 'cliente1', name: 'Maria Silva Souza', firebase: { sign_in_provider: 'password' } },
  outro: { uid: 'cliente2', firebase: { sign_in_provider: 'password' } },
  vendedor: { uid: 'vendedor1', role: 'seller', name: 'Ana Loja', mfaOk: ['fator1'], firebase: MFA },
  admin: { uid: 'admin1', role: 'admin', name: 'Dona', mfaOk: ['fator1'], firebase: MFA },
  'vendedor-sem-2fa': { uid: 'vendedor1', role: 'seller', firebase: { sign_in_provider: 'password' } },
};

export const adminAuth = {
  verifyIdToken: vi.fn(async (token: string) => {
    const decoded = TOKENS[token];
    if (!decoded) throw new Error('token inválido');
    return structuredClone(decoded);
  }),
  getUser: vi.fn(async (uid: string) => ({ uid, email: `${uid}@example.com` })),
};

export const firestoreModule = { FieldValue };
export const adminModule = { adminDb, adminAuth };

/** Requisição para a rota, com o token (ou sem, se null) e corpo JSON. */
export function apiReq(
  url: string,
  {
    method = 'POST',
    token = null as string | null,
    body,
  }: { method?: string; token?: string | null; body?: unknown } = {},
): NextRequest {
  const headers: Record<string, string> = { 'x-forwarded-for': '203.0.113.7' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new NextRequest(`https://mikma.com.br${url}`, {
    method,
    headers,
    body: typeof body === 'string' || body === undefined ? body : JSON.stringify(body),
  });
}
