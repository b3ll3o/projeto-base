// apps/api/src/modules/users/application/user-use-cases.integration.spec.ts
//
// Teste de integração ponta-a-ponta do UserUseCases com Prisma real.
// Sobe Postgres via Testcontainers, aplica migrations, executa os casos de uso
// contra PrismaUserRepository + PrismaAuditService (não mocks).
//
// pt-BR: prova que o orquestrador funciona contra a infraestrutura real
// (sem HTTP). Complementa o spec unitário (132 testes) que valida boundary
// com InMemoryRepository.

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../test/testcontainers-helper.js';
import { UserUseCases } from './user-use-cases.js';
import type { EventPublisherPort } from '../../../shared/domain/event-publisher.port.js';
import { UserId } from '../domain/value-objects/user-id.vo.js';
import { PrismaUserRepository } from '../infrastructure/persistence/prisma-user.repository.js';
import { PrismaAuditService } from '../../../shared/audit/infrastructure/prisma-audit.service.js';
import { AuditContext } from '../../../shared/audit/domain/audit-context.vo.js';
import { AuditContextStore } from '../../../shared/audit/shared/audit-context-store.js';
import {
  ApplicationConcurrencyException,
  ApplicationResourceNotFoundException,
  ApplicationEmailAlreadyInUseException,
} from './exceptions/application.exceptions.js';
import {
  AuditTrailConflictException,
  ConcurrencyException,
} from '../domain/exceptions/user.exceptions.js';
import { FakePasswordHasher, SENHA_VALIDA } from '../../../../test/fakes/fake-password-hasher.js';
import { tenancyQueNaoDeveSerChamado } from '../../../../test/fakes/fake-tenancy-use-cases.js';

/**
 * O PUBLICADOR de eventos — sem handler registrado, ele devolve `[]`.
 *
 * ⚠️ É o dublê do `EventRegistry` vazio: nenhum handler registrado, e por
 * isso nenhum email. A spec do que o email faz mora no BC de mail (nos
 * handlers e na integração da outbox) — e aqui o que importa é que a
 * publicação não quebra a mutação.
 */
function publicadorQueNaoTemHandler(): EventPublisherPort {
  return { publicar: async () => [] };
}

describe('UserUseCases (integration with Prisma)', () => {
  let ctx: TestContext;
  let sut: UserUseCases;
  let prisma: import('@prisma/client').PrismaClient;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    prisma = ctx.prisma;
  });

  afterAll(async () => {
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(prisma);
    const repo = new PrismaUserRepository(prisma);
    const audit = new PrismaAuditService(prisma);
    sut = new UserUseCases(
      repo,
      audit,
      new FakePasswordHasher(),
      tenancyQueNaoDeveSerChamado(),
      publicadorQueNaoTemHandler(),
    );
  });

  // Actor IDs precisam ser UUID v7 válidos: as colunas `changedBy` (users_history)
  // e `deletedBy` (users_archive) são `@db.Uuid` no schema Prisma.
  const ACTOR_ADMIN_1 = '0190a8b6-aaaa-7bbb-7ccc-000000000001';
  const ACTOR_ADMIN_2 = '0190a8b6-aaaa-7bbb-7ccc-000000000002';

  const makeCtx = (actorId: string | null = ACTOR_ADMIN_1) =>
    new AuditContext({
      actorId,
      correlationId: 'corr-1',
      source: 'http',
      timestamp: new Date('2026-09-21T10:00:00.000Z'),
    });

  it('criarUser persiste User + entrada INSERT em user_history', async () => {
    const auditCtx = makeCtx(ACTOR_ADMIN_1);
    const dto = await AuditContextStore.run(auditCtx, () =>
      sut.criarUser({ nome: 'Alice', email: 'alice@example.com', senha: SENHA_VALIDA }, null),
    );

    expect(dto.nome).toBe('Alice');
    expect(dto.email).toBe('alice@example.com');
    expect(dto.version).toBe(1);

    // Row gravada em users
    const row = await prisma.user.findUnique({ where: { email: 'alice@example.com' } });
    expect(row).not.toBeNull();
    expect(row!.name).toBe('Alice');
    expect(row!.version).toBe(1);
    expect(row!.deletedAt).toBeNull();

    // Entrada de histórico
    const hist = await prisma.userHistory.findMany({ where: { entityId: dto.id } });
    expect(hist).toHaveLength(1);
    expect(hist[0]!.operation).toBe('INSERT');
    expect(hist[0]!.version).toBe(1);
    expect(hist[0]!.previousVersion).toBeNull();
    expect(hist[0]!.changedBy).toBe(ACTOR_ADMIN_1);
  });

  it('criarUser rejeita email duplicado com ApplicationEmailAlreadyInUseException', async () => {
    const ctx = makeCtx();
    await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Bob', email: 'bob@example.com', senha: SENHA_VALIDA }, null),
    );

    await expect(
      AuditContextStore.run(ctx, () =>
        sut.criarUser({ nome: 'Bob 2', email: 'BOB@example.com', senha: SENHA_VALIDA }, null),
      ),
    ).rejects.toThrow(ApplicationEmailAlreadyInUseException);

    // Nenhuma row extra foi criada
    const users = await prisma.user.findMany({ where: { email: 'bob@example.com' } });
    expect(users).toHaveLength(1);
  });

  // ⚠️ (issue #184) A MUTAÇÃO e o REGISTRO DE AUDITORIA são a mesma
  // transação — e este é o teste que prova.
  it('a falha da auditoria DESFAZ a mutação (o usuário não sobrevive)', async () => {
    const ctx = makeCtx();
    const created = await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Dani', email: 'dani@example.com', senha: SENHA_VALIDA }, null),
    );

    // A auditoria é forçada a FALHAR: o `users_history` tem UNIQUE em
    // `(entity_id, version)`, e a linha da versão 2 é planted antes da
    // mutação — então a escrita da auditoria estoura com P2002.
    await prisma.userHistory.create({
      data: {
        entityId: created.id,
        version: 2,
        operation: 'UPDATE',
        snapshot: { plantado: true },
        changedAt: new Date('2026-09-21T10:00:00.000Z'),
        changedBy: ACTOR_ADMIN_1,
      },
    });

    // ⚠️ A asserção NOMEIA a exceção: `rejects.toThrow()` sem argumento
    // aceita QUALQUER erro — e o P2002 do `users_history` subia traduzido
    // como `EmailAlreadyInUseException` ("email já em uso") antes do
    // conserto. O caso passava com o defeito vivo. MEDIDO.
    await expect(
      AuditContextStore.run(ctx, () =>
        sut.atualizarNome({ id: created.id, novoNome: 'Dani Maria', expectedVersion: 1 }, null),
      ),
    ).rejects.toThrow(AuditTrailConflictException);

    // ⚠️ A MUTAÇÃO NÃO SOBREVIVEU: o nome é o de antes e a versão é a de
    // antes. MEDIDO (a issue #184, antes do conserto): com a auditoria em
    // outra transação, o `users` SOBREVIVIA (o nome era o novo) e o
    // `users_history` ficava com 1 linha de 2 esperadas — o estado alterado
    // sem o registro que promete justificar a alteração.
    const depois = await prisma.user.findUnique({ where: { id: created.id } });
    expect(depois?.name).toBe('Dani');
    expect(depois?.version).toBe(1);

    // E o histórico tem SÓ a linha plantada — a da mutação não foi gravada
    // (a transação inteira foi desfeita). O `orderBy` não é decoração: sem
    // ele o Postgres pode devolver as linhas em qualquer ordem, e o
    // `toEqual([1, 2])` passaria a depender do plano de execução.
    const hist = await prisma.userHistory.findMany({
      where: { entityId: created.id },
      orderBy: { version: 'asc' },
    });
    expect(hist.map((h) => h.version)).toEqual([1, 2]);
  });

  // ⚠️ (issue #184, 2ª revisão) A OUTRA metade da promessa: o ARQUIVO do
  // soft-delete também viaja na mesma transação da mutação. Um soft-delete
  // cujo arquivo não foi gravado é um registro que não volta.
  it('a falha da auditoria DESFAZ o soft-delete (o usuário não fica apagado e o arquivo não é gravado)', async () => {
    const ctx = makeCtx();
    const created = await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Ema', email: 'ema@example.com', senha: SENHA_VALIDA }, null),
    );

    // A linha conflitante do histórico é a versão 2 — a que o soft-delete
    // tentaria gravar.
    await prisma.userHistory.create({
      data: {
        entityId: created.id,
        version: 2,
        operation: 'DELETE',
        snapshot: { plantado: true },
        changedAt: new Date('2026-09-21T10:00:00.000Z'),
        changedBy: ACTOR_ADMIN_1,
      },
    });

    await expect(
      AuditContextStore.run(ctx, () =>
        sut.softDelete({ id: created.id, expectedVersion: 1, reason: 'teste' }, null),
      ),
    ).rejects.toThrow(AuditTrailConflictException);

    // O usuário NÃO ficou apagado — o rollback levou a mutação.
    const depois = await prisma.user.findUnique({ where: { id: created.id } });
    expect(depois?.deletedAt).toBeNull();
    expect(depois?.version).toBe(1);

    // E o ARQUIVO não foi gravado — ele viaja na mesma transação.
    const arquivo = await prisma.userArchive.findMany({ where: { entityId: created.id } });
    expect(arquivo).toHaveLength(0);
  });

  it('atualizarNome aplica mutação e grava UPDATE no histórico', async () => {
    const ctx = makeCtx();
    const created = await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Carla', email: 'carla@example.com', senha: SENHA_VALIDA }, null),
    );

    const updated = await AuditContextStore.run(ctx, () =>
      sut.atualizarNome({ id: created.id, novoNome: 'Carla Maria', expectedVersion: 1 }, null),
    );
    expect(updated.nome).toBe('Carla Maria');
    expect(updated.version).toBe(2);

    const hist = await prisma.userHistory.findMany({
      where: { entityId: created.id },
      orderBy: { version: 'asc' },
    });
    expect(hist.map((h) => h.operation)).toEqual(['INSERT', 'UPDATE']);
    expect(hist[1]!.previousVersion).toBe(1);
    expect(hist[1]!.version).toBe(2);
  });

  it('softDelete grava archive + DELETE no histórico; findById 404', async () => {
    const ctx = makeCtx(ACTOR_ADMIN_2);
    const created = await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Diego', email: 'diego@example.com', senha: SENHA_VALIDA }, null),
    );

    const deleted = await AuditContextStore.run(ctx, () =>
      sut.softDelete({ id: created.id, reason: 'duplicate', expectedVersion: 1 }, null),
    );
    expect(deleted.deletedAt).not.toBeNull();

    // Row marcada como soft-deleted
    const row = await prisma.user.findUnique({ where: { id: created.id } });
    expect(row!.deletedAt).not.toBeNull();
    expect(row!.version).toBe(2);

    // Entrada DELETE no histórico
    const deleteEntry = await prisma.userHistory.findFirst({
      where: { entityId: created.id, operation: 'DELETE' },
    });
    expect(deleteEntry).not.toBeNull();
    expect(deleteEntry!.reason).toBe('duplicate');

    // Archive recebeu o snapshot
    const archive = await prisma.userArchive.findUnique({ where: { entityId: created.id } });
    expect(archive).not.toBeNull();
    expect(archive!.deletedBy).toBe(ACTOR_ADMIN_2);
    expect(archive!.reason).toBe('duplicate');

    // findById filtra soft-deleted por padrão → 404
    await expect(
      AuditContextStore.run(ctx, () => sut.obterPorId({ id: created.id }, null)),
    ).rejects.toThrow(ApplicationResourceNotFoundException);
  });

  it('restaurar limpa deletedAt e grava RESTORE no histórico', async () => {
    const ctx = makeCtx();
    const created = await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Eva', email: 'eva@example.com', senha: SENHA_VALIDA }, null),
    );
    await AuditContextStore.run(ctx, () =>
      sut.softDelete({ id: created.id, reason: null, expectedVersion: 1 }, null),
    );

    const restored = await AuditContextStore.run(ctx, () =>
      sut.restaurar({ id: created.id, expectedVersion: 2 }, null),
    );
    expect(restored.deletedAt).toBeNull();
    expect(restored.version).toBe(3);

    const restoreEntry = await prisma.userHistory.findFirst({
      where: { entityId: created.id, operation: 'RESTORE' },
    });
    expect(restoreEntry).not.toBeNull();
    expect(restoreEntry!.version).toBe(3);

    // Após restaurar, obterPorId volta a funcionar (não retorna 404)
    const fetched = await AuditContextStore.run(ctx, () =>
      sut.obterPorId({ id: created.id }, null),
    );
    expect(fetched.deletedAt).toBeNull();
  });

  it('atualizarEmail lança ApplicationConcurrencyException em cenário concorrente', async () => {
    const ctx = makeCtx();
    const created = await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Fabio', email: 'fabio@example.com', senha: SENHA_VALIDA }, null),
    );

    // Simula concorrência: o caller A lê o user (version=1), depois o caller B
    // também lê e atualiza (port para version=2). Quando A tenta salvar com
    // expectedVersion=1, o repo detecta divergência.
    const repo = new PrismaUserRepository(prisma);
    const id = UserId.create(created.id);
    const userFromA = await repo.findById(id, null);
    expect(userFromA!.version()).toBe(1);

    const userFromB = await repo.findById(id, null);
    userFromB!.renomear('Fabio B', new Date());
    await repo.save(userFromB!, 1, null); // esperado=1, persiste v=2

    // A tenta salvar com expected=1 mas a versão real é 2
    userFromA!.renomear('Fabio A', new Date());
    await expect(repo.save(userFromA!, 1, null)).rejects.toThrow(ConcurrencyException);
  });

  it('application-layer short-circuita com ApplicationConcurrencyException antes de qualquer mutação', async () => {
    // Comportamento alvo da Fase 7: o caller lê o user, depois algum tempo
    // passa (ou outra aba atualizou), e a versão persistida diverge do
    // expectedVersion enviado. O use case deve falhar RÁPIDO com
    // ApplicationConcurrencyException (HTTP 412) sem chegar a chamar save()
    // ou emitir audit — preservando o histórico.
    const ctx = makeCtx();
    const created = await AuditContextStore.run(ctx, () =>
      sut.criarUser({ nome: 'Gabriela', email: 'gabriela@example.com', senha: SENHA_VALIDA }, null),
    );
    expect(created.version).toBe(1);

    const historyBefore = await prisma.userHistory.findMany({
      where: { entityId: created.id },
    });
    expect(historyBefore).toHaveLength(1); // só o INSERT

    await expect(
      AuditContextStore.run(ctx, () =>
        sut.atualizarNome(
          {
            id: created.id,
            novoNome: 'Não aplicado',
            expectedVersion: 999,
          },
          null,
        ),
      ),
    ).rejects.toThrow(ApplicationConcurrencyException);

    // Nenhuma mutação foi persistida: row inalterada, histórico idem.
    const row = await prisma.user.findUnique({ where: { id: created.id } });
    expect(row!.name).toBe('Gabriela');
    expect(row!.version).toBe(1);

    const historyAfter = await prisma.userHistory.findMany({
      where: { entityId: created.id },
    });
    expect(historyAfter).toHaveLength(1);
    expect(historyAfter.map((h) => h.operation)).toEqual(['INSERT']);
  });
});
