// apps/api/src/modules/mail/infrastructure/persistence/email-outbox-ed8.integration.spec.ts
//
// pt-BR (T5b — email transacional): a ED8 na PrÁTICA — a mutação e o email
// commitam JUNTO, ou nenhum dos dois.
//
// ⚠️ POR QUE ESTA SPEC EXISTE E NÃO É SÓ "O SAVE GRAVA O EMAIL":
//
// a ED8 diz que a mutação e o registro do efeito colateral são a MESMA
// transação. Uma implementação que gravasse a linha da outbox DEPOIS do
// commit da mutação passaria em qualquer teste que só olha "o email
// apareceu" — e perderia o email no crash entre o commit e a gravação.
//
// A prova são DOIS estados:
//   1. a mutação que dá CERTO tem a linha da outbox gravada (e a conta
//      gravada);
//   2. a mutação que FALHA NÃO tem linha de outbox — e é o que separa
//      "grava junto" de "grava depois": a linha é gravada DENTRO da
//      transação da mutação, e a transação que falha desfaz a linha junto
//      com a mutação.
//
// ⚠️ O HANDLER REAL É USADO: a spec sobe o `EventRegistry` com o handler de
// verdade (o de "conta criada"), e não um dublê. Um dublê mediria o dublê.

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../../test/testcontainers-helper.js';
import { UserUseCases } from '../../../users/application/user-use-cases.js';
import { PrismaUserRepository } from '../../../users/infrastructure/persistence/prisma-user.repository.js';
import { PrismaAuditService } from '../../../../shared/audit/infrastructure/prisma-audit.service.js';
import { AuditContext } from '../../../../shared/audit/domain/audit-context.vo.js';
import { AuditContextStore } from '../../../../shared/audit/shared/audit-context-store.js';
import { EventRegistry } from '../../../../shared/application/event-registry.js';
import { InMemoryEventPublisher } from '../../../../shared/infrastructure/events/in-memory-event-publisher.js';
import { handlerDeUsuarioCriado } from '../../application/handlers/user-created.handler.js';
import {
  FakePasswordHasher,
  SENHA_VALIDA,
} from '../../../../../test/fakes/fake-password-hasher.js';
import { tenancyQueNaoDeveSerChamado } from '../../../../../test/fakes/fake-tenancy-use-cases.js';

describe('a outbox e a mutação na MESMA transação (ED8)', () => {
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
    await cleanDatabase(ctx.prisma);

    // O REGISTRO com o handler de verdade — é ele que produz o
    // `PendingEmail[]` que o use case publica.
    const registro = new EventRegistry();
    registro.registrar('users.user.created.v2', handlerDeUsuarioCriado);

    sut = new UserUseCases(
      new PrismaUserRepository(prisma),
      new PrismaAuditService(prisma),
      new FakePasswordHasher(),
      tenancyQueNaoDeveSerChamado(),
      new InMemoryEventPublisher(registro),
    );
  });

  const ACTOR = '0190a8b6-aaaa-7bbb-7ccc-000000000001';
  const makeCtx = (): AuditContext =>
    new AuditContext({
      actorId: ACTOR,
      correlationId: 'corr-ed8',
      source: 'http',
      timestamp: new Date('2026-12-03T10:00:00.000Z'),
    });

  it('a conta criada tem a linha da outbox gravada — com o destinatário', async () => {
    const conta = await AuditContextStore.run(makeCtx(), () =>
      sut.criarUser(
        { nome: 'João da Silva', email: 'joao@empresa.com', senha: SENHA_VALIDA },
        null,
      ),
    );

    expect(conta.email).toBe('joao@empresa.com');

    const linhas = await prisma.emailOutbox.findMany();
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.template).toBe('usuario-criado');
    expect(linhas[0]?.recipientEmail).toBe('joao@empresa.com');
    expect(linhas[0]?.sentAt).toBeNull();
    expect(linhas[0]?.dispatchedAt).toBeNull();
  });

  it('a mutação que FALHA não deixa linha de outbox — nem conta', async () => {
    // A CONTA JÁ EXISTE: o e-mail duplicado é a recusa que o repo já mede
    // (409 EMAIL_IN_USE), e ela acontece DEPOIS do agregado ser criado — o
    // agregado já carrega o evento.
    await AuditContextStore.run(makeCtx(), () =>
      sut.criarUser(
        { nome: 'João da Silva', email: 'joao@empresa.com', senha: SENHA_VALIDA },
        null,
      ),
    );

    await expect(
      AuditContextStore.run(makeCtx(), () =>
        sut.criarUser({ nome: 'Outro João', email: 'joao@empresa.com', senha: SENHA_VALIDA }, null),
      ),
    ).rejects.toThrow();

    // A PROVA É O BANCO: uma única linha de outbox (a da PRIMEIRA conta), e
    // uma única conta. A segunda tentativa não deixou email — e nem podia:
    // a linha é gravada dentro da transação da mutação, e a mutação
    // falhou.
    expect(await prisma.emailOutbox.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
  });

  // ⚠️ O TESTE QUE DISTINGUE "MESMA TRANSAÇÃO" DE "DEPOIS DO COMMIT".
  //
  // As duas primeiras specs provam que o email SOME quando a mutação falha —
  // e isso aconteceria nos dois desenhos (na transação, o rollback desfaz a
  // linha; depois do commit, a linha nunca chegou a ser escrita).
  //
  // Este prova o CONTRÁRIO: a mutação é DESFEITA por uma falha que veio
  // DEPOIS da gravação do email. O email tem um id FIXO (o handler do spec
  // é um dublê que o devolve), e esse id já está na tabela — então a
  // gravação do email falha por chave primária duplicada. Se o email fosse
  // gravado DEPOIS do commit, a conta teria ficado criada; na MESMA
  // transação, ela não fica — e é isso que a ED8 exige.
  it('uma falha NA GRAVAÇÃO do email desfaz a mutação inteira', async () => {
    const ID_FIXO = '0190a8b6-1111-7bbb-8ccc-000000000001';

    // A linha que vai colidir: o mesmo id que o handler vai produzir.
    await prisma.emailOutbox.create({
      data: {
        id: ID_FIXO,
        template: 'pre-existente',
        recipientEmail: 'alguem@empresa.com',
        payload: {},
        createdAt: new Date('2026-12-03T09:00:00.000Z'),
      },
    });

    const registro = new EventRegistry();
    registro.registrar('users.user.created.v2', () => [
      {
        id: ID_FIXO,
        template: 'usuario-criado',
        destinatario: { email: 'joao@empresa.com', nome: 'João da Silva' },
        payload: {},
        criadoEm: new Date('2026-12-03T10:00:00.000Z'),
      },
    ]);
    const sutComIdFixo = new UserUseCases(
      new PrismaUserRepository(prisma),
      new PrismaAuditService(prisma),
      new FakePasswordHasher(),
      tenancyQueNaoDeveSerChamado(),
      new InMemoryEventPublisher(registro),
    );

    await expect(
      AuditContextStore.run(makeCtx(), () =>
        sutComIdFixo.criarUser(
          { nome: 'João da Silva', email: 'joao@empresa.com', senha: SENHA_VALIDA },
          null,
        ),
      ),
    ).rejects.toThrow();

    // A PROVA É O BANCO: a conta NÃO foi criada — a gravação do email
    // falhou DENTRO da transação da mutação, e a transação inteira
    // desfez. Sem a mesma transação, a conta estaria aqui.
    expect(await prisma.user.count()).toBe(0);
    // E a linha que colidiu continua a MESMA (a gravação que falhou não a
    // alterou).
    const linhas = await prisma.emailOutbox.findMany();
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.template).toBe('pre-existente');
  });
});
