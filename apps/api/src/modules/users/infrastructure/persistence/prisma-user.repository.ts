// apps/api/src/modules/users/infrastructure/persistence/prisma-user.repository.ts
//
// Implementação Prisma do UserRepositoryPort (Fase 6).
//
// - save(user, expectedVersion): faz INSERT (expectedVersion=0) ou UPDATE
//   com `updateMany WHERE version=expected` para optimistic locking. Nos DOIS
//   caminhos, colisão de `email` (P2002 → EmailAlreadyInUseException, 409) é
//   distinguida de race no `id` (→ ConcurrencyException, 412) e de qualquer
//   outra falha (→ propaga o erro original) — ver `traduzirFalhaDeUnicidade`.
//   O `email @unique` do schema não sabe de `deletedAt`, então a colisão é real
//   mesmo quando `findByEmail` diz que o email está livre.
// - findById/findByEmail: filtram soft-deleted por padrão (retornam null).
// - list: cursor opaco (id do último item), respeita includeDeleted.
//
// pt-BR: o agregado devolvido pelo repositório é um snapshot via
// `User.restaurarDePersistencia` — mutações no agregado retornado NÃO
// afetam o que está no banco (analogia com o clone() do InMemoryUserRepository).
// O `User.criar` é chamado pelos use-cases; aqui só persistimos.

import { Inject, Injectable } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service.js';
import {
  comEscopoDeEmpresa,
  comEscopoDeSistema,
  type ClienteTransacional,
} from '../../../../shared/infrastructure/prisma/escopo.js';
import {
  limitarPage,
  type UserRepositoryPort,
  type UserListInput,
  type UserListResult,
  type FindByIdOptions,
  type AuditoriaDaEscritaDoUsuario,
} from '../../domain/ports/user-repository.port.js';
import { AuditContextStore } from '../../../../shared/audit/shared/audit-context-store.js';
import { gravaEmailsNaOutbox } from '../../../../shared/infrastructure/prisma/grava-emails-na-outbox.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';
import type { User } from '../../domain/user.aggregate.js';
import type { UserId } from '../../domain/value-objects/user-id.vo.js';
import type { Email } from '../../domain/value-objects/email.vo.js';
import {
  AuditTrailConflictException,
  ConcurrencyException,
  EmailAlreadyInUseException,
} from '../../domain/exceptions/user.exceptions.js';
import { UserPrismaMapper, type UserRow } from './user.prisma-mapper.js';

@Injectable()
export class PrismaUserRepository implements UserRepositoryPort {
  /**
   * pt-BR: `@Inject(PrismaService)` é necessário porque o param é
   * tipado como `PrismaClient` (interface material — classe concreta
   * mas não a que está registrada no container). Sem o token explícito,
   * NestJS + emitDecoratorMetadata não conseguem resolver (apenas
   * `PrismaService` está em `PrismaModule.providers`). Bug latente
   * descoberto pelos testes e2e (Task 7.7).
   */
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  /**
   * Persiste o agregado respeitando optimistic locking.
   *
   * - INSERT (criar novo): só permitido se expectedVersion === 0 e a row
   *   ainda não existe.
   * - UPDATE (mutação): faz `updateMany WHERE id=? AND version=expectedVersion`.
   *   Se `count === 0`, recarrega a versão atual e lança ConcurrencyException
   *   com a divergência observada.
   *
   * Devolve o agregado persistido (snapshot via User.restaurarDePersistencia).
   */
  async save(
    user: User,
    expectedVersion: number,
    tenantId: string | null,
    auditoria?: AuditoriaDaEscritaDoUsuario,
    emails: readonly PendingEmail[] = [],
  ): Promise<User> {
    const row = UserPrismaMapper.toPersistence(user);
    const id = user.id().value;

    // Qual caminho foi percorrido, para o `catch` saber o que perguntar.
    // Fica FORA do callback porque o `catch` roda depois que a transação
    // morreu — e transação morta não responde a `findUnique`.
    let esperavaLinhaAusente = false;

    try {
      return await comEscopoDeEmpresa(this.prisma, tenantId, async (tx) => {
        // INSERT path: row ainda não existe no banco.
        // Usamos `create` direto; um conflito de unicidade aqui tem DUAS causas
        // possíveis — race no `id` (outro processo gravou o mesmo id) e colisão no
        // `email` (@unique que não sabe de `deletedAt`). O `catch` abaixo separa as
        // duas em vez de tratar as duas como conflito de concorrência.
        const existing = await tx.user.findUnique({ where: { id } });
        if (existing === null) {
          if (expectedVersion !== 0) {
            // Caller disse que esperava versão N>0 mas o agregado sumiu.
            throw new ConcurrencyException(expectedVersion, null);
          }
          esperavaLinhaAusente = true;
          await tx.user.create({ data: row });
          const criado = await this.loadSnapshot(tx, id);
          await this.gravarAuditoria(tx, user, auditoria);
          // ⚠️ O EMAIL É GRAVADO NA MESMA TRANSAÇÃO DA MUTAÇÃO (ED8): ou a
          // conta e a linha da outbox existem, ou nenhuma das duas. A fila
          // existe para o email não se perder no crash — e um email que se
          // perde porque a transação da mutação já tinha commitado seria a
          // fila inútil.
          await gravaEmailsNaOutbox(tx, emails);
          return criado;
        }

        // UPDATE path: aplica lock otimista via WHERE version=expected.
        //
        // pt-BR (2026-10-08): o `try`/`catch` NÃO é decoração. O `updateMany` grava
        // `email`, e o índice `@unique` do schema (prisma/schema.prisma:21) não
        // sabe de `deletedAt` — a linha soft-deleted continua segurando o email.
        // O pré-check de `atualizarEmail` (user-use-cases.ts:175) usa
        // `findByEmail`, que filtra soft-deleted, então ele libera a mutação e o
        // P2002 estoura aqui. Sem tradução, esse erro cru vira **500**: um email
        // que o usuário lê como "já cadastrado" chega à tela como falha genérica
        // de servidor. É a MESMA classe de defeito do INSERT, na metade que o
        // conserto do INSERT não cobria.
        esperavaLinhaAusente = false;
        const updated = await tx.user.updateMany({
          where: { id, version: expectedVersion },
          data: {
            email: row.email,
            name: row.name,
            // ⚠️ `passwordHash` NÃO pode faltar aqui. O `updateMany` grava
            // uma lista explícita de colunas — omitir o campo NÃO o mantém,
            // o que seria inofensivo se o objetivo fosse preservar, mas é o
            // caminho de `trocarSenha()` (Fase 4+): sem esta linha a troca
            // de senha grava a hash ANTIGA e o login passa a falhar com a
            // senha nova, sem erro em lugar nenhum. `rename`/`alterarEmail`
            // reescrevem o mesmo campo com o valor que já estava no
            // agregado, então aqui o efeito é idempotente.
            passwordHash: row.passwordHash,
            // pt-BR (#93.1 — RBAC, 2026-10-16): profileId é gravado aqui
            // para suportar o mutator `atribuirPerfil()`. Sem isto, mudar
            // o profile do user não persiste.
            profileId: row.profileId,
            updatedAt: row.updatedAt,
            updatedBy: row.updatedBy,
            deletedAt: row.deletedAt,
            deletedBy: row.deletedBy,
            // Não incrementamos version manualmente — confiamos no mutator que já
            // bumped no agregado; só persistimos o estado final.
            version: row.version,
          },
        });

        if (updated.count === 0) {
          const actual = await tx.user.findUnique({ where: { id } });
          throw new ConcurrencyException(expectedVersion, actual?.version ?? null);
        }

        const atualizado = await this.loadSnapshot(tx, id);
        await this.gravarAuditoria(tx, user, auditoria);
        await gravaEmailsNaOutbox(tx, emails);
        return atualizado;
      });
    } catch (erro) {
      throw await this.traduzirFalhaDeUnicidade(erro, {
        id,
        email: row.email,
        expectedVersion,
        esperavaLinhaAusente,
        tenantId,
      });
    }
  }

  /**
   * Devolve a exceção de domínio que corresponde a uma falha do Prisma.
   *
   * DEVOLVE, não lança — e o chamador escreve `throw await …`. Isso não é
   * estilo: a primeira versão lançava e retornava `Promise<never>`, e o `tsc`
   * acusou `'updated' is possibly 'undefined'` no UPDATE. O estreitamento por
   * `never` não atravessa `await` (a promise pode rejeitar), então o `let
   * updated` ficava possivelmente indefinido para o compilador — bem visto,
   * porque é isso que o fluxo diz. Devolver a exceção deixa o `throw` no
   * chamador, onde ele é inequívoco.
   *
   * pt-BR (2026-10-08): esta é a única implementação das três perguntas, e ela
   * atende INSERT e UPDATE. Antes havia a lógica só no `catch` do INSERT, com
   * um `catch` NO UPDATE inexistente — e o defeito que a suíte e2e mediu
   * (fluxo F4, 412 onde o contrato pede 409) é o mesmo nos dois caminhos, com
   * sintomas diferentes: no INSERT virava 412, no UPDATE virava 500.
   *
   * As três perguntas, nesta ordem — a ordem é o que dá o tipo certo:
   *
   *   1. A linha que deveria ter SUMIDO (`create` falhou e ela apareceu)?
   *      → race de concorrência (412). Esta pergunta só tem sentido quando
   *      `esperavaLinhaAusente` é verdadeiro — ver o MEDIDO abaixo.
   *   2. P2002? → violação de unicidade. Depois de (1) — quando ela se aplica —
   *      negativa, o único `@unique` que sobra é o `email` (schema.prisma:21).
   *      → 409.
   *   3. Qualquer outra coisa (conexão caiu, etc.) → propaga o erro original.
   *      Ela virava 412, o que afirmava "outro processo gravou" sem nenhuma
   *      evidência disso. Um erro desconhecido é 500, não 412.
   *
   * ── MEDIDO: a pergunta 1 precisa saber em que caminho está ────────────────
   *
   * A primeira versão desta extração perguntava "alguém gravou este id?" nos DOIS
   * caminhos, e o `updateMany` falhando com P2002 dava `ConcurrencyException`
   * — "versão esperada 1, encontrada 1", que não só é o tipo errado como é
   * FALSO: a linha existe e está na versão esperada, porque foi o próprio
   * `updateMany` que a encontrou. No INSERT a pergunta é a original; no UPDATE
   * ela é a NEGAÇÃO da precondição, e por isso responde sempre "sim".
   *
   * Não dá para inferir o caminho pelo erro, nem pelo `expectedVersion` (que é
   * 0 no INSERT e N>0 nos dois casos de UPDATE). Por isso o caminho é declarado
   * pelo chamador, e o teste que prova isso é o de email duplicado por outro
   * usuário VIVO: é o único em que o `id` procurado existe e o P2002 vem
   * mesmo assim.
   *
   * O ramo 3 tem teste próprio (com um `PrismaClient` que rejeita), porque os
   * dois primeiros provocam P2002 e nenhum deles diz o que fazer quando o erro
   * é outra coisa. Um `catch` que respondesse "email em uso" para QUALQUER
   * falha passaria por ambos.
   */
  /**
   * Grava a AUDITORIA da escrita — NA MESMA transação da mutação.
   *
   * ⚠️ (issue #184) É aqui que a atomicidade mora: a mutação e o registro de
   * auditoria são DUAS escritas independentes quando a auditoria é gravada por
   * fora (o `auditService.record` abre a SUA transação). MEDIDO: com a
   * auditoria falhando depois (P2002 no unique `(entity_id, version)`), a
   * linha em `users` SOBREVIVIA (o usuário existia) e o `users_history` ficava
   * com 1 linha de 2 esperadas — o estado alterado, sem o registro que
   * promete justificar a alteração.
   *
   * ⚠️ O `userHistory` e o `userArchive` são as MESMAS tabelas que o
   * `PrismaAuditService` grava — e a FORMA da linha tem um dono: o
   * `shared/audit`. O que muda aqui é que a escrita acontece na transação que
   * a mutação abriu.
   */
  private async gravarAuditoria(
    tx: ClienteTransacional,
    user: User,
    auditoria: AuditoriaDaEscritaDoUsuario | undefined,
  ): Promise<void> {
    if (auditoria === undefined) return;

    const ctx = AuditContextStore.get();
    const entityId = user.id().value;

    for (const registro of auditoria.historico) {
      try {
        await tx.userHistory.create({
          data: {
            entityId,
            version: registro.newVersion,
            previousVersion: registro.previousVersion,
            operation: registro.operation,
            snapshot: registro.snapshot as Prisma.InputJsonValue,
            changedAt: ctx.timestamp,
            changedBy: ctx.actorId,
            reason: registro.reason ?? null,
          },
        });
      } catch (erro) {
        // ⚠️ (issue #184, 2ª revisão) O P2002 AQUI é da TRILHA, não do e-mail.
        // MEDIDO: sem esta discriminação, o conflito do unique
        // `(entity_id, version)` subia pelo `catch` genérico do `save` e virava
        // `EmailAlreadyInUseException` — HTTP 409 "email já em uso" para um
        // conflito de trilha (erro não-acionável: o e-mail estava livre).
        //
        // ⚠️ O `meta.target` NÃO discrimina: o unique do `users_history` é um
        // ÍNDICE (`CREATE UNIQUE INDEX`), não uma constraint, e o Prisma
        // devolve `target: null` nesse caso (MEDIDO). A discriminação é pelo
        // LOCAL da escrita — e aqui está a escrita do histórico.
        if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002') {
          throw new AuditTrailConflictException(entityId, registro.newVersion);
        }
        throw erro;
      }
    }

    if (auditoria.arquivo !== undefined) {
      const arquivo = auditoria.arquivo;
      await tx.userArchive.upsert({
        where: { entityId },
        create: {
          entityId,
          version: arquivo.version,
          snapshot: arquivo.snapshot as Prisma.InputJsonValue,
          deletedAt: ctx.timestamp,
          deletedBy: ctx.actorId,
          reason: arquivo.reason ?? null,
        },
        update: {
          version: arquivo.version,
          snapshot: arquivo.snapshot as Prisma.InputJsonValue,
          deletedAt: ctx.timestamp,
          deletedBy: ctx.actorId,
          reason: arquivo.reason ?? null,
        },
      });
    }
  }

  private async traduzirFalhaDeUnicidade(
    erro: unknown,
    contexto: {
      id: string;
      email: string;
      expectedVersion: number;
      esperavaLinhaAusente: boolean;
      tenantId: string | null;
    },
  ): Promise<unknown> {
    if (contexto.esperavaLinhaAusente) {
      // Roda FORA da transação que já morreu: uma transação abortada não
      // responde a `findUnique` (`current transaction is aborted`), e o P2002
      // aborta. Por isso `save()` fecha o escopo antes de chegar aqui.
      const atual = await comEscopoDeEmpresa(this.prisma, contexto.tenantId, (tx) =>
        tx.user.findUnique({ where: { id: contexto.id } }),
      );
      if (atual !== null) {
        return new ConcurrencyException(contexto.expectedVersion, atual.version);
      }
    }
    if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002') {
      return new EmailAlreadyInUseException(contexto.email);
    }
    return erro;
  }

  /**
   * findById com filtro de soft-delete opcional.
   *
   * - Default: retorna null se `deletedAt !== null` (caminho de produção).
   * - `options.includeDeleted === true`: retorna o agregado mesmo soft-deleted,
   *   usado por fluxos que precisam operar sobre ele (ex: `UserUseCases.restaurar`).
   */
  async findById(
    id: UserId,
    tenantId: string | null,
    options?: FindByIdOptions,
  ): Promise<User | null> {
    const row = await comEscopoDeEmpresa(this.prisma, tenantId, (tx) =>
      tx.user.findUnique({ where: { id: id.value } }),
    );
    if (row === null) return null;
    if (!options?.includeDeleted && row.deletedAt !== null) return null;
    return UserPrismaMapper.toDomain(row);
  }

  /**
   * findByEmail: o VO já normaliza para lowercase. Filtra soft-deleted.
   */
  async findByEmail(email: Email, tenantId: string | null): Promise<User | null> {
    const row = await comEscopoDeEmpresa(this.prisma, tenantId, (tx) =>
      tx.user.findUnique({ where: { email: email.value } }),
    );
    if (row === null) return null;
    if (row.deletedAt !== null) return null;
    return UserPrismaMapper.toDomain(row);
  }

  /**
   * Lista com cursor opaco (id do último item) e includeDeleted opcional.
   * Ordena por createdAt desc para casar com o índice do schema; usa id como
   * tie-breaker determinístico via ordem do id.
   *
   * ⚠️ O `where` NÃO filtra por empresa, e é a policy que filtra. Sob escopo de
   * SISTEMA (`tenantId = null`) a listagem é de todo mundo — que é o que o
   * admin global precisa. Sob escopo de empresa, a RLS devolve só os membros.
   */
  async list(input: UserListInput, tenantId: string | null): Promise<UserListResult> {
    const includeDeleted = input.includeDeleted === true;
    const where = {
      ...(includeDeleted ? {} : { deletedAt: null }),
      // ⚠️ `somenteUsuarioId` NÃO é um filtro de permissão, é uma ESCOLHA do
      // controller já decidida — o repositório não sabe quem tem `users.read` e
      // não deve saber. Aplicado DEPOIS do `deletedAt`, então um soft-deleted
      // continua fora: quem pede o recorte recebe no máximo a própria linha
      // ativa, nunca a si mesmo apagado.
      ...(input.somenteUsuarioId ? { id: input.somenteUsuarioId } : {}),
    };

    // Cursor opaco = id da última row da página anterior; pegamos `take=limit+1`
    // para detectar se há próxima página sem count(*) custoso.
    //
    // #124: o clamp mora no PORT (`limitarPage`), e não aqui — o
    // repositório em memória clamps e este NÃO clamps, e as duas
    // implementações do MESMO port discordavam sobre o MESMO input. Um
    // `limit=0` chegava ao `take:` cru.
    const limit = limitarPage(input.limit);
    const cursor = input.cursor ? { id: input.cursor } : undefined;
    const rows = await comEscopoDeEmpresa(this.prisma, tenantId, (tx) =>
      tx.user.findMany({
        where,
        ...(cursor ? { cursor, skip: 1 } : {}),
        take: limit + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    );

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];

    // pt-BR (#106, 2026-10-18): o perfil EFETIVO no escopo pedido.
    //
    // `users.profile_id` é a coluna GLOBAL — e ela é `null` para toda conta
    // criada pelo produto (`provisionarEmpresaPropria` e `consumirEEntrar`
    // gravam `profileId: null` explicitamente). A autorização, porém, lê
    // `tenant_memberships.profile_id`. São duas fontes, e só a segunda é a
    // que vale: por isso `/admin/users` mostrava "sem perfil" para quem tem.
    //
    // ⚠️ Isto NÃO altera o agregado. `User.profileId` continua sendo o global:
    // o agregado é a conta, e a conta não pertence a uma empresa. O que muda
    // é o que a LISTAGEM projeta — a tela precisa do perfil no escopo, não do
    // perfil da conta. Por isso o valor vem por fora, no `UserListResult`.
    const efetivos = await this.perfilEfetivoPorUsuario(
      page.map((r) => r.id),
      tenantId,
    );

    return {
      users: page.map((r: UserRow) => UserPrismaMapper.toDomain(r)),
      nextCursor: hasMore && last !== undefined ? last.id : null,
      // ⚠️ `exactOptionalPropertyTypes` proíbe `{ x: undefined }` para `x?: T`.
      // A chave é omitida de verdade quando a projeção não foi pedida, e é isso
      // que o contrato diz: "ausente = não pediu".
      ...(efetivos !== undefined ? { perfilEfetivo: efetivos } : {}),
      // ⚠️ pt-BR (achado 1) TODO id da página está no mapa agora, com `null`
      // para quem não tem perfil. Ausente no mapa significa "não pediu a
      // projeção" (achado 10) ou "o id não veio da página" — nunca "não
      // pertence a esta empresa". A distinção que o contrato de três estados
      // prometia foi removida porque não havia dado que a sustentasse: no
      // bucket global TODO usuário da página pertence por definição.
    };
  }

  /**
   * pt-BR (#106): perfil da membership de cada usuário no escopo pedido.
   *
   * Uma consulta por página, não uma por usuário: a listagem é paginada e o
   * limite é do chamador — N+1 aqui seria o caminho que faz a tela
   * `/admin/users` ficar lenta exatamente onde há mais gente para ver.
   *
   * ⚠️ A bifurcação por bucket NÃO é uma escolha: ela é a mesma de
   * `findProfileId` (`prisma-tenant-membership.repository.ts:31`) e a mesma
   * de `atribuirProfileAoUser` (`profiles.use-cases.ts:704`). As três
   * concordar é o que mantém leitura, autorização e escrita falando da mesma
   * coluna. MEDIDO: com só o ramo de membership, o e2e F12 caía — o admin do
   * harness opera sem header (bucket global), e `PUT /admin/users/:id/profile`
   * escreve `users.profile_id`. Ler a membership devolveva vazio, e a coluna
   * "Perfil atual" ficava "sem perfil" mesmo depois de atribuir.
   *
   * O filtro `profile: { tenantId: null }` é o do `findProfileId`: sem ele um
   * `users.profile_id` apontando para perfil de EMPRESA resolveria no bucket
   * global, que é o oposto do que a coluna promete.
   *
   * ⚠️ O DONO do critério é `tenancy/domain/perfil-efetivo.ts` (2026-10-29) —
   * o mesmo que o `findProfileId` e a visão de admin importam. O filtro Prisma
   * continua AQUI, e é de propósito: o filtro que ninguém pode esquecer
   * porque está no `where` é a forma como o repositório garante a DONA do
   * perfil. O que mora no dono é o PREDICADO — a regra escrita em TypeScript.
   */
  private async perfilEfetivoPorUsuario(
    userIds: readonly string[],
    tenantId: string | null,
  ): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    if (userIds.length === 0) return out;

    // ⚠️ pt-BR (achado 1) TODO userId ENTRA no mapa, mesmo sem perfil.
    //
    // A versão anterior preenchia o mapa só com quem casava no `findMany` — e o
    // filtro `profile: { is: { tenantId: null } }` exclui quem tem
    // `profile_id = NULL`, que é TODA conta criada pelo produto
    // (`provisionarEmpresaPropria` e `consumirEEntrar` gravam `profileId: null`).
    // Essa conta saía do mapa e voltava como `undefined`, que o contrato do port
    // diz ser "não pertence a esta empresa". O caso mais comum do produto
    // recebia a resposta de um caso raro.
    //
    // ⚠️ E o `deletedAt: null` sumiu de propósito. Ele contradizia o
    // `includeDeleted` da listagem logo acima: `GET /users?includeDeleted=true`
    // trazia o soft-deleted em `page.users` e o deixava fora do mapa, então a
    // API afirmava "sem vínculo" para quem tem perfil. O ramo de tenant nunca
    // filtrou — metade do método discordava da outra.

    if (tenantId === null) {
      // ⚠️ pt-BR (2ª revisão, achado 2) O filtro `profile: { tenantId: null }`
      // VOLTOU, e a versão anterior que o removeu estava errada de um jeito que
      // a leitura não pegou.
      //
      // O filtro não é só da AUTORIZAÇÃO. Removê-lo aqui para fazer o mapa ficar
      // completo (achado 1 da 1ª revisão) deixou a tela mostrar um perfil que
      // o sistema não reconhece. MEDIDO em Postgres 16 real, cenário alcançável
      // (admin de sistema pulando R1/R2 em `atribuirProfileAoUser`):
      //
      //   AUTORIZACAO (filtro tenant IS NULL) | NULL
      //   PROJECAO   (sem filtro, meu conserto) | gestor-acme
      //
      // O port promete que as três concordam. Elas discordavam.
      //
      // São DOIS problemas com uma correção só: o mapa precisava de todo id da
      // página, e o filtro precisava ficar. Duas consultas, não uma sem filtro.
      // Uma consulta basta: `userIds` JÁ é a página, e a listagem acima aplicou
      // o `includeDeleted`. Quem está no mapa é quem a listagem devolveu.
      // O filtro `tenantId: null` do perfil é o que faz o `null` significar
      // "sem perfil EFETIVO" em vez de "tem um perfil que a tela não deveria
      // mostrar" — e é o mesmo filtro do `findProfileId`.
      const rows = await comEscopoDeSistema((tx) =>
        tx.user.findMany({
          where: {
            id: { in: [...userIds] },
            OR: [{ profileId: null }, { profile: { is: { tenantId: null } } }],
          },
          select: { id: true, profileId: true },
        }),
      );

      const achados = new Map(rows.map((r) => [r.id, r.profileId]));
      // TODO id da página entra, com `null` para quem não casou — é o que o
      // achado 1 pedia.
      for (const id of userIds) out.set(id, achados.get(id) ?? null);
      return out;
    }

    const rows = await comEscopoDeEmpresa(this.prisma, tenantId, (tx) =>
      tx.tenantMembership.findMany({
        where: { userId: { in: [...userIds] }, tenantId },
        select: { userId: true, profileId: true },
      }),
    );

    // ⚠️ (achado 9) a guarda `if (!out.has(...))` saiu: o `@@unique([userId,
    // tenantId])` garante uma linha por usuário, e o filtro de `tenantId` já
    // fixou a empresa. A guarda sugeria que a duplicidade fosse possível, e
    // quem a lê a manteria liberal se um dia o filtro mudasse — sem índice
    // para justificar.
    const porUser = new Map(rows.map((r) => [r.userId, r.profileId]));
    for (const id of userIds) out.set(id, porUser.get(id) ?? null);
    return out;
  }

  /**
   * Snapshot defensivo do agregado (recupera fresh do banco para evitar
   * que mutações no agregado devolvido pelo caller afetem o que está
   * persistido). Espelha o `clone()` do InMemoryUserRepository.
   */
  private async loadSnapshot(tx: ClienteTransacional, id: string): Promise<User> {
    const row = await tx.user.findUnique({ where: { id } });
    if (row === null) {
      // Em teoria inalcançável: só chamamos após persistir. Se acontecer,
      // propaga como ConcurrencyException(expectedVersion=?, actual=null).
      throw new ConcurrencyException(-1, null);
    }
    return UserPrismaMapper.toDomain(row);
  }

  /**
   * pt-BR (#93.1 — RBAC, 2026-10-16): conta users ativos (não soft-
   * deleted) com o profileId atribuído. Usado por ProfileUseCases.
   * deletar() antes do DELETE na tabela `profiles` para devolver 409
   * com mensagem útil em vez de quebrar a FK onDelete: Restrict.
   */
  async countByProfile(profileId: string, tenantId: string | null): Promise<number> {
    return comEscopoDeEmpresa(this.prisma, tenantId, (tx) =>
      tx.user.count({
        where: { profileId, deletedAt: null },
      }),
    );
  }
}
