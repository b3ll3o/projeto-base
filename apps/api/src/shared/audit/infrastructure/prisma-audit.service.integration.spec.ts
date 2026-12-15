// apps/api/src/shared/audit/infrastructure/prisma-audit.service.integration.spec.ts
//
// Testes de integração do PrismaAuditService usando Testcontainers.
//
// - Sobe postgres:16-alpine no beforeAll (container compartilhado via singleFork)
// - Aplica migrations Prisma via `prisma migrate deploy`
// - Trunca tabelas entre testes (cleanDatabase)
// - Cobre o contrato do AuditServicePort:
//   - record() insere em users_history com metadata do ctx
//   - listHistory() filtra por entityId e pagina por cursor (id)
//   - getHistoryEntry() lookup por composite unique (entityId, version)
//   - archive() faz upsert por entityId (substitui version/snapshot/metadata)
//   - listArchive() pagina por cursor (id); getArchiveEntry() lookup por entityId
//
// pt-BR: orderBy `version asc` em users_history é estável porque (entityId,
// version) é unique — não empata. Para archive usamos `deletedAt desc`, e o
// id UUID como tiebreaker implícito. Todos os entityId/actorId são UUIDs v7
// válidos porque as colunas Prisma são `@db.Uuid`.

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { PrismaClient } from '@prisma/client';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../test/testcontainers-helper.js';
import { PrismaAuditService } from './prisma-audit.service.js';
import { AuditContext } from '../domain/audit-context.vo.js';
import { AuditCursorInvalidoException } from '../domain/audit.exceptions.js';
import { uriComoPapelDeRuntime } from '../../infrastructure/prisma/papel-de-runtime.js';
import { abrirEscopo } from '../../infrastructure/prisma/escopo.js';
import { HASH_REAL } from '../../../../test/fakes/fake-password-hasher.js';

describe('PrismaAuditService (Testcontainers)', () => {
  let ctx: TestContext;
  let svc: PrismaAuditService;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
  });

  afterAll(async () => {
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
    svc = new PrismaAuditService(ctx.prisma);
  });

  const ACTOR_1 = '0190a8b6-aaaa-7bbb-9ccc-000000000001';
  const ACTOR_A = '0190a8b6-aaaa-7bbb-9ccc-00000000000a';
  const ACTOR_B = '0190a8b6-aaaa-7bbb-9ccc-00000000000b';
  const ENTITY_U1 = '0190a8b6-1234-7abc-9def-000000000001';
  const ENTITY_U2 = '0190a8b6-1234-7abc-9def-000000000002';
  const ENTITY_A = '0190a8b6-1234-7abc-9def-00000000000a';
  const ENTITY_B = '0190a8b6-1234-7abc-9def-00000000000b';
  const ENTITY_C = '0190a8b6-1234-7abc-9def-00000000000c';
  const ENTITY_MISSING = '0190a8b6-1234-7abc-9def-0000000000ff';

  const ctxAudit = (
    actorId: string | null = ACTOR_1,
    quando = '2026-09-21T10:00:00Z',
  ): AuditContext =>
    new AuditContext({
      actorId,
      correlationId: 'corr-1',
      source: 'http',
      timestamp: new Date(quando),
    });

  // pt-BR (Fase 10+): os testes deste escopo usam `ctx.prisma`, que é o DONO e
  // ignora RLS — logo o 2º argumento das leituras não muda o resultado deles.
  // `null` (bucket de SISTEMA) é o valor honesto para "sem escopo em jogo".
  const SISTEMA = null;

  it('record insere em user_history com metadata do ctx', async () => {
    await svc.record(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        operation: 'INSERT',
        previousVersion: null,
        newVersion: 1,
        snapshot: { id: ENTITY_U1, email: 'a@b.com' },
      },
      ctxAudit(ACTOR_1),
    );

    const row = await ctx.prisma.userHistory.findFirst({});
    expect(row).not.toBeNull();
    expect(row!.operation).toBe('INSERT');
    expect(row!.version).toBe(1);
    expect(row!.previousVersion).toBeNull();
    expect(row!.changedBy).toBe(ACTOR_1);
    expect(row!.snapshot).toEqual({ id: ENTITY_U1, email: 'a@b.com' });
  });

  it('listHistory filtra por entityId e pagina por cursor', async () => {
    const baseCtx = ctxAudit();
    for (let v = 1; v <= 5; v++) {
      await svc.record(
        {
          entityName: 'User',
          entityId: ENTITY_U1,
          operation: v === 1 ? 'INSERT' : 'UPDATE',
          previousVersion: v === 1 ? null : v - 1,
          newVersion: v,
          snapshot: { id: ENTITY_U1, v },
        },
        baseCtx,
      );
    }
    await svc.record(
      {
        entityName: 'User',
        entityId: ENTITY_U2,
        operation: 'INSERT',
        previousVersion: null,
        newVersion: 1,
        snapshot: { id: ENTITY_U2 },
      },
      baseCtx,
    );

    const page1 = await svc.listHistory(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        limit: 2,
      },
      SISTEMA,
    );
    expect(page1.entries).toHaveLength(2);
    expect(page1.entries.map((e) => e.version)).toEqual([1, 2]);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await svc.listHistory(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        cursor: page1.nextCursor,
        limit: 2,
      },
      SISTEMA,
    );
    expect(page2.entries.map((e) => e.version)).toEqual([3, 4]);
    expect(page2.nextCursor).not.toBeNull();

    const page3 = await svc.listHistory(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        cursor: page2.nextCursor,
        limit: 2,
      },
      SISTEMA,
    );
    expect(page3.entries).toHaveLength(1);
    expect(page3.entries[0]?.version).toBe(5);
    expect(page3.nextCursor).toBeNull();
  });

  // ─────────── a ordem descendente, o LIMIT e o cursor dentro da entidade ───────────

  it('a ordem `desc` traz a versão mais recente PRIMEIRO — e o cursor anda com ela', async () => {
    const contexto = ctxAudit();
    for (let v = 1; v <= 5; v++) {
      await svc.record(
        {
          entityName: 'User',
          entityId: ENTITY_U1,
          operation: v === 1 ? 'INSERT' : 'UPDATE',
          previousVersion: v === 1 ? null : v - 1,
          newVersion: v,
          snapshot: { id: ENTITY_U1, v },
        },
        contexto,
      );
    }

    const pagina = await svc.listHistory(
      { entityName: 'User', entityId: ENTITY_U1, limit: 2, ordem: 'desc' },
      SISTEMA,
    );

    // ⚠️ A ordem é do INPUT porque o cursor anda com ela: com a ordem
    // invertida, o cursor aponta para as versões MAIS ANTIGAS — e é por isso
    // que a tela do admin pôde mostrar a mais recente primeiro.
    expect(pagina.entries.map((e) => e.version)).toEqual([5, 4]);
    expect(pagina.nextCursor).not.toBeNull();

    const pagina2 = await svc.listHistory(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        cursor: pagina.nextCursor,
        limit: 2,
        ordem: 'desc',
      },
      SISTEMA,
    );
    expect(pagina2.entries.map((e) => e.version)).toEqual([3, 2]);
  });

  it('o cursor de OUTRA trilha é INVÁLIDO — e não uma página errada', async () => {
    const contexto = ctxAudit();
    await svc.record(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        operation: 'INSERT',
        previousVersion: null,
        newVersion: 1,
        snapshot: { id: ENTITY_U1 },
      },
      contexto,
    );
    await svc.record(
      {
        entityName: 'User',
        entityId: ENTITY_U2,
        operation: 'INSERT',
        previousVersion: null,
        newVersion: 1,
        snapshot: { id: ENTITY_U2 },
      },
      contexto,
    );

    const doOutro = await ctx.prisma.userHistory.findFirstOrThrow({
      where: { entityId: ENTITY_U2 },
      select: { id: true },
    });

    // ⚠️ O cursor de outra trilha NÃO pode devolver uma página de outra
    // trilha — e a resposta é a MESMA para "não existe" e para "é de outra
    // trilha": nada que diga se aquele id existe.
    //
    // ⚠️ MEDIDO 2026-11-17 contra a implementação ANTERIOR (a do
    // `cursor: { id }` do Prisma): o sintoma dependia de a versão alheia cair
    // dentro do range pedido — com ela ACIMA da pedida, a página vinha
    // VAZIA; com ela abaixo, vinha uma página ERRADA. As duas saídas são
    // ruins, e a que o banco devolve é o que a query decide.
    await expect(
      svc.listHistory(
        { entityName: 'User', entityId: ENTITY_U1, cursor: doOutro.id, limit: 10 },
        SISTEMA,
      ),
    ).rejects.toThrow(AuditCursorInvalidoException);
  });

  it('a página usa LIMIT e o cursor é resolvido DENTRO da entidade — sem subselect', async () => {
    const contexto = ctxAudit();
    for (let v = 1; v <= 5; v++) {
      await svc.record(
        {
          entityName: 'User',
          entityId: ENTITY_U1,
          operation: v === 1 ? 'INSERT' : 'UPDATE',
          previousVersion: v === 1 ? null : v - 1,
          newVersion: v,
          snapshot: { id: ENTITY_U1, v },
        },
        contexto,
      );
    }

    // ⚠️ O QUE ESTE TESTE MEDE É O QUE MUDOU — e não o `LIMIT`, que já
    // existia (a implementação anterior tinha `take: limit + 1`, e o Prisma
    // emite o `LIMIT`). O que mudou foi o CURSOR: ele deixou de ser o
    // `cursor: { id }` do Prisma (que vira um subselect SEM filtro de
    // entidade) e passou a ser resolvido dentro da entidade, com um RANGE de
    // `version`.
    //
    // A medição é do SQL REAL — e ela precisa de um escopo de EMPRESA, porque
    // o bucket de SISTEMA abre a CREDENCIAL de sistema (um client próprio, que
    // não é o cliente instrumentado aqui).
    const prismaComLog = new PrismaClient({
      datasourceUrl: ctx.uriDoBanco,
      log: [{ emit: 'event', level: 'query' }],
    });
    const sqls: string[] = [];
    prismaComLog.$on('query', (evento) => {
      if (evento.query.includes('users_history')) sqls.push(evento.query);
    });

    try {
      const svcComLog = new PrismaAuditService(prismaComLog);
      const primeira = await svcComLog.listHistory(
        { entityName: 'User', entityId: ENTITY_U1, limit: 2 },
        '0190a8b6-1234-7abc-9def-0000000000aa',
      );
      // E a SEGUNDA página — a que tem o cursor (o range de `version`).
      await svcComLog.listHistory(
        {
          entityName: 'User',
          entityId: ENTITY_U1,
          cursor: primeira.nextCursor,
          limit: 2,
        },
        '0190a8b6-1234-7abc-9def-0000000000aa',
      );
    } finally {
      await prismaComLog.$disconnect();
    }

    // ⚠️ A query da PÁGINA tem `LIMIT` e filtra por ENTIDADE.
    const paginaSemCursor = sqls.find((q) => q.includes('LIMIT') && q.includes('entity_id'));
    expect(paginaSemCursor).toBeDefined();

    // ⚠️ E A PÁGINA COM CURSOR TEM `LIMIT` — e a implementação anterior NÃO
    // tinha: a tradução do `cursor: { id }` do Prisma emitia a query com
    // `OFFSET` e SEM `LIMIT`, e o banco trazia a trilha inteira para a
    // página devolver `limit` linhas. MEDIDO no SQL real: a query do cursor
    // antigo era `... ORDER BY "version" ASC OFFSET $3` — sem `LIMIT`.
    const paginaComCursor = sqls.find((q) => /"version"\s*[<>]/.test(q));
    expect(paginaComCursor).toBeDefined();
    expect(paginaComCursor).toContain('LIMIT');

    // ⚠️ E NENHUMA query tem subselect sobre a própria tabela: era a
    // assinatura do `cursor: { id }` do Prisma — e o subselect NÃO filtrava
    // por entidade (o cursor de outra trilha vinha de uma versão alheia).
    // ESTE é o assert que distingue a implementação nova da antiga: com a
    // antiga, a segunda página referenciava a tabela DUAS vezes.
    const comSubselect = sqls.filter(
      (q) => (q.match(/FROM "[^"]+"\."users_history"/g) ?? []).length > 1,
    );
    expect(comSubselect).toHaveLength(0);

    // ⚠️ E o cursor é resolvido por uma query que filtra por ID **E** por
    // ENTIDADE — a conferência é do BANCO, e não do JavaScript.
    expect(sqls.some((q) => q.includes('"id"') && q.includes('entity_id'))).toBe(true);
  });

  it('getHistoryEntry retorna entrada específica via composite unique (entityId, version)', async () => {
    await svc.record(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        operation: 'INSERT',
        previousVersion: null,
        newVersion: 1,
        snapshot: { a: 1 },
      },
      ctxAudit(),
    );

    const found = await svc.getHistoryEntry(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        version: 1,
      },
      SISTEMA,
    );
    expect(found).not.toBeNull();
    expect(found?.version).toBe(1);
    expect(found?.snapshot).toEqual({ a: 1 });

    const missing = await svc.getHistoryEntry(
      {
        entityName: 'User',
        entityId: ENTITY_U1,
        version: 99,
      },
      SISTEMA,
    );
    expect(missing).toBeNull();
  });

  it('archive insere; segunda chamada faz upsert (substitui)', async () => {
    const ctx1 = ctxAudit(ACTOR_A);
    await svc.archive({
      entityName: 'User',
      entityId: ENTITY_U1,
      version: 4,
      snapshot: { id: ENTITY_U1, v: 4 },
      ctx: ctx1,
    });
    let row = await ctx.prisma.userArchive.findFirst({ where: { entityId: ENTITY_U1 } });
    expect(row).not.toBeNull();
    expect(row!.version).toBe(4);
    expect(row!.deletedBy).toBe(ACTOR_A);
    expect(row!.reason).toBeNull();

    const ctx2 = ctxAudit(ACTOR_B);
    await svc.archive({
      entityName: 'User',
      entityId: ENTITY_U1,
      version: 5,
      snapshot: { id: ENTITY_U1, v: 5 },
      reason: 're-archive after restore',
      ctx: ctx2,
    });
    row = await ctx.prisma.userArchive.findFirst({ where: { entityId: ENTITY_U1 } });
    expect(row!.version).toBe(5);
    expect(row!.deletedBy).toBe(ACTOR_B);
    expect(row!.reason).toBe('re-archive after restore');

    const total = await ctx.prisma.userArchive.count();
    expect(total).toBe(1);
  });

  it('listArchive pagina por cursor; getArchiveEntry retorna null quando ausente', async () => {
    // ⚠️ CADA ARQUIVO COM O SEU INSTANTE — a ordem do archive é por
    // `deletedAt` (e o `id` é o desempate): com o mesmo instante, a ordem
    // seria a do desempate — e o `id` do archive é um uuid aleatório, o que
    // tornaria a afirmação do spec dependente da sorte.
    for (const [id, quando] of [
      [ENTITY_A, '2026-09-21T10:00:00Z'],
      [ENTITY_B, '2026-09-21T11:00:00Z'],
      [ENTITY_C, '2026-09-21T12:00:00Z'],
    ] as const) {
      await svc.archive({
        entityName: 'User',
        entityId: id,
        version: 1,
        snapshot: { id },
        ctx: ctxAudit(ACTOR_1, quando),
      });
    }

    const page1 = await svc.listArchive({ entityName: 'User', limit: 2 }, SISTEMA);
    expect(page1.entries).toHaveLength(2);
    // A ordem é por `deletedAt` DECRESCENTE — e o `c` (o mais recente) vem
    // primeiro.
    expect(page1.entries.map((e) => e.entityId)).toEqual([ENTITY_C, ENTITY_B]);
    expect(page1.nextCursor).not.toBeNull();

    const found = await svc.getArchiveEntry({ entityName: 'User', entityId: ENTITY_A }, SISTEMA);
    expect(found).not.toBeNull();
    expect(found?.entityId).toBe(ENTITY_A);

    const missing = await svc.getArchiveEntry(
      { entityName: 'User', entityId: ENTITY_MISSING },
      SISTEMA,
    );
    expect(missing).toBeNull();
  });

  // ⚠️ A SEGUNDA PÁGINA DO ARCHIVE — e o caminho do cursor nunca era medido
  // (MEDIDO 2026-11-17 na revisão do PR #171: a spec só buscava a página 1).
  // O `cursor: { id }` do Prisma emitia `WHERE deleted_at <= (SELECT
  // deleted_at …) ORDER BY deleted_at DESC OFFSET $2` — SEM `LIMIT` (o archive
  // inteiro atravessava a rede) e com o limite em `deleted_at`, que NÃO É
  // ÚNICO (um empate com o `OFFSET` pula uma linha arbitrária).
  it('a segunda página do archive vem pelo RANGE (e não pelo cursor do Prisma)', async () => {
    // ⚠️ Cada arquivo COM O SEU INSTANTE — o `deleted_at` é a ordem, e o
    // `id` é o desempate (com o mesmo instante, a ordem seria a do
    // desempate — e o id do archive é um uuid aleatório).
    for (const [id, quando] of [
      [ENTITY_A, '2026-09-21T10:00:00.000Z'],
      [ENTITY_B, '2026-09-21T11:00:00.000Z'],
      [ENTITY_C, '2026-09-21T12:00:00.000Z'],
    ] as const) {
      await svc.archive({
        entityName: 'User',
        entityId: id,
        version: 1,
        snapshot: { id },
        ctx: ctxAudit(ACTOR_1, quando),
      });
    }

    const page1 = await svc.listArchive({ entityName: 'User', limit: 2 }, SISTEMA);
    expect(page1.entries.map((e) => e.entityId)).toEqual([ENTITY_C, ENTITY_B]);
    expect(page1.nextCursor).not.toBeNull();

    // A SEGUNDA página: a que ficou de fora — e nenhuma linha se repete nem
    // some.
    const page2 = await svc.listArchive(
      { entityName: 'User', limit: 2, cursor: page1.nextCursor },
      SISTEMA,
    );
    expect(page2.entries.map((e) => e.entityId)).toEqual([ENTITY_A]);
    expect(page2.nextCursor).toBeNull();
  });

  // ─────────── Fase 10+: a auditoria como diretório de uuids cross-tenant ───────────
  //
  // MEDIDO 2026-10-17: `users_history.entity_id` e `users_archive.entity_id` são
  // o **uuid do usuário** — `user-use-cases.ts` grava `entityId: ev.aggregateId`,
  // que é o id do agregado `User`. As duas tabelas eram legíveis por qualquer
  // sessão `app_runtime`, e como `memberships_insercao` é
  // `WITH CHECK (no_escopo_atual(tenant_id, false))` — que confere o `tenant_id`
  // e NUNCA o `user_id` — ler um `entity_id` alheio e se auto-conceder uma
  // membership abria o `password_hash` dele. A cadeia inteira está na §3 da
  // migration `20261020000001`.
  //
  // Este bloco é o ÚNICO lugar do repo onde a auditoria fala com um papel sem
  // BYPASSRLS. Todo o resto do arquivo usa `ctx.prisma`, que é o DONO e ignora
  // RLS — então os testes acima continuariam verdes com a escalada aberta. É o
  // mesmo furo que a §4.1 documentou: verde porque o sujeito não tem dente.
  describe('com a sessão da aplicação (as policies valem)', () => {
    const ACME = '0190a8b6-0000-7000-8000-0000000000ac';
    const GLOBEX = '0190a8b6-0000-7000-8000-00000000000b';
    const ALICE = '0190a8b6-1111-7111-8111-000000000001';
    const BOB = '0190a8b6-2222-7222-8222-000000000002';

    let runtime: InstanceType<typeof import('@prisma/client').PrismaClient>;
    let app: PrismaAuditService;

    const ctxDoEscopo = (actorId: string | null, tenantId: string | null): AuditContext =>
      new AuditContext({
        actorId,
        correlationId: 'corr-10',
        source: 'http',
        timestamp: new Date('2026-10-20T10:00:00Z'),
        tenantId,
      });

    beforeAll(async () => {
      const { PrismaClient } = await import('@prisma/client');
      runtime = new PrismaClient({
        datasourceUrl: uriComoPapelDeRuntime(ctx.uriDoBanco, ctx.senhaDoPapel),
      });
    });

    afterAll(async () => {
      await runtime.$disconnect();
    });

    beforeEach(async () => {
      await cleanDatabase(ctx.prisma);
      // Duas empresas com um membro cada: o menor fixture que separa "meu" de
      // "alheio" sem introduzir nenhuma variável extra.
      await ctx.prisma.tenant.createMany({
        data: [
          { id: ACME, name: 'ACME', slug: 'acme-aud' },
          { id: GLOBEX, name: 'GLOBEX', slug: 'globex-aud' },
        ],
      });
      await ctx.prisma.user.createMany({
        data: [
          {
            id: ALICE,
            name: 'Alice',
            email: 'alice@acme.dev',
            passwordHash: HASH_REAL,
            version: 1,
          },
          { id: BOB, name: 'Bob', email: 'bob@globex.dev', passwordHash: HASH_REAL, version: 1 },
        ],
      });
      const [perfilAcme, perfilGlobex] = await Promise.all([
        ctx.prisma.profile.create({
          data: { slug: 'funcionario', name: 'Funcionário', tenantId: ACME },
        }),
        ctx.prisma.profile.create({
          data: { slug: 'funcionario', name: 'Funcionário', tenantId: GLOBEX },
        }),
      ]);
      await ctx.prisma.tenantMembership.createMany({
        data: [
          { userId: ALICE, tenantId: ACME, role: 'member', profileId: perfilAcme.id },
          { userId: BOB, tenantId: GLOBEX, role: 'member', profileId: perfilGlobex.id },
        ],
      });
      await ctx.prisma.userHistory.createMany({
        data: [
          { entityId: ALICE, version: 1, operation: 'INSERT', snapshot: { id: ALICE } },
          { entityId: BOB, version: 1, operation: 'INSERT', snapshot: { id: BOB } },
        ],
      });
      await ctx.prisma.userArchive.createMany({
        data: [
          { entityId: ALICE, version: 9, snapshot: { id: ALICE } },
          { entityId: BOB, version: 9, snapshot: { id: BOB } },
        ],
      });
      app = new PrismaAuditService(runtime);
    });

    it('listHistory da GLOBEX pela sessão da ACME volta vazio — e a da ACME, não', async () => {
      const alheio = await app.listHistory({ entityName: 'User', entityId: BOB, limit: 20 }, ACME);
      expect(alheio.entries).toEqual([]);

      const proprio = await app.listHistory(
        { entityName: 'User', entityId: ALICE, limit: 20 },
        ACME,
      );
      expect(proprio.entries.map((e) => e.entityId)).toEqual([ALICE]);
    });

    it('getHistoryEntry alheio devolve null; o próprio devolve a entrada', async () => {
      const alheio = await app.getHistoryEntry(
        { entityName: 'User', entityId: BOB, version: 1 },
        ACME,
      );
      expect(alheio).toBeNull();

      const proprio = await app.getHistoryEntry(
        { entityName: 'User', entityId: ALICE, version: 1 },
        ACME,
      );
      expect(proprio).not.toBeNull();
      expect(proprio?.snapshot).toEqual({ id: ALICE });
    });

    it('listArchive da ACME não traz o arquivo da GLOBEX, e getArchiveEntry alheio é null', async () => {
      const page = await app.listArchive({ entityName: 'User', limit: 20 }, ACME);
      expect(page.entries.map((e) => e.entityId)).toEqual([ALICE]);
      expect(await app.getArchiveEntry({ entityName: 'User', entityId: BOB }, ACME)).toBeNull();
    });

    it('a sessão de SISTEMA continua enxergando as duas — o bucket global não perde', async () => {
      const page = await app.listArchive({ entityName: 'User', limit: 20 }, null);
      expect(page.entries).toHaveLength(2);
    });

    // ⚠️ O MESMO QUE O `listArchive` ACIMA, no método IRMÃO.
    //
    // O #118 trocou o bucket de SISTEMA do valor de GUC para a CREDENCIAL: as
    // policies `history_leitura` e `archive_leitura` passam a exigir
    // `current_user = 'app_system'`. Uma sessão de RUNTIME com o GUC em `'*'`
    // NÃO satisfaz isso — e ela enxerga ZERO linhas.
    //
    // `listArchive` foi consertado; `listHistory` NÃO. E o sintoma do que
    // ficou é o mais silencioso que existe: o histórico do administrador do
    // sistema volta VAZIO — sem erro, sem status, sem log. O conserto
    // anterior trocou a TRADUÇÃO (`escopoDoTenant`) pela CREDENCIAL, mas
    // deixou dois call sites na tradução: o serviço tem SEIS métodos, e o
    // helper que escolhe a credencial entra em QUATRO deles.
    it('listHistory do bucket de SISTEMA enxerga a trilha — e não volta vazio', async () => {
      const daAlice = await app.listHistory(
        { entityName: 'User', entityId: ALICE, limit: 20 },
        null,
      );
      expect(daAlice.entries.map((e) => e.entityId)).toEqual([ALICE]);

      const doBob = await app.listHistory({ entityName: 'User', entityId: BOB, limit: 20 }, null);
      expect(doBob.entries.map((e) => e.entityId)).toEqual([BOB]);
    });

    // ⚠️ `archive()` é a ESCRITA do soft-delete, e o caminho de escrita não
    // pode ser o caminho de leitura: enquanto a LEITURA errada devolve vazio
    // (silencioso), a ESCRITA errada morre em 42501 — e o soft-delete do
    // administrador do sistema devolvia 500 DEPOIS da exclusão já ter sido
    // gravada (a escrita do agregado é confirmada antes).
    //
    // A policy `archive_insercao` é `WITH CHECK (usuario_no_escopo(entity_id))`,
    // e `usuario_no_escopo` exige `current_user = 'app_system'` para o
    // bucket global. Com a credencial de RUNTIME e o GUC em `'*'`, o INSERT
    // não passa no `WITH CHECK`.
    it('archive no bucket de SISTEMA grava — e não morre em RLS', async () => {
      const ALVO = '0190a8b6-3333-7333-8333-000000000003';

      await app.archive({
        entityName: 'User',
        entityId: ALVO,
        version: 1,
        snapshot: { id: ALVO },
        ctx: ctxDoEscopo(null, null),
      });

      // O DONO confirma: a linha está lá. Sem isto, "não lançou" é
      // indistinguível de "gravou".
      expect(await ctx.prisma.userArchive.count({ where: { entityId: ALVO } })).toBe(1);
    });

    it('gravar auditoria de usuário alheio morre em RLS, e a de membro passa', async () => {
      // O controle positivo é o que impede que o conserto vire "banco inútil com
      // tudo verde": sem ele, fechar tudo também passaria.
      await app.record(
        {
          entityName: 'User',
          entityId: ALICE,
          operation: 'UPDATE',
          previousVersion: 1,
          newVersion: 2,
          snapshot: { id: ALICE },
        },
        ctxDoEscopo(ALICE, ACME),
      );
      expect(await ctx.prisma.userHistory.count({ where: { entityId: ALICE } })).toBe(2);

      await expect(
        app.record(
          {
            entityName: 'User',
            entityId: BOB,
            operation: 'UPDATE',
            previousVersion: 1,
            newVersion: 2,
            snapshot: { id: BOB },
          },
          ctxDoEscopo(ALICE, ACME),
        ),
      ).rejects.toThrow(/row-level security|42501/i);
      expect(await ctx.prisma.userHistory.count({ where: { entityId: BOB } })).toBe(1);
    });

    it('a trilha é append-only: DELETE é CONCEDIDO ao papel, apaga ZERO por falta de policy', async () => {
      // O papel de runtime tem `DELETE` concedido — migration
      // `20261020000000` §2 faz `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL
      // TABLES` — e o código nunca chama `delete` nessas duas tabelas (só
      // `create`, `findMany`, `findUnique` e `upsert`).
      //
      // O que fecha a trilha NÃO é a ausência da chamada: "ninguém chama" é um
      // fato do código de hoje, e um `deleteMany` novo passaria por review como
      // inofensivo. Fecha por não existir policy de DELETE — o RLS nega a linha.
      // MEDIDO aqui porque a garantia que interessa é a do BANCO.
      //
      // ⚠️ Um `REVOKE DELETE` escopado seria a segunda trava sobre a mesma
      // garantia. Não está aqui de propósito: ele não muda o que este teste
      // mede, e quem quiser a redundância em vez do teste medido é decisão de
      // endurecimento, não correção de um furo aberto.
      const apagados = await runtime.$transaction(async (tx) => {
        await abrirEscopo(tx, ACME);

        // PRECONDIÇÃO MEDIDA: o escopo precisa estar DE PÉ. Sem esta leitura o
        // teste passaria pelo motivo errado: se `abrirEscopo` virasse no-op,
        // `usuario_no_escopo` devolveria falso para TUDO e o `DELETE` voltaria
        // a dar 0 — verde, provando "a RLS barra a trilha" quando o que barra
        // seria "não há escopo nenhum". O revisor independente apontou a
        // lacuna; ela era real e fica fechada aqui.
        const [escopoLido] = await tx.$queryRaw<Array<{ escopo_atual: string | null }>>`
          SELECT escopo_atual() AS escopo_atual
        `;
        expect(escopoLido?.escopo_atual).toBe(ACME);

        return tx.userHistory.deleteMany({ where: { entityId: ALICE } });
      });

      // Fail-closed e SEM erro: o DELETE não falha, ele não encontra a linha.
      expect(apagados.count).toBe(0);

      // O DONO confirma que a entrada continua lá. Sem isto, "count 0" é
      // indistinguível de "já não havia nada" — o verde por conjunto vazio.
      expect(await ctx.prisma.userHistory.count({ where: { entityId: ALICE } })).toBe(1);

      // Mesma trava no arquivo: `archive()` é `upsert`, nunca há remoção.
      const apagadosNoArquivo = await runtime.$transaction(async (tx) => {
        await abrirEscopo(tx, ACME);
        return tx.userArchive.deleteMany({ where: { entityId: ALICE } });
      });
      expect(apagadosNoArquivo.count).toBe(0);
      expect(await ctx.prisma.userArchive.count({ where: { entityId: ALICE } })).toBe(1);

      // DENTE DO TESTE: o DONO apaga a MESMA linha, e apaga. Sem isto, "count 0"
      // acima é indistinguível de um `deleteMany` que simplesmente não rodou —
      // e um teste que não pode falhar não prova que a trilha está fechada.
      // O que bloqueia a sessão da aplicação é a AUSÊNCIA de policy, e é isso
      // que o contraste entre as duas linhas mede.
      const peloDono = await ctx.prisma.userHistory.deleteMany({ where: { entityId: ALICE } });
      expect(peloDono.count).toBe(1);
      expect(await ctx.prisma.userHistory.count({ where: { entityId: ALICE } })).toBe(0);
    });
  });
});
