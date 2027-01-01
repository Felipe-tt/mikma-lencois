import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const sendEmail = vi.fn(async (..._args: unknown[]) => ({}));
vi.mock('@/lib/email/send', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock('@/lib/auth/adminEmails', () => ({ adminEmails: async () => ['dona@mikma.com.br'] }));

const { read, resetDb, seed } = await import('@/test/fakeFirestore');
const { runAccounting } = await import('./accounting');
type Config = Parameters<typeof runAccounting>[0];

const br = (iso: string) => Date.parse(`${iso}T15:00:00Z`);
const config = { crt: 1, rtcInicio: '2027-03-01' } as unknown as Config;
const DOC = 'nfePrivado/contabilidade';
const email = 'fiscal@contab.com.br';

beforeEach(() => {
  resetDb();
  sendEmail.mockReset();
  sendEmail.mockImplementation(async () => ({}));
});

describe('alíquotas pela contabilidade: envio do cron', () => {
  it('registra o envio antes de mandar: a rodada seguinte não repete', async () => {
    seed(DOC, { email, tokenMonth: '2027-02', sends: 3, lastSentAt: br('2027-02-10') });
    expect(await runAccounting(config, br('2027-03-01'))).toBe('enviar');
    expect(read(DOC)).toMatchObject({ tokenMonth: '2027-03', sends: 1, lastSentAt: br('2027-03-01') });
    // Mesmo que algo falhe depois do envio, nada fica para gravar: não repete.
    expect(await runAccounting(config, br('2027-03-01') + 3_600_000)).toBe('nada');
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('envio que falha desfaz o registro e o cron tenta de novo', async () => {
    seed(DOC, { email, tokenMonth: '2027-02', sends: 3, lastSentAt: br('2027-02-10') });
    sendEmail.mockRejectedValueOnce(new Error('rate_limit'));
    await expect(runAccounting(config, br('2027-03-01'))).rejects.toThrow('rate_limit');
    expect(read(DOC)).toMatchObject({ tokenMonth: '2027-02', sends: 3, lastSentAt: br('2027-02-10') });
    expect(await runAccounting(config, br('2027-03-02'))).toBe('enviar');
    expect(read(DOC)).toMatchObject({ tokenMonth: '2027-03', sends: 1 });
  });

  it('o terceiro e-mail do mês avisa os admins, uma vez', async () => {
    seed(DOC, { email, tokenMonth: '2027-03', sends: 2, lastSentAt: br('2027-03-05') });
    expect(await runAccounting(config, br('2027-03-10'))).toBe('lembrar');
    expect(read(DOC)?.sends).toBe(3);
    const to = sendEmail.mock.calls.map(c => (c[0] as { to: string }).to);
    expect(to).toEqual([email, 'dona@mikma.com.br']);
    expect(await runAccounting(config, br('2027-03-11'))).toBe('nada');
  });

  it('e-mail cadastrado no dia 7: o lembrete do dia 10 já avisa os admins', async () => {
    seed(DOC, { email, tokenMonth: '2027-03', sends: 1, lastSentAt: br('2027-03-07') });
    expect(await runAccounting(config, br('2027-03-10'))).toBe('lembrar');
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});
