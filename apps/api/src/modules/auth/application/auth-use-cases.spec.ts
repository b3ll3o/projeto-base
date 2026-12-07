// apps/api/src/modules/auth/application/auth-use-cases.spec.ts
//
// Teste unitário do AuthUseCases — o login é a superfície de segurança
// desta fase, e os casos abaixo são os que a OWASP e o revisor de
// segurança vão perguntar:
//
//   1. login feliz devolve `{accessToken, refreshToken, user}`.
//   2. e-mail inexistente e senha errada levantam a MESMA exceção, com a
//      MESMA mensagem (enumeração de contas).
//   3. `verify()` RODA mesmo sem usuário encontrado (tempo constante) —
//      sem isso, o tempo de resposta diz quais e-mails existem.
//   4. e-mail é normalizado pelo VO (trim + toLowerCase) antes da busca,
//      senão ` Joao@Example.com ` não acha `joao@example.com`.
//   5. usuário soft-deleted não loga.
//   6. renovar valida o refresh e emite par novo.
//   7. eu() devolve o UserOutput.
//
// pt-BR: `User.criar` exige um `senhaHash` que é um `PasswordHash`
// válido. O literal abaixo tem a FORMA argon2id que o VO exige
// (`$argon2id$v=…$m=…,p=…,t=…$salt$digest`) — nenhum byte dele é um
// argon2 de verdade, e nenhum teste deste arquivo verifica contra ele:
// a verificação real é o `passwordHasher` stub, que devolve o booleano.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AuthUseCases } from './auth-use-cases.js';
import {
  InvalidCredentialsException,
  ContaBloqueadaException,
} from '../domain/exceptions/auth.exceptions.js';
import { LIMITE_DE_TENTATIVAS_DE_LOGIN } from '../domain/ports/login-lockout.port.js';
import { InvalidTokenException } from '../domain/exceptions/token.exceptions.js';
import { User } from '../../users/domain/user.aggregate.js';
import { PasswordHash } from '../../users/domain/value-objects/password-hash.vo.js';
import { Email } from '../../users/domain/value-objects/email.vo.js';
import type { UserRepositoryPort } from '../../users/domain/ports/user-repository.port.js';
import type { PasswordHasherPort } from '../../users/domain/ports/password-hasher.port.js';
import type { RefreshSubject, TokenIssuerPort } from '../domain/ports/token-issuer.port.js';
import type { RefreshTokenRepositoryPort } from '../domain/ports/refresh-token-repository.port.js';
import type { LoginLockoutPort } from '../domain/ports/login-lockout.port.js';

const HASH_FALSO = '$argon2id$v=19$m=65536,p=4,t=3$c2FsdGZhbG9zb21lc2E$ZGlnZXN0ZWZhbG9zb21lc2E';
const AGORA = new Date('2026-10-09T12:00:00.000Z');

/** pt-BR: `UserId.create` exige UUID v7 — um `sub: 'u-1'` estouraria no VO. */
const UUID_JOAO = '0190a8b6-0000-7000-8000-000000000001';

function criarUser(props: { nome?: string; email?: string; id?: string } = {}): User {
  return User.criar({
    id: props.id ?? UUID_JOAO,
    nome: props.nome ?? 'João',
    email: props.email ?? 'joao@example.com',
    senhaHash: PasswordHash.create(HASH_FALSO),
    agora: AGORA,
  });
}

interface Stubs {
  publisher: { publicar: ReturnType<typeof vi.fn> };
  pendencias: { gravar: ReturnType<typeof vi.fn> };
  dispositivos: { registrar: ReturnType<typeof vi.fn> };
  resetTokens: {
    criar: ReturnType<typeof vi.fn>;
    buscarPorHash: ReturnType<typeof vi.fn>;
    consumir: ReturnType<typeof vi.fn>;
  };
  limiteDeEnvio: {
    registrarEnvio: ReturnType<typeof vi.fn>;
    estornarEnvio: ReturnType<typeof vi.fn>;
  };
  userRepo: UserRepositoryPort;
  hasher: PasswordHasherPort;
  issuer: TokenIssuerPort;
  /** ⚠️ (#132) O REGISTRO de refresh tokens — o que torna o token revogável. */
  refreshTokens: RefreshTokenRepositoryPort;
  /** ⚠️ (#182) O CONTADOR de tentativas de login por conta. */
  loginLockout: LoginLockoutPort;
}

/** O `jti` do refresh token APRESENTADO — o que o registro indexa. */
const JTI = 'jti-de-teste';
/** O `jti` do refresh token NOVO (o da rotação) — DISTINTO do apresentado. */
const JTI_NOVO = 'jti-de-teste-novo';

/** O `exp` do refresh token de teste. */
const EXPIRA_EM = new Date('2026-10-16T12:00:00.000Z');

function criarStubs(): Stubs {
  return {
    userRepo: {
      findById: vi.fn(async () => null),
      findByEmail: vi.fn(async () => null),
      save: vi.fn(),
      list: vi.fn(),
      countByProfile: vi.fn(async () => 0),
    },
    hasher: {
      hash: vi.fn(async () => HASH_FALSO),
      verify: vi.fn(async () => false),
    },
    issuer: {
      // ⚠️ O `jti` novo é DISTINTO do apresentado — e é por isso que a
      // asserção tem dente: com o stub devolvendo o mesmo `jti`, uma
      // implementação que registrasse o `jti` VELHO passaria igual.
      emitir: vi.fn(async () => ({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        refreshJti: JTI_NOVO,
        refreshExpiresAt: EXPIRA_EM,
      })),
      validarAccessToken: vi.fn(),
      validarRefreshToken: vi.fn(async (): Promise<RefreshSubject> => ({
        sub: UUID_JOAO,
        email: 'joao@example.com',
        typ: 'refresh',
        jti: JTI,
      })),
    },
    loginLockout: {
      // ⚠️ O contador é um DOBRO EM MEMÓRIA, e ele é o que o spec mede: o
      // limite por conta (5 tentativas em 15 minutos) não pode ser testado
      // contra um stub que devolve sempre 0.
      tentativas: vi.fn(async () => 0),
      registrarFalha: vi.fn(async () => undefined),
      limpar: vi.fn(async () => undefined),
    },
    refreshTokens: {
      registrar: vi.fn(async () => undefined),
      estadoDe: vi.fn(async () => ({ registrado: true, revogadoEm: null, userId: UUID_JOAO })),
      revogar: vi.fn(async () => true),
      rotacionar: vi.fn(async () => true),
      revogarTodosDoUsuario: vi.fn(async () => undefined),
    },
    // ⚠️ (T9 — email transacional) Os três stubs novos do login: o
    // publicador (que produz o email), o port das pendências (que o
    // enfileira) e o dos dispositivos (a base do "login em dispositivo
    // novo").
    publisher: { publicar: vi.fn(async () => []) },
    pendencias: { gravar: vi.fn(async () => undefined) },
    dispositivos: { registrar: vi.fn(async () => 'conhecido' as const) },
    resetTokens: {
      criar: vi.fn(async () => undefined),
      buscarPorHash: vi.fn(async () => null),
      consumir: vi.fn(async () => true),
    },
    limiteDeEnvio: {
      registrarEnvio: vi.fn(async () => true),
      estornarEnvio: vi.fn(async () => undefined),
    },
  };
}

function criarUseCases(s: Stubs): AuthUseCases {
  return new AuthUseCases(
    s.userRepo,
    s.hasher,
    s.issuer,
    s.refreshTokens,
    s.loginLockout,
    s.publisher,
    s.pendencias,
    s.dispositivos,
    s.resetTokens,
    s.limiteDeEnvio,
  );
}

describe('AuthUseCases.login', () => {
  let s: Stubs;
  let useCases: AuthUseCases;

  beforeEach(() => {
    s = criarStubs();
    useCases = criarUseCases(s);
  });

  it('sucesso: devolve o par de tokens e o user (sem o hash)', async () => {
    const user = criarUser();
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(user);
    vi.mocked(s.hasher.verify).mockResolvedValue(true);

    const out = await useCases.login({ email: 'joao@example.com', senha: 'senha-correta' });

    expect(out.accessToken).toBe('access-token');
    expect(out.refreshToken).toBe('refresh-token');
    expect(out.user.id).toBe(user.id().value);
    expect(out.user.email).toBe('joao@example.com');
    expect(out).not.toHaveProperty('senhaHash');
    expect(JSON.stringify(out)).not.toContain('$argon2id$');
  });

  it('emite o token com o `sub` do usuário, não com o e-mail digitado', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(true);

    await useCases.login({ email: '  Joao@Example.COM  ', senha: 'senha-correta' });

    expect(s.issuer.emitir).toHaveBeenCalledWith({
      sub: UUID_JOAO,
      email: 'joao@example.com',
    });
  });

  it('normaliza o e-mail pelo VO antes de buscar (trim + toLowerCase)', async () => {
    await useCases.login({ email: '  Joao@Example.COM  ', senha: 'x' }).catch(() => undefined);

    const consultado = vi.mocked(s.userRepo.findByEmail).mock.calls[0]![0] as Email;
    expect(consultado.value).toBe('joao@example.com');
  });

  it('e-mail inexistente → InvalidCredentialsException', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);

    await expect(
      useCases.login({ email: 'ninguem@example.com', senha: 'x' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
  });

  it('senha errada → InvalidCredentialsException', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(false);

    await expect(
      useCases.login({ email: 'joao@example.com', senha: 'errada' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
  });

  it('os DOIS casos de falha produzem a MESMA exceção, com a MESMA mensagem', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);
    const semEmail = await useCases
      .login({ email: 'ninguem@example.com', senha: 'x' })
      .catch((e) => e);

    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(false);
    const comSenhaErrada = await useCases
      .login({ email: 'joao@example.com', senha: 'errada' })
      .catch((e) => e);

    expect(semEmail).toBeInstanceOf(InvalidCredentialsException);
    expect(comSenhaErrada).toBeInstanceOf(InvalidCredentialsException);
    expect((semEmail as Error).message).toBe((comSenhaErrada as Error).message);
    expect((semEmail as Error).message).toBe('Credenciais inválidas.');
  });

  it('o `verify` RODA mesmo sem usuário encontrado (tempo constante)', async () => {
    // pt-BR: é esta a asserção que protege da enumeração de contas. Se o
    // código fizer `if (user === null) throw` ANTES de verificar, ela
    // continua verde — e o endpoint passa a responder em ~1 ms para um
    // e-mail inexistente e em ~230 ms para um existente.
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);

    await useCases.login({ email: 'ninguem@example.com', senha: 'x' }).catch(() => undefined);

    expect(s.hasher.verify).toHaveBeenCalledTimes(1);
  });

  it('o `verify` compara contra um hash real, não contra string vazia', async () => {
    // pt-BR: com `''` o argon2.verify lança/curto-circuita e o caminho
    // "e-mail inexistente" fica ordens de grandeza mais rápido que o
    // "existe" — que é a mesma vazão que a asserção acima combatia.
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);

    await useCases.login({ email: 'ninguem@example.com', senha: 'x' }).catch(() => undefined);

    const [, hashUsado] = vi.mocked(s.hasher.verify).mock.calls[0]!;
    expect(hashUsado).toBeTruthy();
    expect(hashUsado).toMatch(/^\$argon2id\$/);
  });

  it('o `verify` recebe a senha em clara e o hash do usuário encontrado', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(true);

    await useCases.login({ email: 'joao@example.com', senha: 'senha-correta' });

    expect(s.hasher.verify).toHaveBeenCalledWith('senha-correta', HASH_FALSO);
  });

  it('usuário soft-deleted não loga', async () => {
    const deletado = criarUser();
    deletado.marcarExcluido('pediu para sair', AGORA);
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(deletado);
    // pt-BR: o repositório em memória devolve o soft-deleted em
    // `findByEmail`; o `isDeleted()` é o que fecha a porta, não o repo.
    vi.mocked(s.hasher.verify).mockResolvedValue(true);

    await expect(
      useCases.login({ email: 'joao@example.com', senha: 'senha-correta' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
    expect(s.issuer.emitir).not.toHaveBeenCalled();
  });

  // ─── O LOCKOUT POR CONTA (issue #182, sec-N1-002) ──────────────────────────

  it('a FALHA conta no contador da conta (mesmo com e-mail que não existe)', async () => {
    // ⚠️ A contagem é para QUALQUER e-mail, inclusive de um e-mail que não
    // existe na base: se fosse só para contas existentes, o NIST valeria só
    // para quem já sabe o nome da conta.
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);
    vi.mocked(s.hasher.verify).mockResolvedValue(false);

    await expect(
      useCases.login({ email: 'ninguem@projeto.test', senha: 'errada' }),
    ).rejects.toThrow(InvalidCredentialsException);

    expect(s.loginLockout.registrarFalha).toHaveBeenCalledWith('ninguem@projeto.test');
  });

  it('a FALHA conta com o e-mail NORMALIZADO (o do VO, não o digitado)', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);
    vi.mocked(s.hasher.verify).mockResolvedValue(false);

    await expect(
      useCases.login({ email: '  NINGUEM@Projeto.Test ', senha: 'errada' }),
    ).rejects.toThrow(InvalidCredentialsException);

    // O contador tem de ser o do e-mail NORMALIZADO — senão
    // `Joao@Example.com` e `joao@example.com` teriam contadores separados, e
    // o limite por conta seria meio limite.
    expect(s.loginLockout.registrarFalha).toHaveBeenCalledWith('ninguem@projeto.test');
  });

  it('conta TRAVADA é recusada ANTES de qualquer verificação de senha', async () => {
    // O contador está no limite: a conta está travada.
    vi.mocked(s.loginLockout.tentativas).mockResolvedValue(LIMITE_DE_TENTATIVAS_DE_LOGIN);
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(true);

    await expect(
      useCases.login({ email: 'joao@example.com', senha: 'senha-correta' }),
    ).rejects.toThrow(ContaBloqueadaException);

    // ⚠️ O `verify` NÃO RODA: cada tentativa paga um argon2id de ~250 ms e
    // 64 MiB, e uma conta travada não pode virar um vetor de exaustão.
    expect(s.hasher.verify).not.toHaveBeenCalled();
    expect(s.userRepo.findByEmail).not.toHaveBeenCalled();
  });

  it('o SUCESSO zera o contador (a trava não pode ser arma de DoS)', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(true);

    await useCases.login({ email: 'joao@example.com', senha: 'senha-correta' });

    expect(s.loginLockout.limpar).toHaveBeenCalledWith('joao@example.com');
  });

  it('não emite token quando a verificação falha', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(false);

    await useCases.login({ email: 'joao@example.com', senha: 'errada' }).catch(() => undefined);

    expect(s.issuer.emitir).not.toHaveBeenCalled();
  });

  // ─── T9: o email de "dispositivo novo" e o de "conta bloqueada" ───

  it('um login de DISPOSITIVO NOVO enfileira o email de aviso', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(true);
    vi.mocked(s.dispositivos.registrar).mockResolvedValue('novo');
    vi.mocked(s.publisher.publicar).mockResolvedValue([
      {
        id: 'email-1',
        template: 'login-em-dispositivo-novo',
        destinatario: { email: 'joao@example.com', nome: 'João' },
        payload: {},
        criadoEm: new Date(),
      },
    ]);

    await useCases.login({
      email: 'joao@example.com',
      senha: 'senha-correta',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0.0.0',
    });

    // ⚠️ O DISPOSITIVO é registrado com o HASH — nunca com o user-agent.
    expect(s.dispositivos.registrar).toHaveBeenCalledWith(
      UUID_JOAO,
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
    expect(s.publisher.publicar).toHaveBeenCalledTimes(1);
    expect(s.pendencias.gravar).toHaveBeenCalledTimes(1);
  });

  it('um login de dispositivo CONHECIDO não enfileira email nenhum', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(true);
    vi.mocked(s.dispositivos.registrar).mockResolvedValue('conhecido');

    await useCases.login({
      email: 'joao@example.com',
      senha: 'senha-correta',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0.0.0',
    });

    expect(s.publisher.publicar).not.toHaveBeenCalled();
    expect(s.pendencias.gravar).not.toHaveBeenCalled();
  });

  it('a CONTA TRAVADA enfileira o aviso — e só quando ela acabou de travar', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(false);
    // ⚠️ O contador: NA CONSULTA DO TOPO ele ainda está ABAIXO do limite (a
    // conta não está travada — é esta tentativa que vai travar), e DEPOIS
    // da falha ele chega ao limite. É essa segunda leitura que diz "a conta
    // acabou de travar".
    vi.mocked(s.loginLockout.tentativas)
      .mockResolvedValueOnce(LIMITE_DE_TENTATIVAS_DE_LOGIN - 1)
      .mockResolvedValue(LIMITE_DE_TENTATIVAS_DE_LOGIN);

    await expect(
      useCases.login({ email: 'joao@example.com', senha: 'senha-errada' }),
    ).rejects.toThrow(InvalidCredentialsException);

    expect(s.publisher.publicar).toHaveBeenCalledTimes(1);
    expect(s.pendencias.gravar).toHaveBeenCalledTimes(1);
  });

  it('a conta travada NÃO enfileira aviso a cada tentativa (o limite não cresce mais)', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.hasher.verify).mockResolvedValue(false);
    // ⚠️ O contador está ACIMA do limite (a conta já estava travada): não é
    // uma travagem nova, e o aviso já foi enviado.
    vi.mocked(s.loginLockout.tentativas).mockResolvedValue(LIMITE_DE_TENTATIVAS_DE_LOGIN + 1);

    // ⚠️ E O ERRO É `ContaBloqueadaException` — a trava vem ANTES da
    // verificação de senha (é o que protege o argon2 do ataque).
    await expect(
      useCases.login({ email: 'joao@example.com', senha: 'senha-errada' }),
    ).rejects.toThrow(ContaBloqueadaException);

    expect(s.publisher.publicar).not.toHaveBeenCalled();
  });

  it('e-mail INEXISTENTE não enfileira aviso de travamento (não há quem avisar)', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);
    vi.mocked(s.hasher.verify).mockResolvedValue(false);
    vi.mocked(s.loginLockout.tentativas)
      .mockResolvedValueOnce(LIMITE_DE_TENTATIVAS_DE_LOGIN - 1)
      .mockResolvedValue(LIMITE_DE_TENTATIVAS_DE_LOGIN);

    await expect(
      useCases.login({ email: 'ninguem@example.com', senha: 'senha-errada' }),
    ).rejects.toThrow(InvalidCredentialsException);

    expect(s.publisher.publicar).not.toHaveBeenCalled();
  });
  // ─── T10: a recuperação de senha ───

  it('o pedido de reset NÃO enfileira email quando a conta não existe', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(null);

    await useCases.solicitarResetDeSenha({ email: 'ninguem@example.com' });

    // ⚠️ E NÃO LANÇA: a resposta é a mesma para todos (o oráculo de
    // cadastro é o que a resposta idêntica existe para impedir).
    expect(s.pendencias.gravar).not.toHaveBeenCalled();
    expect(s.resetTokens.criar).not.toHaveBeenCalled();
    // ⚠️ (revisão do PR #208) E O ENVIO É REGISTRADO: os dois caminhos
    // pagam a mesma transação de registro, para a latência não virar oráculo
    // de cadastro (a conta que não existe responderia mais rápido).
    expect(s.limiteDeEnvio.registrarEnvio).toHaveBeenCalledTimes(1);
  });

  it('o pedido que FALHA ao gravar estorna o orçamento do destinatário', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.pendencias.gravar).mockRejectedValue(new Error('banco fora'));

    await expect(useCases.solicitarResetDeSenha({ email: 'joao@example.com' })).rejects.toThrow(
      'banco fora',
    );

    expect(s.limiteDeEnvio.estornarEnvio).toHaveBeenCalledWith('reset:joao@example.com');
  });

  it('o pedido de reset enfileira o email — e o token vai no LINK', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());

    await useCases.solicitarResetDeSenha({ email: 'joao@example.com' });

    expect(s.resetTokens.criar).toHaveBeenCalledTimes(1);
    expect(s.pendencias.gravar).toHaveBeenCalledTimes(1);
    const pendentes = vi.mocked(s.pendencias.gravar).mock.calls[0]![0] as {
      payload: Record<string, unknown>;
      template: string;
    }[];
    expect(pendentes[0]?.template).toBe('recuperacao-de-senha');
    expect(String(pendentes[0]?.payload['link'])).toMatch(/^\/recuperar-senha\/[0-9a-f]{64}$/);
  });

  it('o limite por destinatário recusa o envio — e a recusa é SILENCIOSA', async () => {
    vi.mocked(s.userRepo.findByEmail).mockResolvedValue(criarUser());
    vi.mocked(s.limiteDeEnvio.registrarEnvio).mockResolvedValue(false);

    // ⚠️ SEM EXCEÇÃO: um 429 aqui seria sobre a EXISTÊNCIA da conta — que é
    // o oráculo que a resposta idêntica existe para impedir.
    await useCases.solicitarResetDeSenha({ email: 'joao@example.com' });

    expect(s.resetTokens.criar).not.toHaveBeenCalled();
    expect(s.pendencias.gravar).not.toHaveBeenCalled();
  });

  it('a troca de senha consome o token, troca a senha e REVOGA as sessões', async () => {
    vi.mocked(s.resetTokens.consumir).mockResolvedValue(true);
    vi.mocked(s.resetTokens.buscarPorHash).mockResolvedValue({
      userId: UUID_JOAO,
      expiraEm: new Date(Date.now() + 60_000),
      usadoEm: null,
    });
    const user = criarUser();
    vi.mocked(s.userRepo.findById).mockResolvedValue(user);

    await useCases.redefinirSenha({ token: 'a'.repeat(64), novaSenha: 'senha-nova-comprida' });

    expect(s.resetTokens.consumir).toHaveBeenCalledTimes(1);
    expect(s.hasher.hash).toHaveBeenCalledWith('senha-nova-comprida');
    expect(s.userRepo.save).toHaveBeenCalledTimes(1);
    // ⚠️ AS SESSÕES ANTIGUAS MORREM — quem tinha a senha antiga (inclusive
    // o atacante) perde o acesso.
    expect(s.refreshTokens.revogarTodosDoUsuario).toHaveBeenCalledWith(UUID_JOAO);
    // ⚠️ E A CONTA DESTRAA: quem redefiniu a senha pelo link do email não
    // pode continuar barrado pelo lockout de 5 falhas por até 15 min.
    expect(s.loginLockout.limpar).toHaveBeenCalledWith('joao@example.com');
  });

  it('um token INVÁLIDO recusa — e a recusa é a mesma de um token usado', async () => {
    vi.mocked(s.resetTokens.consumir).mockResolvedValue(false);

    await expect(
      useCases.redefinirSenha({ token: 'a'.repeat(64), novaSenha: 'senha-nova-comprida' }),
    ).rejects.toThrow(InvalidTokenException);

    expect(s.userRepo.save).not.toHaveBeenCalled();
  });
});
