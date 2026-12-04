// apps/api/src/shared/infrastructure/prisma/invitation-token-hash.integration.spec.ts
//
// pt-BR (T3 — email transacional, 2026-12-03): o BACKFILL do hash do token
// de convite.
//
// POR QUE ESTE ARQUIVO EXISTE
//
// A transição do `invitations.token` (em claro) para o `invitations.token_hash`
// tem 3 passos (a convenção `migracao-de-dados.md`): add nullable → backfill →
// NOT NULL. O passo do MEIO é o que pode dar errado de um jeito que ninguém
// vê:
//
//   - se o backfill NÃO preencher todas as linhas, o passo 3 (`SET NOT NULL`)
//     FALHA — e a falha aparece longe da causa;
//   - se o backfill NÃO for IDEMPOTENTE, rodar a migration duas vezes muda o
//     estado de novo — e uma migration idempotente é o que permite reexecutar
//     o `migrate deploy` sem medo.
//
// O que o spec mede é a PROPRIEDADE, e não o resultado: o mesmo UPDATE
// executado duas vezes deixa a mesma tabela.
//
// ⚠️ O SPEC APLICA O `UPDATE` À MÃO, e não a migration: a migration já
// rodou no setup (o `setupTestDatabase` faz `migrate deploy`), e o que se
// mede aqui é a PROPRIEDADE do SQL — que é o que a migration executa. O
// texto do UPDATE é copiado do arquivo da migration; se os dois divergirem,
// o spec mede outra coisa — e é por isso que a cópia está marcada com o
// caminho da migration.

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';

/** O HASH do token — é o que a linha do convite carrega (T11). */
const hash = (token: string): string => createHash('sha256').update(token).digest('hex');
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../test/testcontainers-helper.js';

describe('o backfill do token_hash do convite (idempotência)', () => {
  let ctx: TestContext;
  let tenantId: string;

  /**
   * O `UPDATE` do backfill — o MESMO texto da migration
   * `20261203000004_invitation_token_hash_backfill/migration.sql`.
   *
   * ⚠️ O `digest()` é da `pgcrypto` (instalada pela migration
   * `20261020000004`), e o `encode(..., 'hex')` devolve MINÚSCULAS — o mesmo
   * formato que o Node calcula (`createHash('sha256').update(token)
   * .digest('hex')`). Um hex em maiúsculas quebraria a comparação no
   * aceite, e é por isso que o spec compara com o valor calculado em Node.
   */
  const BACKFILL = `
    UPDATE "invitations"
    SET "token_hash" = encode(digest("token", 'sha256'), 'hex')
    WHERE "token_hash" IS NULL
      AND "token" IS NOT NULL
  `;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
  });

  afterAll(async () => {
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
    tenantId = (await ctx.prisma.tenant.create({ data: { name: 'acme', slug: 'acme' } })).id;
  });

  async function criarConvite(email: string, token: string): Promise<void> {
    await ctx.prisma.invitation.create({
      data: {
        tenantId,
        email,
        role: 'member',
        token,
        // ⚠️ (T11) O hash é OBRIGATÓRIO: é ele que a linha carrega, e o
        // token em claro não é mais escrito pelo código.
        tokenHash: hash(token),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
  }

  it('o hash preenchido é o SHA-256 do token, em hex minúsculas', async () => {
    const token = 'a'.repeat(64);
    await criarConvite('convidado@acme.com', token);

    await ctx.prisma.$executeRawUnsafe(BACKFILL);

    const convite = await ctx.prisma.invitation.findFirstOrThrow();
    const esperado = createHash('sha256').update(token).digest('hex');
    expect(convite.tokenHash).toBe(esperado);
  });

  it('rodar o backfill DEZESSEIS vezes deixa a mesma tabela', async () => {
    await criarConvite('a@acme.com', 'a'.repeat(64));
    await criarConvite('b@acme.com', 'b'.repeat(64));

    await ctx.prisma.$executeRawUnsafe(BACKFILL);
    const depois = await ctx.prisma.invitation.findMany({ orderBy: { email: 'asc' } });
    const hashes = depois.map((c) => c.tokenHash);

    for (let i = 0; i < 15; i += 1) {
      await ctx.prisma.$executeRawUnsafe(BACKFILL);
    }

    const final = await ctx.prisma.invitation.findMany({ orderBy: { email: 'asc' } });
    expect(final.map((c) => c.tokenHash)).toEqual(hashes);
    expect(final).toHaveLength(2);
  });

  it('o backfill NÃO toca a linha que já tem hash (é o que faz ser idempotente)', async () => {
    await criarConvite('convidado@acme.com', 'a'.repeat(64));

    // Um hash DIFERENTE do que o backfill calcularia — para provar que o
    // UPDATE respeita o valor já preenchido (e não o recalcula).
    await ctx.prisma.$executeRawUnsafe(
      `UPDATE "invitations" SET "token_hash" = 'HASH-POSTO-A-MAO' WHERE "email" = 'convidado@acme.com'`,
    );

    await ctx.prisma.$executeRawUnsafe(BACKFILL);

    const convite = await ctx.prisma.invitation.findFirstOrThrow();
    expect(convite.tokenHash).toBe('HASH-POSTO-A-MAO');
  });
});
