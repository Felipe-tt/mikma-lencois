import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/client', () => ({ auth: {} }));
vi.mock('firebase/auth', () => ({ signInWithCustomToken: vi.fn() }));
const startAuthentication = vi.fn();
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => true,
  startAuthentication: (...a: unknown[]) => startAuthentication(...a),
  startRegistration: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

const { PasskeyDeviceError, passkeyCancelled, passkeyErrorText, signInWithPasskey } = await import('./passkey.client');

function fetchOk(body: unknown, ok = true) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok, json: async () => body })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  startAuthentication.mockReset();
});

describe('erros da passkey na tela', () => {
  it('erro técnico do navegador vira texto em português, sem o inglês', async () => {
    fetchOk({ options: {}, challengeId: 'c1' });
    startAuthentication.mockRejectedValue(
      Object.assign(
        new Error("Resident credentials or empty 'allowCredentials' lists are not supported at this time."),
        { name: 'NotSupportedError' },
      ),
    );
    const err = await signInWithPasskey().catch(e => e);
    expect(err).toBeInstanceOf(PasskeyDeviceError);
    expect(passkeyErrorText(err)).toMatch(/^Este aparelho não conseguiu usar a passkey/);
    expect(passkeyErrorText(err)).not.toMatch(/Resident/);
  });

  it('cancelar no aparelho segue sendo cancelamento (nada na tela)', async () => {
    fetchOk({ options: {}, challengeId: 'c1' });
    startAuthentication.mockRejectedValue(
      Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' }),
    );
    expect(passkeyCancelled(await signInWithPasskey().catch(e => e))).toBe(true);
  });

  it('mensagem da loja aparece como veio', async () => {
    fetchOk({ error: 'Passkey não encontrada. Entre com e-mail e senha.' }, false);
    const err = await signInWithPasskey().catch(e => e);
    expect(passkeyErrorText(err)).toBe('Passkey não encontrada. Entre com e-mail e senha.');
  });

  it('outro erro qualquer usa o texto padrão', () => {
    expect(passkeyErrorText(new Error('Firebase: Error (auth/network-request-failed).'), 'Tente de novo.')).toBe(
      'Tente de novo.',
    );
  });
});
