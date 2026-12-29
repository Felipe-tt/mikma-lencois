'use client';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  ViewTransition,
} from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { focusField, retypePassword } from '@/lib/auth/formFocus';
import { linhaDaEtiqueta } from '@/lib/auth/linhaDaEtiqueta';
import { loginError } from '@/lib/auth/loginError';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { consumeReturnTo, peekReturnTo, returnToReason } from '@/lib/auth/returnTo';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import { checkPassword } from '@/lib/validation/password';
import { normalizeEmail, validateEmail, validateName } from '@/lib/validation/signup';

import { contaCriadaEm, entrarComSenha, preCarregar, usePreCarregar } from './acoes';
import type { Final } from './Etiqueta';
import { FluxoProvider, useEstadoDoFluxo, type Passo } from './fluxo';
import { Moldura } from './Moldura';
import { usePasskeyNoCampo } from './OutrasFormas';
import { PassoCriarSenha, PassoEnviado, PassoNome, type ErrosDeCampo } from './PassosCadastro';
import { PassoEmail, PassoSenha } from './PassosEntrar';
import { PassoEsqueci, PassoEsqueciEnviado } from './PassosEsqueci';
import { destinoEmPalavras, esperaDoFim, Pronto } from './Pronto';

const Esperando = dynamic(() => import('./Esperando'), { ssr: false });

const semInscricao = () => () => {};
const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** O que veio na URL: ?esqueci=1 (e-mail de aparelho novo) e ?step=password&email&token (link do cadastro). */
function lerUrl(): string {
  return window.location.search;
}

/**
 * Fluxo único de conta, de /entrar e de /cadastro. /entrar começa pelo
 * e-mail; /cadastro começa por "criar conta" (ou pela senha, na volta do
 * link de confirmação). As regras de negócio são as de sempre: captcha com o
 * nome da ação, ticket do login, confirmação por e-mail, segundo fator,
 * resposta neutra no "esqueci" e o destino guardado (returnTo).
 */
export function FluxoConta({ inicio }: { inicio: 'email' | 'nome' }) {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const fluxo = useEstadoDoFluxo(inicio, '');
  const { passo, ir, definir, email, setEmail, setErro, setOcupado, setEspera, avisarReenvio, limparReenvio } = fluxo;
  const { contaNova, setContaNova } = fluxo;
  const [senha, setSenha] = useState('');
  const [nome, setNome] = useState('');
  const [lgpd, setLgpd] = useState(false);
  const [erros, setErros] = useState<ErrosDeCampo>({});
  const [aviso, setAviso] = useState('');
  const [falhas, setFalhas] = useState(0);
  const [token, setToken] = useState('');
  const [desde, setDesde] = useState<Date | null>(null);
  // Uma ação de cada vez: o toque repetido (ou o Enter) para aqui.
  const enviando = useRef(false);

  // Abre já no passo certo quando vem de um link de e-mail. Lido depois de
  // hidratar (a página é estática); o layout esconde o formulário até aqui.
  const busca = useSyncExternalStore(semInscricao, lerUrl, () => null);
  const [aplicada, setAplicada] = useState(false);
  const esqueciDoEmail = busca !== null && new URLSearchParams(busca).get('esqueci') === '1';
  if (busca !== null && !aplicada) {
    setAplicada(true);
    const q = new URLSearchParams(busca);
    if (inicio === 'email' && esqueciDoEmail) definir('esqueci');
    if (inicio === 'nome' && q.get('step') === 'password' && q.get('email')) {
      setEmail(q.get('email') ?? '');
      setToken(q.get('token') ?? '');
      definir('criar-senha');
    }
  }
  // Mostra o formulário (escondido pelo layout até aqui) e põe o foco no
  // campo: o autoFocus do React chegou antes, com o campo ainda invisível.
  useEffect(() => {
    if (busca === null) return;
    const html = document.documentElement;
    if (!html.classList.contains('aut-retoma')) return;
    html.classList.remove('aut-retoma');
    if (passo === 'criar-senha') focusField('cad-senha');
    if (passo === 'esqueci') focusField('forgot-email');
  }, [busca, passo]);
  // Com a conta aberta neste aparelho, o "esqueci" já vem com o e-mail dela.
  const [preencheu, setPreencheu] = useState(false);
  if (esqueciDoEmail && !authLoading && user?.email && !preencheu) {
    setPreencheu(true);
    setEmail(user.email);
  }

  const motivo = useSyncExternalStore(
    semInscricao,
    () => returnToReason(peekReturnTo()),
    () => null,
  );
  const volta = useSyncExternalStore(semInscricao, peekReturnTo, () => null);

  // Volta para onde a pessoa estava, uma vez só (o "Continuar agora" e o
  // tempo do bordado chamam o mesmo).
  const seguiu = useRef(false);
  const seguir = useCallback(() => {
    if (seguiu.current) return;
    seguiu.current = true;
    router.push(consumeReturnTo() ?? '/');
  }, [router]);

  // A conta abriu nesta tela (e não já estava aberta): o fim com a etiqueta.
  const [viuSemConta, setViuSemConta] = useState(false);
  if (!authLoading && !user && !viuSemConta) setViuSemConta(true);
  // Deferido: a troca para o "pronto" vira uma transição (View Transitions).
  const pronto = useDeferredValue(Boolean(user) && viuSemConta);
  const emEsqueci = passo === 'esqueci' || passo === 'esqueci-enviado';

  // Já estava com a conta aberta: segue direto (menos no "esqueci" do e-mail).
  const jaEstava = Boolean(user) && !viuSemConta && !emEsqueci;
  useEffect(() => {
    if (jaEstava) router.push(consumeReturnTo() ?? '/');
  }, [jaEstava, router]);

  // useLayoutEffect: o relógio começa junto com o bordado. O useEffect só
  // roda quando a View Transition termina, e a espera somava as duas.
  useLayoutEffect(() => {
    if (!pronto) return;
    contaCriadaEm()
      .then(setDesde)
      .catch(() => {});
    navigator.vibrate?.(12);
    // A página de destino já carrega enquanto a etiqueta borda.
    router.prefetch(peekReturnTo() ?? '/');
    const t = setTimeout(seguir, esperaDoFim(contaNova));
    return () => clearTimeout(t);
  }, [pronto, router, seguir, contaNova]);

  usePreCarregar();

  usePasskeyNoCampo(setErro, passo === 'email' && !pronto);

  async function acao(fn: () => Promise<void>) {
    if (enviando.current) return;
    enviando.current = true;
    try {
      await fn();
    } finally {
      enviando.current = false;
    }
  }

  function continuarEmail(e: React.FormEvent) {
    e.preventDefault();
    const r = validateEmail(email);
    if (!r.ok) {
      setErro(r.error, 'login-email');
      focusField('login-email');
      return;
    }
    preCarregar();
    setEmail(r.value);
    ir('senha');
  }

  const entrar = (e: React.FormEvent) => {
    e.preventDefault();
    return acao(async () => {
      setOcupado(true);
      setErro('');
      try {
        const recaptchaToken = await getRecaptchaToken('login');
        const res = await post('/api/auth/login', { email, password: senha, recaptchaToken });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'Erro ao entrar');
        // O ticket (ou o id do desafio, que vira o ticket) fica só nesta aba.
        rememberLoginTicket(d.requiresEmailChallenge ? d.challenge : d.ticket);
        if (d.requiresEmailChallenge) {
          setOcupado(false);
          ir('esperando');
          return;
        }
        // O redirecionamento fica com o efeito da conta aberta (respeita o returnTo).
        await entrarComSenha(email, senha);
      } catch (err: unknown) {
        setOcupado(false);
        const { message, field } = loginError(err);
        if (field === 'password') {
          setFalhas(f => f + 1);
          setErro(message, 'login-senha');
          retypePassword('login-senha');
        } else if (field === 'email') {
          ir('email', 'volta', { msg: message, campo: 'login-email' });
        } else {
          setErro(message);
        }
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) document.getElementById('login-senha')?.focus();
        });
      }
    });
  };

  async function mandarVerificacao() {
    const r = validateName(nome);
    const recaptchaToken = await getRecaptchaToken('send_verification');
    const res = await post('/api/auth/send-verification', {
      name: r.ok ? r.value : nome.trim(),
      email: normalizeEmail(email),
      recaptchaToken,
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error);
  }

  const enviarVerificacao = (e: React.FormEvent) => {
    e.preventDefault();
    return acao(async () => {
      setErro('');
      setAviso('');
      const n = validateName(nome);
      const m = validateEmail(email);
      const novos: ErrosDeCampo = {};
      if (!n.ok) novos.name = n.error;
      if (!m.ok) novos.email = m.error;
      setErros(novos);
      if (!n.ok || !m.ok) {
        focusField(n.ok ? 'cad-email' : 'cad-nome');
        return;
      }
      setOcupado(true);
      try {
        await mandarVerificacao();
        setEspera(60);
        ir('enviado');
      } catch (err: unknown) {
        setErro(userMessage(err, 'Não foi possível enviar o e-mail. Tente de novo.'));
      } finally {
        setOcupado(false);
      }
    });
  };

  const reenviarVerificacao = () => {
    if (fluxo.espera > 0) return;
    return acao(async () => {
      setOcupado(true);
      setErro('');
      limparReenvio();
      try {
        await mandarVerificacao();
        setEspera(60);
        avisarReenvio();
      } catch (err: unknown) {
        setErro(userMessage(err, 'Não foi possível reenviar agora. Tente de novo em instantes.'));
      } finally {
        setOcupado(false);
      }
    });
  };

  const criarConta = (e: React.FormEvent) => {
    e.preventDefault();
    return acao(async () => {
      setErro('');
      // Trava já durante a checagem da senha (zxcvbn e senhas vazadas pela
      // rede): um duplo toque aqui mandava dois cadastros.
      setOcupado(true);
      let r: Awaited<ReturnType<typeof checkPassword>>;
      try {
        r = await checkPassword(senha, { email });
      } catch {
        setOcupado(false);
        setErro('Não foi possível conferir a senha agora. Tente de novo.');
        focusField('cad-senha');
        return;
      }
      const novos: ErrosDeCampo = {};
      if (!r.ok) novos.password = r.error ?? 'Senha inválida.';
      if (!lgpd) novos.lgpd = 'Para criar a conta, aceite os termos.';
      setErros(novos);
      if (novos.password || novos.lgpd) {
        setOcupado(false);
        focusField(novos.password ? 'cad-senha' : 'cad-lgpd');
        return;
      }
      try {
        const recaptchaToken = await getRecaptchaToken('register');
        const res = await post('/api/auth/register', {
          email: normalizeEmail(email),
          password: senha,
          token,
          recaptchaToken,
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error);
        rememberLoginTicket(d.ticket);
        setContaNova(true);
        await entrarComSenha(normalizeEmail(email), senha);
      } catch (err: unknown) {
        setOcupado(false);
        const msg = userMessage(err, 'Não foi possível criar a conta. Tente de novo.');
        setErro(
          msg.includes('já está cadastrado')
            ? 'Este e-mail já tem conta. Volte para entrar e use "Esqueci minha senha" se precisar.'
            : msg,
        );
      }
    });
  };

  // Resposta neutra: avança sempre, tenha o e-mail conta ou não.
  async function mandarReset() {
    try {
      const recaptchaToken = await getRecaptchaToken('send_reset');
      await post('/api/auth/send-reset', { email: email.trim().toLowerCase(), recaptchaToken });
    } catch {
      /* mesma resposta */
    }
    setEspera(60);
  }
  const pedirReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    return acao(async () => {
      setOcupado(true);
      await mandarReset();
      setOcupado(false);
      ir('esqueci-enviado');
    });
  };
  const reenviarReset = () => {
    if (fluxo.espera > 0) return;
    return acao(async () => {
      setOcupado(true);
      limparReenvio();
      await mandarReset();
      setOcupado(false);
      avisarReenvio();
    });
  };
  const sairDoEsqueci = () => {
    if (user) router.push(consumeReturnTo() ?? '/');
    else ir(email ? 'senha' : 'email', 'volta');
  };

  const final: Final | null = pronto
    ? { nome: user?.displayName || nome, linha: linhaDaEtiqueta(contaNova, desde) }
    : null;
  const semConta = volta && /^\/(carrinho|checkout)/.test(volta) ? '/carrinho' : null;

  function conteudo(p: Passo) {
    switch (p) {
      case 'email':
        return <PassoEmail motivo={motivo} semConta={semConta} onContinuar={continuarEmail} />;
      case 'senha':
        return (
          <PassoSenha
            senha={senha}
            setSenha={setSenha}
            falhas={falhas}
            onEntrar={entrar}
            onCriarConta={() => ir('nome')}
            onEsqueci={() => ir('esqueci')}
          />
        );
      case 'esperando':
        return (
          <Esperando
            senha={senha}
            onVencido={() =>
              ir('senha', 'volta', {
                msg: 'O link de confirmação venceu. Toque em Entrar para receber outro.',
                campo: '',
              })
            }
            onCancelar={() => ir('senha', 'volta')}
          />
        );
      case 'nome':
        return (
          <PassoNome
            nome={nome}
            setNome={setNome}
            pedirEmail={inicio === 'nome'}
            erros={erros}
            setErros={setErros}
            onAviso={setAviso}
            onEnviar={enviarVerificacao}
            onEntrar={() => ir('email')}
          />
        );
      case 'enviado':
        return (
          <PassoEnviado
            onReenviar={reenviarVerificacao}
            onOutroEmail={() => ir(inicio === 'nome' ? 'nome' : 'email', 'volta')}
          />
        );
      case 'esqueci':
        return (
          <PassoEsqueci
            onEnviar={pedirReset}
            onVoltar={sairDoEsqueci}
            textoVoltar={user ? 'Deixar para depois' : 'Voltar'}
          />
        );
      case 'esqueci-enviado':
        return <PassoEsqueciEnviado onReenviar={reenviarReset} onVoltar={sairDoEsqueci} />;
      case 'criar-senha':
        return (
          <PassoCriarSenha
            senha={senha}
            setSenha={setSenha}
            lgpd={lgpd}
            setLgpd={setLgpd}
            erros={erros}
            setErros={setErros}
            onCriar={criarConta}
          />
        );
    }
  }

  return (
    <FluxoProvider value={fluxo}>
      <Moldura final={final} breve={!contaNova}>
        <p aria-live="polite" className="sr-only">
          {aviso}
        </p>
        <ViewTransition key={final ? 'pronto' : passo} enter="aut-passo" exit="aut-passo" default="none">
          <div className="aut-passo-fallback flex flex-col">
            {final ? (
              <Pronto final={final} contaNova={contaNova} destino={destinoEmPalavras(volta)} onPular={seguir} />
            ) : (
              conteudo(passo)
            )}
          </div>
        </ViewTransition>
      </Moldura>
    </FluxoProvider>
  );
}
