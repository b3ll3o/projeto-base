// apps/api/src/shared/infrastructure/prisma/email-outbox-rls.integration.spec.ts
//
// pt-BR (T3 — email transacional, 2026-12-03): o ISOLAMENTO da outbox de
// email no Postgres de verdade.
//
// POR QUE ESTE ARQUIVO EXISTE
//
// A `email_outbox` guarda o CONTEÚDO do email — e, no caso do reset de
// senha, o TOKEN CRU. A policy que a protege é:
//
//   CREATE POLICY email_outbox_leitura ON email_outbox FOR SELECT
//     USING (no_escopo_atual(tenant_id, false));
//
// O `false` do segundo argumento é o FAIL-CLOSED: `no_escopo_atual(alvo,
// aceita_global)` devolve verdadeiro para o alvo NULL **quando** o segundo
// argumento é `true`. Com `false`, a LINHA GLOBAL (`tenant_id` NULL) é
// INVISÍVEL para a sessão de uma empresa.
//
// Por que isso importa: a linha global é a do RECUPERAÇÃO DE SENHA. Se a
// sessão de uma empresa conseguisse ler a linha global, ela leria o token de
// reset de uma conta que não é dela — e o token é o que prova o pedido.
// Por isso o comportamento certo é "zero linhas", e não "erro": a sessão de
// uma empresa não tem NADA a ver com o token global, e a falha aberta seria
// a própria pista.
//
// ⚠️ O FIXTURE é criado pelo DONO (`ctx.prisma`), que ignora RLS por ser o
// dono das tabelas. Isso é deliberado: quem mede precisa ver o banco
// inteiro, senão "a escrita não aconteceu" só é verificável pela mesma
// policy que deveria tê-la barrado.
//
// ⚠️ ESTE ARQUIVO NÃO SUBIU PARA `prisma-rls.integration.spec.ts` DE
// PROPÓSITO: aquele já tem 1.458 linhas e mede a RLS das tabelas de
// NEGÓCIO (usuários, perfis, empresas). A outbox é a tabela de um efeito
// colateral, com um contrato de escopo diferente (global vs de empresa) — e
// misturar as duas medidas num arquivo só é como um spec para de ser lido
// por quem precisa dele.

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../test/testcontainers-helper.js';
import { ESCOPO_DE_SISTEMA, uriComoPapelDeRuntime } from './papel-de-runtime.js';
import { abrirEscopo } from './escopo.js';

describe('RLS — a outbox de email (email_outbox)', () => {
  let ctx: TestContext;
  /** Sessão da APLICAÇÃO: papel sem BYPASSRLS, onde as policies valem. */
  let runtime: InstanceType<typeof import('@prisma/client').PrismaClient>;
  /** A credencial de SISTEMA (#118) — a que abre o bucket de sistema. */
  let sistema: InstanceType<typeof import('@prisma/client').PrismaClient>;

  let acmeId: string;
  let globexId: string;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    const { PrismaClient } = await import('@prisma/client');
    runtime = new PrismaClient({
      datasourceUrl: uriComoPapelDeRuntime(ctx.uriDoBanco, ctx.senhaDoPapel),
    });
    sistema = new PrismaClient({ datasourceUrl: ctx.uriDoPapelDeSistema });
  });

  afterAll(async () => {
    await runtime.$disconnect();
    await sistema.$disconnect();
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
    acmeId = (await ctx.prisma.tenant.create({ data: { name: 'acme', slug: 'acme' } })).id;
    globexId = (await ctx.prisma.tenant.create({ data: { name: 'globex', slug: 'globex' } })).id;

    // AS TRÊS LINHAS que o spec mede:
    // - a GLOBAL (tenant_id NULL): o email de recuperação de senha;
    // - a DA ACME: o email de convite;
    // - a DA GLOBEX: a mesma coisa, na outra empresa.
    await ctx.prisma.emailOutbox.create({
      data: {
        id: '0190a8b6-1111-7bbb-8ccc-000000000001',
        template: 'recuperacao-de-senha',
        recipientEmail: 'alguem@example.com',
        payload: { token: 'TOKEN-CRU-DE-RESET' },
        tenantId: null,
      },
    });
    await ctx.prisma.emailOutbox.create({
      data: {
        id: '0190a8b6-2222-7bbb-8ccc-000000000002',
        template: 'convite',
        recipientEmail: 'convidado@acme.com',
        payload: { token: 'TOKEN-DO-CONVITE-ACME' },
        tenantId: acmeId,
      },
    });
    await ctx.prisma.emailOutbox.create({
      data: {
        id: '0190a8b6-3333-7bbb-8ccc-000000000003',
        template: 'convite',
        recipientEmail: 'convidado@globex.com',
        payload: { token: 'TOKEN-DO-CONVITE-GLOBEX' },
        tenantId: globexId,
      },
    });
  });

  async function comEscopo<T>(
    escopo: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return runtime.$transaction(async (tx) => {
      await abrirEscopo(tx, escopo);
      return fn(tx);
    });
  }

  async function comEscopoDeSistema<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return sistema.$transaction(async (tx) => {
      await abrirEscopo(tx, ESCOPO_DE_SISTEMA);
      return fn(tx);
    });
  }

  it('a sessão da ACME lê a linha DA ACME e nada mais', async () => {
    const linhas = await comEscopo(acmeId, (tx) => tx.emailOutbox.findMany());
    expect(linhas.map((l) => l.recipientEmail)).toEqual(['convidado@acme.com']);
  });

  // ⚠️ O NEGATIVO QUE IMPORTA: a linha GLOBAL (o token do reset de senha)
  // é INVISÍVEL para a sessão de uma empresa. Não é "erro" — é "zero
  // linhas": a sessão não tem NADA a ver com aquele token, e a falha aberta
  // seria a própria pista do segredo.
  it('a sessão da ACME NÃO lê a linha GLOBAL (o token do reset de senha)', async () => {
    const linhas = await comEscopo(acmeId, (tx) => tx.emailOutbox.findMany());
    expect(linhas).toHaveLength(1);
    expect(linhas.some((l) => l.tenantId === null)).toBe(false);
    expect(JSON.stringify(linhas)).not.toContain('TOKEN-CRU-DE-RESET');
  });

  it('a sessão da ACME NÃO lê a linha da GLOBEX', async () => {
    const linhas = await comEscopo(acmeId, (tx) => tx.emailOutbox.findMany());
    expect(linhas.some((l) => l.recipientEmail === 'convidado@globex.com')).toBe(false);
    expect(JSON.stringify(linhas)).not.toContain('TOKEN-DO-CONVITE-GLOBEX');
  });

  it('SEM escopo, a sessão não lê NENHUMA linha (fail-closed)', async () => {
    const linhas = await runtime.$transaction((tx) => tx.emailOutbox.findMany());
    expect(linhas).toHaveLength(0);
  });

  it('a credencial de SISTEMA lê as três linhas (é o dispatcher)', async () => {
    const linhas = await comEscopoDeSistema((tx) => tx.emailOutbox.findMany());
    expect(linhas).toHaveLength(3);
  });

  // A policy de INSERÇÃO tem o MESMO predicado (`WITH CHECK
  // no_escopo_atual(tenant_id, false)`): uma sessão de empresa que tenta
  // gravar uma linha GLOBAL é barrada — e é o que impede o email de uma
  // empresa de virar "email global" por acidente de código.
  it('a sessão da ACME pode gravar uma linha DA ACME', async () => {
    await comEscopo(acmeId, async (tx) => {
      await tx.emailOutbox.create({
        data: {
          template: 'convite',
          recipientEmail: 'novo@acme.com',
          payload: {},
          tenantId: acmeId,
        },
      });
    });
    const total = await ctx.prisma.emailOutbox.count();
    expect(total).toBe(4);
  });

  it('a sessão da ACME NÃO consegue gravar uma linha GLOBAL (WITH CHECK)', async () => {
    await expect(
      comEscopo(acmeId, async (tx) => {
        await tx.emailOutbox.create({
          data: {
            template: 'recuperacao-de-senha',
            recipientEmail: 'alguem@example.com',
            payload: { token: 'TOKEN-CRU-DE-RESET' },
            tenantId: null,
          },
        });
      }),
    ).rejects.toThrow();

    // A prova é o BANCO, não a exceção: a linha não pode ter sido gravada.
    const linhas = await ctx.prisma.emailOutbox.findMany({ where: { tenantId: null } });
    expect(linhas).toHaveLength(1);
  });

  // ⚠️ (MEDIDO 2026-12-03, no teste de ponta a ponta contra o Redis e o
  // Mailpit de verdade) O WORKER precisa ESCREVER na outbox — e a RLS
  // aplica a policy de cada verbo.
  //
  // O `SELECT ... FOR UPDATE SKIP LOCKED` do dispatcher devolvia ZERO linhas
  // (a mesma query sem o FOR UPDATE devolvia 1): com RLS, o travamento
  // aplica a policy de UPDATE, e uma tabela sem policy de UPDATE não trava
  // NENHUMA linha. E o `updateMany`/`deleteMany` do worker afetaria ZERO
  // linhas — SEM DAR ERRO. O worker marcaria o email como enviado sem ter
  // enviado, e a linha nunca seria podada.
  //
  // Estes testes são o que fecha essa classe: sem policy, eles caem.
  it('o WORKER (credencial de sistema) RECLAMA a linha pendente', async () => {
    const linhas = await comEscopoDeSistema(async (tx) =>
      tx.$queryRawUnsafe<{ id: string }[]>(
        `SELECT "id" FROM "email_outbox"
         WHERE "dispatched_at" IS NULL AND "sent_at" IS NULL AND "failed_at" IS NULL
         ORDER BY "created_at" ASC LIMIT 20 FOR UPDATE SKIP LOCKED`,
      ),
    );

    expect(linhas).toHaveLength(3);
  });

  it('o WORKER marca a linha como enviada — e a MARCAÇÃO AFETA a linha', async () => {
    await comEscopoDeSistema(async (tx) => {
      const afetadas = await tx.emailOutbox.updateMany({
        where: { id: '0190a8b6-2222-7bbb-8ccc-000000000002' },
        data: { dispatchedAt: new Date() },
      });
      expect(afetadas.count).toBe(1);
    });

    const linha = await ctx.prisma.emailOutbox.findUniqueOrThrow({
      where: { id: '0190a8b6-2222-7bbb-8ccc-000000000002' },
    });
    expect(linha.dispatchedAt).not.toBeNull();
  });

  it('o WORKER APAGA a linha (a poda) — e a remoção AFETA a linha', async () => {
    await comEscopoDeSistema(async (tx) => {
      const afetadas = await tx.emailOutbox.deleteMany({
        where: { id: '0190a8b6-2222-7bbb-8ccc-000000000002' },
      });
      expect(afetadas.count).toBe(1);
    });

    expect(await ctx.prisma.emailOutbox.count()).toBe(2);
  });
});
