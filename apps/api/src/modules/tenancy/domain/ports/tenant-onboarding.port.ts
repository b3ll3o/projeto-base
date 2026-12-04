// apps/api/src/modules/tenancy/domain/ports/tenant-onboarding.port.ts
//
// pt-BR (Fase 5 — tenancy, 2026-10-16): port da ENTRADA na empresa — a D5,
// "empresa própria OU convite".
//
// POR QUE UM PORT NOVO, E NÃO REUSO DO `UserRepositoryPort`
//
// `POST /users` precisa gravar `users` + `tenants` + `profiles` +
// `tenant_memberships` numa transação só. Duas portas, dois adaptadores, duas
// transações — e o estado intermediário é observável: um usuário sem
// empresa, uma empresa sem dono, um convite aceito sem membership. É
// exatamente o tipo de furo que ninguém acha na revisão, porque cada
// repositório sozinho está correto.
//
// Por isso a fronteira transacional mora AQUI, no port, e não espalhada em
// dois repositórios: quem promete "tudo ou nada" é uma interface só, e o
// adaptador é o único lugar que conhece `$transaction`.

/** Token de injeção — sem token o Nest LANÇA (a interface é apagada em runtime). */
export const TENANT_ONBOARDING_PORT = Symbol('TenantOnboardingPort');

import type { PendingEmail } from '../../../../shared/domain/pending-email.js';
/**
 * Colunas de `users` que a entrada precisa escrever.
 *
 * Deliberadamente PRIMITIVAS, e não o agregado `User`: `tenancy` e `users`
 * são BCs separados, e um port que carrega o agregado obrigaria o adaptador a
 * importar `users/domain`. O agregado continua sendo o dono das invariantes
 * (VOs de email/nome/senha) — este tipo recebe o que JÁ validou.
 */
export interface UsuarioParaProvisionar {
  id: string;
  nome: string;
  email: string;
  senhaHash: string;
  createdAt: Date;
}

export interface EmpresaParaAbrir {
  nome: string;
  slug: string;
}

/**
 * A empresa aberta — o que o chamador precisa para apontar a sessão para ela.
 *
 * O `id` volta porque o cookie de empresa (`X-Tenant-Id`) é o id: quem abre
 * uma empresa precisa saber qual empresa é a SUA, e adivinhar por `slug` seria
 * uma segunda consulta que pode dar a empresa de outra pessoa.
 */
export interface EmpresaAberta {
  id: string;
  nome: string;
  slug: string;
}

export interface ConviteParaAceitar {
  userId: string;
  invitationId: string;
  /**
   * O HASH do token que o convidado apresentou (#135).
   *
   * ⚠️ POR QUE O ACEITE PRECISA DO TOKEN, E NÃO SÓ DO ID:
   *
   * A reemissão de um convite REESCREVE a MESMA linha (o `@@unique` de
   * `(tenantId, email)` não permite duas linhas, e um índice parcial abriria
   * o drift do #134). Isso torna a linha do convite um objeto com DUAS
   * identidades ao longo do tempo — o `id` (que não muda) e o `token` (que
   * muda a cada reemissão).
   *
   * Sem o token no aceite, a corrida é real: um aceite que começou ANTES
   * da reemissão re-lê a linha pelo `id` (que é o mesmo), passa na
   * validade (que a reemissão acabou de estender) e marca `accepted_at` —
   * e o token NOVO, que o dono acabou de mandar por e-mail, nasce
   * **consumido**.
   *
   * Com o hash, o `updateMany` do aceite é condicionado por
   * `{id, tokenHash, acceptedAt: null}`: um aceite de um token velho não
   * alcança a linha que a reemissão trocou.
   */
  tokenHash: string;
}

/** Convite lido do banco — o que o caso de uso precisa para decidir o aceite. */
export interface ConvitePendente {
  id: string;
  tenantId: string;
  email: string;
  role: string;
  acceptedAt: Date | null;
  expiresAt: Date | null;
  /**
   * O HASH do token vigente da linha (#135) — o que o aceite precisa levar de
   * volta para não consumir uma linha que a reemissão trocou.
   */
  tokenHash: string;
}

export interface ConviteParaEmitir {
  tenantId: string;
  email: string;
  role: string;
  /**
   * O SHA-256 do segredo do convite.
   *
   * ⚠️ (T11 — email transacional) É o HASH, e não o token: o segredo em
   * claro não é gravado, e ele sai pelo EMAIL. O token cru existe só entre a
   * geração e o link do email — e nunca entra num evento (ED7).
   */
  tokenHash: string;
  expiresAt: Date;
}

export interface TenantOnboardingPort {
  /**
   * `users` + `tenants` + os perfis da empresa + `tenant_memberships`,
   * tudo ou nada.
   *
   * Os perfis são criados **daqui, com `tenant_id` da empresa nova** — e
   * não buscados entre os perfis globais do seed. Duas razões, e a segunda é
   * a que importa:
   *
   * 1. O seed roda à mão (`pnpm exec tsx prisma/seed.ts`), e a suíte de
   *    integração sobe Postgres em container **sem** seed. Um `findFirst` pelo
   *    slug global acharia nada e a empresa própria nasceria sem dono.
   * 2. Mesmo quando existe, ele é de outra empresa. Um perfil global `admin`
   *    vestindo a membership de uma empresa recém-criada é um perfil com TODAS
   *    as permissões do catálogo morando dentro dela — a D3 existe para que
   *    a empresa controle os próprios perfis.
   *
   * ⚠️ O conjunto é o CATÁLOGO (`domain/perfis-da-empresa.ts`): `gerente`,
   * `coordenador` e `funcionario`. NÃO é um perfil chamado `admin` — `admin` é
   * o perfil GLOBAL de SISTEMA (o do seed), e a distinção é o que impede a
   * empresa de nascer vestindo o perfil de outra empresa. A membership do
   * dono grava `role = 'gerente'` e veste o perfil `gerente` — os dois.
   */
  provisionarEmpresaPropria(
    usuario: UsuarioParaProvisionar,
    empresa: EmpresaParaAbrir,
  ): Promise<void>;

  /**
   * Abre uma empresa para uma conta que **JÁ EXISTE** — tudo ou nada.
   *
   * Método separado de `provisionarEmpresaPropria` (e não um campo opcional em
   * `UsuarioParaProvisionar`) porque as duas entradas têm requisitos
   * diferentes: a primeira grava a CONTA junto, a segunda não toca em `users` —
   * a conta já está lá. A página de criação de empresa é a segunda etapa do
   * onboarding: a pessoa já se cadastrou e agora abre a empresa dela.
   *
   * O contrato é o MESMO do de `provisionarEmpresaPropria`: a empresa nasce com
   * o perfil `admin` **dela** e TODAS as permissões do catálogo, e o dono
   * (`role = 'gerente'`) veste esse perfil. A diferença é só de onde vem a conta.
   */
  abrirEmpresaParaUsuario(userId: string, empresa: EmpresaParaAbrir): Promise<EmpresaAberta>;

  /**
   * `tenant_memberships` + `invitations.accepted_at`, tudo ou nada.
   *
   * `profile_id` fica `NULL` de propósito: quem entra por convite não tem
   * perfil nenhum até o gerente da empresa atribuir. A Fase 4 já documentou e
   * testado que membership sem perfil resolve para ZERO permissões — que é o
   * estado certo para quem acabou de ser convidado.
   */
  entrarPorConvite(convite: ConviteParaAceitar): Promise<void>;

  /**
   * O MESMO de `entrarPorConvite`, mais a CONTA — para quem ainda não tem
   * uma (`destino: 'convite'` no cadastro).
   *
   * Método separado e não um campo opcional em `ConviteParaAceitar`: quem já
   * tem conta não tem `senhaHash` para gravar, e um `if (novaConta)` dentro
   * de `entrarPorConvite` tornaria o nome do método falso em metade dos
   * callers. MEDIDO 2026-10-17: o caminho de conta nova reusava
   * `entrarPorConvite` e morria com `tenant_memberships_user_id_fkey` — o
   * `users` nunca tinha sido gravado naquele caminho.
   */
  criarContaPorConvite(convite: ConviteParaAceitar, usuario: UsuarioParaProvisionar): Promise<void>;

  /**
   * Emite o convite (produtor: `POST /tenants/:id/invitations`).
   *
   * ⚠️ (T11 — email transacional) AGORA É TRANSACIONAL COM O EMAIL: os
   * `emails` (o `PendingEmail[]` do convite) são gravados na MESMA
   * transação da linha do convite. Sem isso, o convite existia e o email
   * não — e a pessoa nunca saberia que tinha sido convidada.
   */
  emitirConvite(convite: ConviteParaEmitir, emails?: readonly PendingEmail[]): Promise<void>;

  /**
   * Lê o convite pelo HASH do seu segredo, ou `null` se não existe.
   *
   * ⚠️ (T11) É pelo HASH, e não pelo token: o token em claro não está mais
   * na coluna `token` (que ninguém escreve), e o que a pessoa apresenta é
   * o token — que o código hasheia antes de procurar.
   *
   * Por hash e nunca por `(tenantId, email)`: o aceite precisa funcionar sem
   * que o convidado saiba o id da empresa, e com o par os dois campos seriam
   * adivinháveis/triviais para quem já foi da empresa.
   */
  buscarConvitePorHash(tokenHash: string): Promise<ConvitePendente | null>;
}
