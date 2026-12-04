// apps/api/src/modules/tenancy/application/tenancy.use-cases.ts
//
// pt-BR (Fase 5 — tenancy, 2026-10-16): a D5 — a entrada na empresa.
//
// Um branch na cabeça, dois destinos, como o plano diz:
//
//   POST /users { nome, email, senha, destino? }
//     destino = { tipo: 'empresa', nome, slug }  -> provisionarEmpresaPropria
//     destino = { tipo: 'convite', token }       -> criarContaPorConvite
//     (sem destino)                              -> o usuário solto de hoje
//
// E o caminho do quem JÁ tem conta, que é o comum sob D4 (1 conta, N
// empresas): `POST /invitations/accept` → aceitaConvite.

import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import {
  TENANT_ONBOARDING_PORT,
  type ConviteParaAceitar,
  type ConvitePendente,
  type EmpresaAberta,
  type EmpresaParaAbrir,
  type TenantOnboardingPort,
  type UsuarioParaProvisionar,
} from '../domain/ports/tenant-onboarding.port.js';
import {
  TENANT_MEMBERSHIP_REPOSITORY_PORT,
  type EmpresaDoUsuario,
  type TenantMembershipRepositoryPort,
} from '../domain/ports/tenant-membership-repository.port.js';
import {
  ADMIN_TENANCY_REPOSITORY_PORT,
  type AdminTenancyRepositoryPort,
  type InventarioAdminTenancy,
  type UsuarioComEmpresas,
} from '../domain/ports/admin-tenancy-repository.port.js';
import {
  USUARIO_COM_EMPRESAS_PORT,
  type UsuarioComEmpresasRepositoryPort,
} from '../domain/ports/usuario-com-empresas.port.js';
import {
  escopoDoAtorAdministrador,
  exigeAdministradorDeSistema,
  type AtorAutenticado,
} from '../../../shared/auth/eh-administrador-de-sistema.js';
import {
  ConviteInvalidoException,
  NaoAdministraEmpresaException,
} from '../domain/exceptions/tenancy.exceptions.js';
import { Email } from '../../users/domain/value-objects/email.vo.js';
import {
  JANELA_DE_ENVIO_POR_DESTINATARIO_MS,
  LIMITE_DE_EMAILS_POR_DESTINATARIO,
  LIMITE_DE_ENVIO_PORT,
  type LimiteDeEnvioPort,
} from '../../auth/domain/ports/limite-de-envio.port.js';
import { UserId } from '../../users/domain/value-objects/user-id.vo.js';
import { UserNotFoundException } from '../../users/domain/exceptions/user.exceptions.js';
import {
  USER_REPOSITORY_PORT,
  type UserRepositoryPort,
} from '../../users/domain/ports/user-repository.port.js';

/** Validade do convite. Sem maileiro no repo, 7 dias é o prazo que a pessoa tem de verdade. */
/**
 * A VALIDADE do convite: **24 horas**.
 *
 * ⚠️ (T11 — email transacional) Era 7 dias — e o prazo caía com o token em
 * claro na resposta HTTP (quem emitia podia copiar). Com o token saindo
 * pelo email, um prazo de 7 dias deixaria um convite aceito por uma semana
 * depois de a pessoa ter esquecido que foi convidada. 24 h é o prazo que o
 * convite aguenta sem virar lixo.
 */
const VALIDADE_CONVITE_MS = 24 * 60 * 60 * 1000;

/**
 * O registro da leitura do inventário — a leitura mais densa em PII do sistema.
 *
 * ⚠️ O nome do logger é o que separa este registro dos outros: quem lê o log
 * precisa saber que ali está "o administrador do sistema leu a base inteira".
 */
const loggerInventario = new Logger('AdminTenancyInventory');

/**
 * Token de DI.
 *
 * pt-BR: `UserUseCases` injeta este token (e não a classe) porque é o que
 * quebra o ciclo de arquivos — `tenancy.use-cases.ts` importa VOs de
 * `users/domain`, então o import de runtime de `users/application` para cá
 * fecharia a volta. `TenancyUseCases` só é usado como TIPO lá.
 */
export const TENANCY_USE_CASES = Symbol.for('@projeto/api/tenancy/TenancyUseCases');

@Injectable()
export class TenancyUseCases {
  constructor(
    @Inject(TENANT_ONBOARDING_PORT) private readonly onboarding: TenantOnboardingPort,
    @Inject(TENANT_MEMBERSHIP_REPOSITORY_PORT)
    private readonly memberships: TenantMembershipRepositoryPort,
    @Inject(USER_REPOSITORY_PORT) private readonly users: UserRepositoryPort,
    // pt-BR (visão de admin, 2026-10-22): o inventário do bucket de SISTEMA.
    // É a ÚNICA porta daqui que atravessa empresas — e a que o portão D2
    // protege.
    @Inject(ADMIN_TENANCY_REPOSITORY_PORT)
    private readonly admin: AdminTenancyRepositoryPort,
    // pt-BR (2026-12-03): o detalhe de UMA pessoa, no escopo do ATOR. É a
    // ÚNICA porta daqui que NÃO atravessa empresas por decisão do bucket — o
    // escopo do ator é o filtro, e a porta devolve `null` para quem não é
    // membro da empresa pedida.
    @Inject(USUARIO_COM_EMPRESAS_PORT)
    private readonly usuarioComEmpresas: UsuarioComEmpresasRepositoryPort,
    /**
     * O limite de envio por destinatário — o mesmo do reset de senha.
     * ⚠️ (revisão do PR #208) Sem ele, um `gerente` comprometido mandava
     * email do domínio da empresa para qualquer endereço, sem teto.
     */
    @Inject(LIMITE_DE_ENVIO_PORT) private readonly limiteDeEnvio: LimiteDeEnvioPort,
  ) {}

  // ───────────────────────── empresa própria ─────────────────────────

  async provisionarEmpresaPropria(input: {
    usuario: UsuarioParaProvisionar;
    empresa: EmpresaParaAbrir;
  }): Promise<void> {
    await this.onboarding.provisionarEmpresaPropria(input.usuario, input.empresa);
  }

  // ───────────────────────── empresa de quem já tem conta ─────────────────────────

  /**
   * Abre a empresa de uma conta que JÁ EXISTE — a segunda etapa do onboarding
   * (a página de criação de empresa).
   *
   * A conta é conferida ANTES de qualquer escrita: quem não existe não pode
   * deixar uma empresa órfã com o dono apontando para o nada. E a conferência
   * é em `null` (bucket de SISTEMA) pelo mesmo motivo do aceite de convite —
   * a conta pode não ter membership nenhuma ainda, que é justamente o caso de
   * quem está criando a primeira empresa.
   */
  async criarEmpresa(input: {
    userId: string;
    nome: string;
    slug: string;
  }): Promise<EmpresaAberta> {
    const user = await this.users.findById(UserId.create(input.userId), null);
    if (user === null || user.isDeleted()) {
      throw new UserNotFoundException(input.userId);
    }

    return this.onboarding.abrirEmpresaParaUsuario(input.userId, {
      nome: input.nome,
      slug: input.slug,
    });
  }

  /** As empresas a que o ator pertence — lista vazia é uma resposta válida. */
  async listarEmpresas(userId: string): Promise<EmpresaDoUsuario[]> {
    return this.memberships.listarEmpresasDoUsuario(userId);
  }

  // ───────────────────── a visão do administrador do SISTEMA ─────────────────────

  /**
   * O INVENTÁRIO do bucket de SISTEMA — as DUAS listas, num instante só.
   *
   * ⚠️ É o INVENTÁRIO, e não a lista de empresas do ator (`listarEmpresas`).
   * A diferença é o alcance: esta atravessa empresas, e o que a autoriza é
   * D2 — o bucket GLOBAL (`tenantId === null`) com `isAdmin`.
   *
   * ⚠️ Por que as DUAS listas SAEM JUNTAS: o repositório diz que "as DUAS
   * listas precisam contar a mesma história", e isso só é garantível se as
   * duas forem lidas na MESMA transação. Duas listas em duas requisições são
   * dois instantes — e a tela podia discordar de si mesma.
   *
   * Lista VAZIA é uma resposta legítima: um sistema sem empresa aberta ainda
   * é um sistema, e a tela do admin precisa mostrar isso.
   */
  async listarInventarioDoSistema(ator: AtorAutenticado): Promise<InventarioAdminTenancy> {
    // ⚠️ A lista de PERMISSÕES não segura nada aqui, e é o mesmo motivo das
    // feature flags: o cadastro de empresa concede `listAllPermissions()` ao
    // dono (`perfis-da-empresa.ts`), e o `gerente` tem `isAdmin: true` no
    // perfil efetivo DA EMPRESA DELE. Quem decide é o bucket: `tenantId ===
    // null` (o bucket GLOBAL, onde mora o `isAdmin` do seed) — a mesma regra de
    // `ehAdministradorDeSistema`, que a Fase 9 escreveu para matar a escalada
    // do bucket global.
    exigeAdministradorDeSistema(
      ator,
      'só o administrador do sistema vê as empresas e os usuários do sistema',
    );

    const inventario = await this.admin.listarInventario();

    // ⚠️ O REGISTRO DA LEITURA. Esta é a leitura mais densa em dado pessoal do
    // sistema — ela entrega o e-mail de TODAS as contas. O `AuditContext` do
    // repo é auditoria de ESCRITA (INSERT/UPDATE/DELETE/RESTORE, com o
    // snapshot da entidade), e uma leitura não é uma entidade: o precedente
    // para operação sensível é o `Logger` dedicado (`ProfilePrivilegeEscalation`,
    // `FeatureFlagBloqueio`), e é o que está aqui.
    //
    // O ATOR entra no registro — sem ele, o log diz que a base foi lida, e
    // não por quem.
    loggerInventario.log(
      `inventário lido: ${inventario.empresas.length} empresa(s), ` +
        `${inventario.usuarios.length} usuário(s) — ator ${ator.userId}`,
    );

    return inventario;
  }

  // ─────────────── o detalhe de UMA pessoa, no escopo do ator ───────────────

  /**
   * A PESSOA e as empresas que o ATOR pode ver — o detalhe que a tela
   * `/users/[id]` mostra.
   *
   * ⚠️ O PORTÃO é o ESCOPO, e não o bucket: o administrador do SISTEMA vê a
   * pessoa com TODAS as empresas dela, e o DONO da empresa vê a pessoa com as
   * empresas DO ESCOPO DELE. A mesma pessoa, respostas diferentes — e a
   * diferença é o filtro, não a consulta.
   *
   * ⚠️ O DONO não vê as empresas da pessoa que estão em OUTRAS empresas: a
   * leitura é do escopo, e o escopo é o bucket de SISTEMA (o
   * administrador do sistema) ou o bucket DA EMPRESA (o dono). Ver as empresas
   * de uma empresa vizinha é o vazamento cross-tenant que a tela precisa
   * evitar — e o nome da empresa vizinha é dado da vizinha.
   *
   * `null` no retorno é RESPOSTA: a pessoa não existe no escopo pedido (não
   * existe, foi apagada, ou não é membro da empresa do escopo).
   */
  async detalharUsuario(ator: AtorAutenticado, userId: string): Promise<UsuarioComEmpresas | null> {
    const escopo = escopoDoAtorAdministrador(ator);
    // ⚠️ A RECUSA É AQUI, e antes de qualquer leitura: recusar depois de ler
    // seria devolver o dado e o 403 no mesmo pedido.
    if (escopo === null) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        detail: 'só o administrador do sistema ou o dono da empresa abre o detalhe de uma pessoa',
      });
    }

    // O bucket de SISTEMA é `null`; o da empresa é o `tenantId` do ATOR — e
    // ele veio do header, que o `JwtAuthGuard` só aceitou porque a conta é
    // membro daquela empresa.
    //
    // ⚠️ O id é validado ANTES da leitura: um id malformado é erro do
    // CALLER (400), e não "a pessoa não existe" (404) — o `UserId.create`
    // recusa com `UserValidationException`, que o mapper traduz em 400.
    UserId.create(userId);
    return this.usuarioComEmpresas.detalhar(userId, escopo === 'sistema' ? null : ator.tenantId);
  }

  // ───────────────────────── emitir convite ─────────────────────────
  /**
   * Emite o convite — e o EMAIL que convida.
   *
   * ⚠️ (T11 — email transacional) O TOKEN NÃO VOLTA MAIS: ele sai pelo
   * email, e a resposta HTTP leva só o prazo. Um token na resposta é um
   * segredo no log de acesso, no histórico do proxy e no browser de quem
   * pediu.
   */
  async emitirConvite(input: {
    tenantId: string;
    convidadorId: string;
    email: string;
  }): Promise<{ expiresAt: Date }> {
    const role = await this.memberships.findRole(input.convidadorId, input.tenantId);
    if (role !== 'gerente') {
      throw new NaoAdministraEmpresaException(input.tenantId);
    }

    const token = randomBytes(32).toString('hex');
    // ⚠️ O QUE É GRAVADO É O HASH: o token cru não vai para o banco.
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + VALIDADE_CONVITE_MS);
    const email = Email.create(input.email).value;

    // ⚠️ (revisão do PR #208) O LIMITE POR DESTINATÁRIO — o mesmo do reset:
    // o `@Throttle` protege o IP, e não a caixa de quem recebe. Aqui a
    // recusa é um 429 (quem convida é autenticado e já sabe o e-mail), e
    // NENHUM convite é emitido: a reemissão não renova o prazo.
    const chave = `convite:${email}`;
    const pode = await this.limiteDeEnvio.registrarEnvio(
      chave,
      LIMITE_DE_EMAILS_POR_DESTINATARIO,
      JANELA_DE_ENVIO_POR_DESTINATARIO_MS,
    );
    if (!pode) {
      throw new HttpException(
        'limite de emails por destinatário atingido; tente de novo mais tarde',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    try {
      await this.onboarding.emitirConvite(
        {
          tenantId: input.tenantId,
          email,
          role: 'member',
          tokenHash,
          expiresAt,
        },
        [
          {
            id: randomUUID(),
            template: 'convite',
            destinatario: { email, nome: null },
            // ⚠️ O LINK É RELATIVO: quem vira URL absoluta é o worker (que tem o
            // `APP_URL`), e assim o token NUNCA entra num evento — nem no
            // payload de um evento, que é o que ED7 mede.
            payload: { link: `/convite/${token}` },
            tenantId: input.tenantId,
            reference: 'tenancy.convite-emitido',
            criadoEm: new Date(),
          },
        ],
      );
    } catch (erro) {
      // ⚠️ (revisão do PR #208) O ENVIO NÃO ACONTECEU (o convite já existia,
      // o banco falhou): o orçamento é estornado, senão 3 tentativas que não
      // mandaram nada deixariam a pessoa uma hora sem convite. O estorno que
      // falha é engolido de propósito — a falha original é a que importa.
      await this.limiteDeEnvio.estornarEnvio(chave).catch(() => undefined);
      throw erro;
    }

    return { expiresAt };
  }

  // ───────────────────────── conta nova, por convite ─────────────────────────

  async criarContaPorConvite(input: {
    usuario: UsuarioParaProvisionar;
    token: string;
  }): Promise<void> {
    const convite = await this.exigirConviteValido(input.token, input.usuario.email);
    await this.onboarding.criarContaPorConvite(
      this.entrada(convite, input.usuario.id),
      input.usuario,
    );
  }

  // ───────────────────────── conta existente ─────────────────────────

  /**
   * Aceita o convite de uma conta que já existe — e devolve a empresa que
   * CONVIDOU.
   *
   * O `tenantId` no retorno não é enfeite: sem ele o web não sabe em qual
   * empresa a pessoa entrou, e o cookie de empresa (`X-Tenant-Id`) fica sem
   * valor — o resultado é uma conta com membership e ZERO permissões na tela.
   */
  async aceitarConvite(input: { userId: string; token: string }): Promise<{ tenantId: string }> {
    // O email vem da CONTA, não da entrada: o token prova que o convite foi
    // emitido para alguém, e a conta prova que essa alguém é você.
    // `null` = bucket de SISTEMA: a pergunta é "esta conta existe?", e a conta
    // pode não ter membership nenhuma ainda — é justamente o caso de quem está
    // aceitando o primeiro convite. Sob escopo de empresa ela seria invisível.
    const user = await this.users.findById(UserId.create(input.userId), null);
    if (user === null || user.isDeleted()) {
      throw new ConviteInvalidoException('nao-encontrado');
    }

    const convite = await this.exigirConviteValido(input.token, user.email().value);
    await this.onboarding.entrarPorConvite(this.entrada(convite, user.id().value));
    return { tenantId: convite.tenantId };
  }

  // ───────────────────────── interno ─────────────────────────

  private entrada(convite: ConvitePendente, userId: string): ConviteParaAceitar {
    // ⚠️ (#135) O TOKEN vai junto do id: a reemissão reescreve a MESMA linha
    // (o `@@unique` de `(tenantId, email)` não permite duas), trocando o
    // token. Sem o token, um aceite que começou antes da reemissão consumiria
    // a linha trocada — e o token novo nasceria consumido.
    return { userId, invitationId: convite.id, tokenHash: convite.tokenHash };
  }

  /**
   * A ordem das três verificações é do plano, não desta implementação:
   * existe → venceu → já foi usado.
   *
   * "Venceu" antes de "já foi usado" porque um convite usado há 40 dias
   * satisfaz as duas, e responder `ja-aceito` a quem só tem o token diria
   * que ESTE convite já foi usado — o que é verdade, mas também entrega a
   * quem está sondando que o token existe.
   */
  private async exigirConviteValido(
    token: string,
    emailDaPessoa: string,
  ): Promise<ConvitePendente> {
    // ⚠️ O TOKEN APRESENTADO É HASHEADO antes da busca: é o hash que está
    // na linha (o token em claro não é gravado).
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const convite = await this.onboarding.buscarConvitePorHash(tokenHash);
    if (convite === null) {
      throw new ConviteInvalidoException('nao-encontrado');
    }
    if (convite.expiresAt !== null && convite.expiresAt.getTime() <= Date.now()) {
      throw new ConviteInvalidoException('expirado');
    }
    if (convite.acceptedAt !== null) {
      throw new ConviteInvalidoException('ja-aceito');
    }
    if (convite.email !== Email.create(emailDaPessoa).value) {
      throw new ConviteInvalidoException('outro-email');
    }
    return convite;
  }
}
