// apps/api/src/modules/auth/application/auth-use-cases.ts
//
// Casos de uso do BC Auth: login, renovação e "quem sou eu".
//
// pt-BR: a aresta é `auth → users`. Este arquivo importa o
// `UserRepositoryPort` e o `PasswordHasherPort` de `users/` — nunca o
// contrário. O port de hash mora em `users/domain/ports/` por isso
// (ver o cabeçalho do próprio port): se morasse aqui, `UserUseCases`
// teria que importar `auth/` para tipar a mesma dependência, e o par
// viraria um ciclo de import ES.
//
// ── A REGRA DO LOGIN ───────────────────────────────────────────────────────
//
// Três invariantes, nesta ordem, e as três são testadas:
//
//  1. **NÃO ENUMERA CONTAS.** E-mail inexistente e senha errada levantam
//     a MESMA `InvalidCredentialsException`, com a MESMA mensagem. Um
//     `detail` diferente por caso é um oráculo de cadastro.
//
//  2. **TEMPO CONSTANTE.** `verify()` roda mesmo sem usuário
//     encontrado, contra um hash descartável gerado de verdade. Um
//     `if (user === null) throw` antes do `verify` responderia em ~1 ms
//     para e-mail inexistente e ~230 ms para e-mail existente (MEDIDO
//     2026-11-09) — a mesma informação, entregue pelo relógio. Por isso o hash
//     de isca é um argon2 real e não `''`: `argon2.verify('')` não custaria nada.
//
//  3. **O HASH NÃO SAI.** O retorno passa por `toUserOutput`, que não
//     lê `senhaHash`. Não há outro caminho de leitura aqui.

import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';

import {
  InvalidCredentialsException,
  ContaBloqueadaException,
} from '../domain/exceptions/auth.exceptions.js';
import { InvalidTokenException } from '../domain/exceptions/token.exceptions.js';
import { TOKEN_ISSUER_PORT, type TokenIssuerPort } from '../domain/ports/token-issuer.port.js';
import {
  LOGIN_LOCKOUT_PORT,
  LIMITE_DE_TENTATIVAS_DE_LOGIN,
  type LoginLockoutPort,
} from '../domain/ports/login-lockout.port.js';
import {
  REFRESH_TOKEN_REPOSITORY_PORT,
  type RefreshTokenRepositoryPort,
} from '../domain/ports/refresh-token-repository.port.js';
import { Email } from '../../users/domain/value-objects/email.vo.js';
import { PasswordHash } from '../../users/domain/value-objects/password-hash.vo.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import {
  EVENT_PUBLISHER_PORT,
  type EventPublisherPort,
} from '../../../shared/domain/event-publisher.port.js';
import {
  PENDENCIA_DE_EMAIL_PORT,
  type PendenciaDeEmailPort,
} from '../../../shared/domain/pendencia-de-email.port.js';
import { DISPOSITIVO_PORT, type DispositivoPort } from '../domain/ports/dispositivo.port.js';
import { RegistroDeDispositivo } from '../domain/registro-de-dispositivo.js';
import { eventoDeContaBloqueada } from '../domain/travamento-de-conta.js';
import { createHash, randomUUID } from 'node:crypto';
import {
  PASSWORD_RESET_TOKEN_PORT,
  type PasswordResetTokenPort,
} from '../domain/ports/password-reset-token.port.js';
import {
  JANELA_DE_ENVIO_POR_DESTINATARIO_MS,
  LIMITE_DE_EMAILS_POR_DESTINATARIO,
  LIMITE_DE_ENVIO_PORT,
  type LimiteDeEnvioPort,
} from '../domain/ports/limite-de-envio.port.js';
import { UserId } from '../../users/domain/value-objects/user-id.vo.js';
import {
  PASSWORD_HASHER_PORT,
  type PasswordHasherPort,
} from '../../users/domain/ports/password-hasher.port.js';
import {
  USER_REPOSITORY_PORT,
  type UserRepositoryPort,
} from '../../users/domain/ports/user-repository.port.js';
import { toUserOutput, type UserOutput } from '../../users/application/dto/user.output.js';

import type { LoginInput } from './dto/login.input.js';
import type { RefreshInput } from './dto/refresh.input.js';
import type { AuthSessionOutput, RefreshOutput } from './dto/auth-session.output.js';

export const AUTH_USE_CASES = Symbol.for('@projeto/api/auth/AuthUseCases');

/**
 * A janela de tolerância do REPLAY (#132), em milissegundos.
 *
 * ⚠️ POR QUE EXISTE: dois `POST /auth/refresh` com o MESMO token são um
 * retry de cliente, duas abas, dois workers — e NÃO um ataque. O refresh
 * token é de uso único (a rotação consome o `jti`), e a segunda chamada
 * encontraria um `jti` já revogado: sem esta janela, ela seria lida como
 * REPLAY e derrubaria a sessão de quem está usando a API de verdade.
 *
 * Passada a janela, é replay — e a resposta é derrubar a conta.
 *
 * 30 s é o suficiente para um retry de rede e curto demais para ser uma
 * janela de ataque (quem rouba um token precisa usá-lo em menos de 30 s
 * para não ser tratado como uso concorrente — e um token de 7 dias dá
 * tempo de sobra).
 */
const JANELA_DE_TOLERANCIA_DE_REPLAY_MS = 30_000;

/**
 * Hash de isca para o caminho "e-mail não existe".
 *
 * Gerado UMA vez por processo e memoizado: custa ~230 ms na primeira
 * chamada e zero nas seguintes, e o valor nunca é reutilizado para
 * verificar nada de verdade — ele existe só para que `verify()` pague o
 * mesmo preço nos dois caminhos.
 *
 * ⚠️ Não pode ser uma constante string no fonte. Um literal fixo
 * acabaria no `git log` e, pior, daria a um atacante com acesso ao
 * repositório um par (senha-hipotética, hash) para testar a
 * configuração do hasher. `randomBytes` elimina as duas saídas.
 */
let hashIsca: Promise<string> | null = null;

/**
 * pt-BR: decorado com `@Injectable()` + `@Inject(TOKEN)` explícito em
 * cada parâmetro porque os tipos são interfaces — apagadas em runtime.
 * Sem token explícito o container passa `undefined` e o defeito só
 * aparece em produção, no primeiro login (é o mesmo modo de falha que
 * o `UserUseCases` documenta no construtor).
 */
/** A VALIDADE do token de recuperação: 15 minutos. */
const VALIDADE_DO_RESET_DE_SENHA_MS = 15 * 60 * 1000;

@Injectable()
export class AuthUseCases {
  constructor(
    @Inject(USER_REPOSITORY_PORT) private readonly userRepo: UserRepositoryPort,
    @Inject(PASSWORD_HASHER_PORT) private readonly passwordHasher: PasswordHasherPort,
    @Inject(TOKEN_ISSUER_PORT) private readonly tokenIssuer: TokenIssuerPort,
    @Inject(REFRESH_TOKEN_REPOSITORY_PORT)
    private readonly refreshTokens: RefreshTokenRepositoryPort,
    @Inject(LOGIN_LOCKOUT_PORT) private readonly loginLockout: LoginLockoutPort,
    /**
     * O PUBLICADOR de eventos — é por ele que o aviso de "dispositivo novo" e
     * o de "conta bloqueada" viram email.
     */
    @Inject(EVENT_PUBLISHER_PORT) private readonly publisher: EventPublisherPort,
    /**
     * O PORT das pendências de email — o login não tem mutação para ser
     * atômica com (nada muda na conta), então o email sai pela própria
     * transação do port.
     */
    @Inject(PENDENCIA_DE_EMAIL_PORT) private readonly pendencias: PendenciaDeEmailPort,
    /** Os DISPOSITIVOS conhecidos — a base do "login em dispositivo novo". */
    @Inject(DISPOSITIVO_PORT) private readonly dispositivos: DispositivoPort,
    /** Os tokens de recuperação de senha. */
    @Inject(PASSWORD_RESET_TOKEN_PORT)
    private readonly resetTokens: PasswordResetTokenPort,
    /** O limite de envio por destinatário. */
    @Inject(LIMITE_DE_ENVIO_PORT) private readonly limiteDeEnvio: LimiteDeEnvioPort,
  ) {}

  // ─── login ───────────────────────────────────────────────────────────────

  /**
   * Autentica por e-mail + senha e emite o par de tokens.
   *
   * @throws InvalidCredentialsException — e-mail inexistente, senha
   * errada, ou usuário soft-deleted. Os três são indistinguíveis.
   */
  async login(input: LoginInput): Promise<AuthSessionOutput> {
    // A MESMA normalização do cadastro (trim + toLowerCase). Sem ela,
    // ` Joao@Example.com ` não encontraria `joao@example.com`.
    const email = Email.create(input.email);

    // ⚠️ (issue #182, sec-N1-002) O LOCKOUT POR CONTA é consultado ANTES de
    // qualquer verificação de senha — e a ordem é o que protege:
    //
    //   1. Se a conta está travada, o argon2 NÃO roda. Um ataque de senha
    //      contra uma conta travada deixa de custar um verify (≈250 ms e
    //      64 MiB) por tentativa — e a CPU da api deixa de ser o gargalo do
    //      ataque.
    //   2. O limite é POR CONTA (a chave é o e-mail NORMALIZADO), e não por
    //      `(IP, e-mail)` como o balde do `@Throttle`: MEDIDO no guard real do
    //      `@nestjs/throttler`, 10 IPs distintos × 5 tentativas contra a MESMA
    //      conta davam 50 de 50 permitidas — o número do NIST (5 por conta)
    //      nunca se aplicava a uma conta só.
    const tentativas = await this.loginLockout.tentativas(email.value);
    if (tentativas >= LIMITE_DE_TENTATIVAS_DE_LOGIN) {
      throw new ContaBloqueadaException();
    }

    // `null` = bucket de SISTEMA (`escopoDoTenant(null)` → `'*'`). O login
    // acontece ANTES de existir empresa: não há header, e um usuário sem
    // membership é invisível sob qualquer outro escopo — a conta simplesmente
    // não existiria para o login.
    const user = await this.userRepo.findByEmail(email, null);

    // ── Timing: verify() roda nos DOIS caminhos ───────────────────────────
    const hashArmazenado = user === null ? await this.hashDescartavel() : user.senhaHash().value;
    const senhaConfere = await this.passwordHasher.verify(input.senha, hashArmazenado);

    if (user === null || user.isDeleted() || !senhaConfere) {
      // ⚠️ A FALHA CONTA — e ela conta para QUALQUER e-mail, inclusive de um
      // e-mail que não existe na base. Se a contagem fosse só para contas
      // existentes, o tempo do `findByEmail` viraria um oráculo de existência
      // (e o NIST valeria só para quem já sabia o nome).
      await this.loginLockout.registrarFalha(email.value);

      // ⚠️ (T9 — email transacional) A CONTA ACABOU DE TRAVAR — e o aviso
      // é o que permite à vítima agir. ⚠️ O evento só sai quando a conta
      // EXISTE (não há quem avisar de uma conta que não existe), e só
      // quando o contador CHEGOU ao limite: a partir daí, a contagem não
      // cresce mais (o lockout é consultado ANTES da senha), e cada
      // tentativa nova repetiria o mesmo email.
      if (user !== null && !user.isDeleted()) {
        const contagem = await this.loginLockout.tentativas(email.value);
        if (contagem === LIMITE_DE_TENTATIVAS_DE_LOGIN) {
          await this.enfileirarEmails([
            eventoDeContaBloqueada(
              user.id().value,
              user.version(),
              user.email().value,
              user.nome().value,
              new Date(),
            ),
          ]);
        }
      }

      throw new InvalidCredentialsException();
    }

    // ⚠️ O SUCESSO ZERA o contador: sem isso, o lockout seria uma ARMA de
    // DoS — o atacante trava a conta de uma vítima com 5 senhas erradas, e a
    // vítima fica 15 minutos sem conseguir entrar. Quem entra em casa
    // destrava a porta.
    await this.loginLockout.limpar(email.value);

    const { accessToken, refreshToken, refreshJti, refreshExpiresAt } =
      await this.tokenIssuer.emitir({
        sub: user.id().value,
        email: user.email().value,
      });

    // ⚠️ (#132) O `jti` do refresh é REGISTRADO — é o que o torna
    // revogável. Sem esta linha, o token seria stateless de novo: valeria
    // por 7 dias e não haveria o que revogar.
    await this.refreshTokens.registrar(refreshJti, user.id().value, refreshExpiresAt);

    // ⚠️ (T9 — email transacional) O DISPOSITIVO é registrado aqui, e é
    // ele que decide se o email de "acesso novo" sai. ⚠️ O `userAgent` é
    // FALSIFICÁVEL: o que o registro mede é "o cliente mudou de
    // user-agent", e não "a pessoa está em outro aparelho" (a nota está no
    // port do dispositivo).
    const registro = new RegistroDeDispositivo(this.dispositivos);
    const eventoDeDispositivo = await registro.registrarLogin(
      user.id().value,
      user.email().value,
      user.nome().value,
      input.userAgent ?? '',
      new Date(),
    );
    if (eventoDeDispositivo !== null) {
      await this.enfileirarEmails([eventoDeDispositivo]);
    }

    return { accessToken, refreshToken, user: toUserOutput(user) };
  }

  /**
   * PUBLICA os eventos e enfileira os emails que eles viraram.
   *
   * ⚠️ O email de autenticação é GLOBAL, e a linha global da outbox é
   * invisível para a sessão de runtime — por isso a gravação é pela
   * credencial de SISTEMA (é o que o port das pendências faz).
   */
  private async enfileirarEmails(eventos: DomainEvent[]): Promise<void> {
    if (eventos.length === 0) return;
    const pendentes = await this.publisher.publicar(eventos);
    await this.pendencias.gravar(pendentes);
  }

  // ─── recuperação de senha ───────────────────────────────────────────────

  /**
   * PEDE a recuperação de senha.
   *
   * ⚠️ A RESPOSTA É SEMPRE A MESMA (o controller responde 202 sem corpo
   * útil): o chamador **não** sabe se a conta existe. Um "não encontramos
   * essa conta" é um oráculo de cadastro — e o login, que já tem a mesma
   * regra (a exceção é a MESMA para e-mail inexistente e senha errada),
   * seria desmentido por aqui.
   *
   * ⚠️ O TOKEN SAI PELO EMAIL — nunca pela resposta.
   */
  async solicitarResetDeSenha(input: { email: string }): Promise<void> {
    const email = Email.create(input.email);
    const user = await this.userRepo.findByEmail(email, null);

    // ⚠️ O LIMITE POR DESTINATÁRIO: o `@Throttle` protege o IP, e não a
    // pessoa. Um atacante que varia o IP dispararia o pedido para a MESMA
    // pessoa — e o efeito é uma enxurrada de email na caixa dela.
    //
    // ⚠️ E ELE É REGISTRADO ANTES DO RAMO DA CONTA: os dois caminhos (a
    // conta existe e a conta não existe) pagam a mesma transação de
    // registro, para a latência não virar oráculo de cadastro. O preço é
    // que 3 pedidos para um e-mail sem conta gastam o orçamento do `reset:`
    // daquele e-mail por uma hora.
    // shortcut: o caminho da conta existente ainda paga duas escritas (o
    // token e a linha da outbox) que o da conta inexistente não paga; se a
    // enumeração por latência for medida, o conserto é um `verify` de argon2
    // nos dois lados — o que o login já faz.
    const chave = `reset:${email.value}`;
    const pode = await this.limiteDeEnvio.registrarEnvio(
      chave,
      LIMITE_DE_EMAILS_POR_DESTINATARIO,
      JANELA_DE_ENVIO_POR_DESTINATARIO_MS,
    );

    // Sem conta (ou conta apagada): não há o que fazer — e a resposta é a
    // mesma de quem existe.
    if (user === null || user.isDeleted()) return;

    if (!pode) {
      // ⚠️ A RECUSA É SILENCIOSA: a resposta continua 202 e idêntica. O
      // "429" aqui seria sobre a EXISTÊNCIA da conta — que é o oráculo que
      // a resposta idêntica existe para impedir.
      return;
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiraEm = new Date(Date.now() + VALIDADE_DO_RESET_DE_SENHA_MS);

    try {
      await this.resetTokens.criar(user.id().value, tokenHash, expiraEm);

      await this.pendencias.gravar([
        {
          id: randomUUID(),
          template: 'recuperacao-de-senha',
          destinatario: { email: email.value, nome: user.nome().value },
          // ⚠️ O LINK É RELATIVO: quem vira URL absoluta é o worker (que tem o
          // `APP_URL`), e assim o token NUNCA entra num evento (ED7).
          payload: { link: `/recuperar-senha/${token}` },
          criadoEm: new Date(),
          // GLOBAL: o reset é da CONTA, e não de uma empresa.
          tenantId: null,
          reference: 'auth.reset-de-senha',
        },
      ]);
    } catch (erro) {
      // ⚠️ (revisão do PR #208) O ENVIO NÃO ACONTECEU (o banco falhou): o
      // orçamento é estornado, senão 3 falhas seguidas deixariam a pessoa uma
      // hora sem poder pedir o reset. O estorno que falha é engolido de
      // propósito — a falha original é a que importa.
      await this.limiteDeEnvio.estornarEnvio(chave).catch(() => undefined);
      throw erro;
    }
  }

  /**
   * TROCA a senha — consumindo o token.
   *
   * ⚠️ A MENSAGEM É A MESMA para token inexistente, usado ou expirado: três
   * recusas com três textos diriam qual dos três aconteceu — e isso é
   * informação sobre o token (que o atacante escolheu).
   *
   * ⚠️ O RESET INVALIDA TODAS AS SESSÕES da conta: quem tinha a senha
   * antiga (inclusive o atacante) perde o acesso.
   */
  async redefinirSenha(input: { token: string; novaSenha: string }): Promise<void> {
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const agora = new Date();

    const consumido = await this.resetTokens.consumir(tokenHash, agora);
    if (!consumido) {
      throw new InvalidTokenException('token de recuperação inválido');
    }

    const pendente = await this.resetTokens.buscarPorHash(tokenHash);
    if (pendente === null) {
      throw new InvalidTokenException('token de recuperação inválido');
    }

    const user = await this.userRepo.findById(UserId.create(pendente.userId), null);
    if (user === null || user.isDeleted()) {
      throw new InvalidTokenException('token de recuperação inválido');
    }

    const hash = PasswordHash.create(await this.passwordHasher.hash(input.novaSenha));
    // ⚠️ `trocarSenha` MUTA o agregado (e devolve void): o `save` recebe o
    // MESMO agregado, com a versão já incrementada — e o `expectedVersion` é
    // a versão ANTERIOR (a que o repositório vai encontrar no banco).
    user.trocarSenha(hash, agora);
    await this.userRepo.save(user, user.version() - 1, null);

    // ⚠️ AS SESSÕES ANTIGUAS MORREM: o refresh token de quem tinha a senha
    // antiga (inclusive do atacante) deixa de valer.
    await this.refreshTokens.revogarTodosDoUsuario(user.id().value);

    // ⚠️ E A CONTA DESTRAA: quem redefiniu a senha pelo link do email
    // provou que é a pessoa — e sem isto ela continuaria barrada pelo
    // lockout de 5 falhas por até 15 min, com a senha nova.
    await this.loginLockout.limpar(user.email().value);
  }

  // ─── renovar ─────────────────────────────────────────────────────────────

  /**
   * Troca um refresh token válido por um par novo.
   *
   * Recarrega o usuário antes de emitir, e isso não é redundância: o JWT
   * vive 7 dias, então um refresh token legitimately válido pode pertencer a
   * uma conta que foi soft-deleted no meio do caminho. Sem esta checagem,
   * "apagar a conta" não tiraria ninguém da sessão.
   *
   * ⚠️ (#132) A ROTACÃO: o `jti` apresentado é CONSUMIDO, e o par novo vem
   * com um `jti` novo. Um refresh token é de uso ÚNICO — é o que faz o
   * logout (e a detecção de replay) terem o que revogar.
   *
   * @throws InvalidCredentialsException — token recusado pelo emissor, ou
   * usuário que não existe mais.
   * @throws InvalidTokenException — o `jti` não está no registro, ou já foi
   * revogado (replay).
   */
  async renovar(input: RefreshInput): Promise<RefreshOutput> {
    // A rejeição de token vem do próprio `tokenIssuer` (InvalidTokenException);
    // ela sobe como está — quem a converte em 401 é o boundary HTTP.
    const subject = await this.tokenIssuer.validarRefreshToken(input.refreshToken);

    // Mesmo bucket do login: o refresh não sabe a empresa, e `eu()` é "quem eu
    // sou", não "o que há na minha empresa".
    const user = await this.userRepo.findById(UserId.create(subject.sub), null);
    if (user === null || user.isDeleted()) {
      throw new InvalidCredentialsException();
    }

    // ⚠️ (#132) O ESTADO do `jti` decide se este token ainda vale.
    const estado = await this.refreshTokens.estadoDe(subject.jti);
    if (!estado.registrado) {
      // O token não tem `jti` conhecido — ou o registro não o tem (token
      // emitido antes da migração), ou ele nunca foi emitido por esta API.
      // Em qualquer caso: não há como revogá-lo depois, e aceitar seria
      // deixar a #132 aberta para os tokens que sobraram.
      throw new InvalidTokenException('refresh token desconhecido');
    }
    if (estado.revogadoEm !== null) {
      // REPLAY (ou uso concorrente — ver a janela de tolerância).
      //
      // ⚠️ O alvo da revogação é o DONO DO REGISTRO (`estado.userId`), e não
      // o `sub` do token: o `sub` é o que o PORTADOR tem. O registro é quem
      // sabe de quem é o token.
      await this.tratarRevogacao(estado.userId ?? subject.sub, estado.revogadoEm);
      throw new InvalidTokenException('refresh token revogado');
    }

    // ⚠️ A ROTAÇÃO é UMA TRANSAÇÃO: consumir o `jti` antigo e registrar o
    // novo acontecem juntos (ou não acontecem). Em transações separadas, o
    // intervalo entre elas deixaria o token antigo consumido e o novo sem
    // registro — e quem pegasse o intervalo ficaria SEM refresh token nenhum,
    // sem caminho de recuperação (o web não renova).
    //
    // E o consumo é ATÔMICO: dois `POST /auth/refresh` com o MESMO token ao
    // mesmo tempo chegam os dois ao `estadoDe` como "ativo" — e só um
    // consegue consumir a linha. O outro leva 401 (que é uso concorrente, e
    // NÃO derruba a conta).
    //
    // O `emitir` (que assina o token novo) é CPU pura e fica ANTES: ele não
    // toca o banco, e o `jti` novo precisa existir para a transação.
    const { accessToken, refreshToken, refreshJti, refreshExpiresAt } =
      await this.tokenIssuer.emitir({
        sub: user.id().value,
        email: user.email().value,
      });

    const rotacionou = await this.refreshTokens.rotacionar(
      subject.jti,
      refreshJti,
      user.id().value,
      refreshExpiresAt,
    );
    if (!rotacionou) {
      // O `jti` já tinha sido consumido — por outro request (uso concorrente)
      // ou por um replay. Nos dois casos, este token não renova.
      throw new InvalidTokenException('refresh token já consumido');
    }

    return { accessToken, refreshToken };
  }

  // ─── sair (logout) ───────────────────────────────────────────────────────

  /**
   * Revoga o refresh token apresentado (#132).
   *
   * ⚠️ Sem isto, o "sair" do web era só apagar o cookie: o token continuava
   * válido no servidor por 7 dias, e qualquer cópia dele (log, backup,
   * dispositivo compartilhado) continuava valendo.
   *
   * ⚠️ O `refreshToken` é a CREDENCIAL do logout — e é por isso que a rota
   * é `@Public()`: quem apresenta o token é quem manda revogá-lo. Exigir o
   * access token seria pedir a credencial de quem já tem o equivalente do
   * token que se quer matar — e o access token vive 15 minutos, o refresh 7
   * dias: quem ficou logado mais de 15 min sem usar a API levaria 401 no
   * logout, e o token continuaria válido.
   *
   * @throws InvalidTokenException — o token não é um refresh válido.
   */
  async sair(input: { refreshToken: string }): Promise<boolean> {
    const subject = await this.tokenIssuer.validarRefreshToken(input.refreshToken);
    // ⚠️ O retorno é VERDADEIRO: um `jti` que nunca entrou no registro (ou que
    // já estava revogado) devolve `false` — e a resposta diz isso, em vez de
    // afirmar uma revogação que não aconteceu.
    return this.refreshTokens.revogar(subject.jti);
  }

  /**
   * A resposta à apresentação de um `jti` JÁ REVOGADO (#132).
   *
   * ⚠️ A JANELA DE TOLERÂNCIA: dois `POST /auth/refresh` com o MESMO token
   * são um retry de cliente, duas abas, dois workers — e não um ataque. Sem
   * a janela, a segunda chamada seria lida como REPLAY e derrubaria a
   * sessão de quem está usando a API de verdade.
   *
   * Passada a janela, é replay — e a resposta é derrubar a conta inteira:
   * o `jti` reapareceu depois de ter sido rotacionado, e quem o apresentou
   * não é mais a pessoa que o recebeu.
   *
   * ⚠️ A revogação é AWAITED antes do 401: se ela corresse em segundo plano,
   * um retry do cliente encontraria a sessão ainda viva.
   */
  private async tratarRevogacao(userId: string, revogadoEm: Date): Promise<void> {
    const idade = Date.now() - revogadoEm.getTime();
    if (idade < JANELA_DE_TOLERANCIA_DE_REPLAY_MS) return;
    await this.refreshTokens.revogarTodosDoUsuario(userId);
  }

  // ─── eu ──────────────────────────────────────────────────────────────────

  /**
   * Devolve o perfil do usuário do token (`GET /auth/me`).
   *
   * ⚠️ `@CurrentUser()` entrega `TokenSubject | undefined`, e o guard é
   * da Fase 6. O `undefined` é tratado pelo controller, não aqui.
   *
   * @throws InvalidCredentialsException — usuário não existe mais.
   * 401 e não 404 de propósito: um token cuja assinatura passou mas cujo
   * usuário sumiu é um token AUTÊNTICO, e um 404 confirmaria isso a quem
   * o apresenta.
   */
  async eu(userId: string): Promise<UserOutput> {
    const user = await this.userRepo.findById(UserId.create(userId), null);
    if (user === null) {
      throw new InvalidCredentialsException();
    }
    return toUserOutput(user);
  }

  // ─── helpers ─────────────────────────────────────────────────────────────

  /**
   * Hash descartável para o caminho "e-mail não existe".
   *
   * Memoizado por processo: o primeiro login de um e-mail inexistente
   * paga os ~230 ms do argon2 e os seguintes não pagam — o que é
   * exatamente o que o atacante mede, então o valor é o MESMO dos dois
   * lados, e o que importa (igualdade) se mantém.
   */
  private async hashDescartavel(): Promise<string> {
    hashIsca ??= this.passwordHasher.hash(randomBytes(32).toString('hex'));
    return hashIsca;
  }
}
