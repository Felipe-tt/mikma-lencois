import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {}, adminAuth: {} }));
vi.mock('@/lib/email/send', () => ({ sendEmail: async () => ({}) }));
vi.mock('@/lib/auth/adminEmails', () => ({ adminEmails: async () => [] }));

const { brMonth, accountingAction, hashToken, monthLabel, newLink, normalizeRate, tokenValid } =
  await import('./accounting');

// Meio-dia em Brasília (15h UTC) do dia pedido.
const br = (iso: string) => Date.parse(`${iso}T15:00:00Z`);
const config = { crt: 1, rtcInicio: '2027-03-01' };
const email = 'fiscal@contab.com.br';

describe('alíquotas pela contabilidade: quando o site manda o e-mail', () => {
  it('o mês vira à meia-noite de Brasília, não à UTC', () => {
    expect(brMonth(Date.parse('2027-04-01T02:00:00Z'))).toEqual({ month: '2027-03', day: 31 });
    expect(brMonth(Date.parse('2027-04-01T03:00:00Z'))).toEqual({ month: '2027-04', day: 1 });
    expect(monthLabel('2027-03')).toBe('março de 2027');
  });

  it('não manda antes do início, sem e-mail ou para MEI', () => {
    expect(accountingAction({ email }, config, br('2027-02-01'))).toBeNull();
    expect(accountingAction({}, config, br('2027-03-01'))).toBeNull();
    expect(accountingAction({ email }, { ...config, crt: 4 }, br('2027-03-01'))).toBeNull();
    expect(accountingAction({ email }, config, br('2027-03-01'))).toBe('enviar');
  });

  it('lembra nos dias 5 e 10 só se não respondeu, e para no terceiro e-mail', () => {
    const sent = { email, tokenMonth: '2027-03', sends: 1, lastSentAt: br('2027-03-01') };
    expect(accountingAction(sent, config, br('2027-03-04'))).toBeNull();
    expect(accountingAction(sent, config, br('2027-03-05'))).toBe('lembrar');
    expect(accountingAction({ ...sent, filledMonth: '2027-03' }, config, br('2027-03-05'))).toBeNull();
    const second = { ...sent, sends: 2, lastSentAt: br('2027-03-05') };
    expect(accountingAction(second, config, br('2027-03-09'))).toBeNull();
    expect(accountingAction(second, config, br('2027-03-10'))).toBe('lembrar');
    expect(
      accountingAction({ ...second, sends: 3, lastSentAt: br('2027-03-10') }, config, br('2027-03-25')),
    ).toBeNull();
  });

  it('e-mail cadastrado no meio do mês: manda na hora e o lembrete só no dia 10', () => {
    expect(accountingAction({ email }, config, br('2027-03-07'))).toBe('enviar');
    const sent = { email, tokenMonth: '2027-03', sends: 1, lastSentAt: br('2027-03-07') };
    expect(accountingAction(sent, config, br('2027-03-07'))).toBeNull();
    expect(accountingAction(sent, config, br('2027-03-10'))).toBe('lembrar');
  });

  it('mês novo: manda de novo, mesmo com o anterior respondido', () => {
    expect(
      accountingAction(
        { email, tokenMonth: '2027-03', sends: 1, filledMonth: '2027-03', lastSentAt: br('2027-03-01') },
        config,
        br('2027-04-01'),
      ),
    ).toBe('enviar');
  });
});

describe('alíquotas pela contabilidade: link e valores', () => {
  it('o link guarda só o hash, leva o segredo depois do # e vence', () => {
    const now = br('2027-03-01');
    const { token, url, fields } = newLink('2027-03', now);
    expect(url).toMatch(/\/contabilidade#t=[A-Za-z0-9_-]{43}$/);
    expect(fields.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(fields)).not.toContain(token);
    expect(tokenValid(fields, token, now)).toBe(true);
    expect(tokenValid(fields, token, now + 46 * 86_400_000)).toBe(false);
    expect(tokenValid(fields, `${token.slice(0, -1)}A`, now)).toBe(token.endsWith('A'));
    expect(tokenValid({ ...fields, tokenHash: '' }, token, now)).toBe(false);
    expect(tokenValid(fields, '', now)).toBe(false);
  });

  it('aceita vírgula ou ponto, até 4 casas, e devolve no formato do painel', () => {
    expect(normalizeRate('1,2345')).toBe('1,2345');
    expect(normalizeRate(' 0.17 ')).toBe('0,17');
    expect(normalizeRate('0')).toBe('0');
    expect(normalizeRate('1,23456')).toBeNull();
    expect(normalizeRate('100')).toBeNull();
    expect(normalizeRate('-1')).toBeNull();
    expect(normalizeRate('')).toBeNull();
    expect(normalizeRate(undefined)).toBeNull();
  });
});
