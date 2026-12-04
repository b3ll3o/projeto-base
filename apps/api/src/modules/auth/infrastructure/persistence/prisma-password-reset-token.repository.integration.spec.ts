// apps/api/src/modules/auth/infrastructure/persistence/prisma-password-reset-token.repository.integration.spec.ts
//
// pt-BR (revisão do PR #208): o CONSUMO do token de recuperação, no
// Postgres de verdade.
//
// ⚠️ O QUE ESTE SPEC IMPEDE: dois pedidos de reset = dois links válidos por
// 15 minutos, e um link vazado depois do reset ainda trocava a senha. O
// consumo de um token tem de invalidar os OUTROS tokens da conta.

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../../test/testcontainers-helper.js';
import { PrismaPasswordResetTokenRepository } from './prisma-password-reset-token.repository.js';
import { UserId } from '../../../users/domain/value-objects/user-id.vo.js';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

describe('PrismaPasswordResetTokenRepository', () => {
  let ctx: TestContext;
  let repo: PrismaPasswordResetTokenRepository;
  let userId: string;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    repo = new PrismaPasswordResetTokenRepository();
  });

  afterAll(async () => {
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
    userId = UserId.create().value;
    await ctx.prisma.user.create({
      data: {
        id: userId,
        email: 'alguem@exemplo.com',
        name: 'Alguém',
        passwordHash:
          '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0c2FsdHNhbHQ$ZGlnZXN0ZGlnZXN0ZGluZXN0ZGluZXN0ZGluZXN0',
      },
    });
  });

  it('consumir um token invalida os OUTROS tokens da conta', async () => {
    const expiraEm = new Date(Date.now() + 15 * 60_000);
    await repo.criar(userId, HASH_A, expiraEm);
    await repo.criar(userId, HASH_B, expiraEm);

    expect(await repo.consumir(HASH_B, new Date())).toBe(true);

    // O link antigo (o primeiro pedido) não troca mais a senha.
    expect(await repo.consumir(HASH_A, new Date())).toBe(false);
    const noBanco = await ctx.prisma.passwordResetToken.findUniqueOrThrow({
      where: { tokenHash: HASH_A },
    });
    expect(noBanco.usedAt).not.toBeNull();
  });

  it('dois tokens da MESMA conta consumidos em PARALELO: um ganha, sem deadlock', async () => {
    const expiraEm = new Date(Date.now() + 15 * 60_000);
    await repo.criar(userId, HASH_A, expiraEm);
    await repo.criar(userId, HASH_B, expiraEm);

    const [a, b] = await Promise.all([
      repo.consumir(HASH_A, new Date()),
      repo.consumir(HASH_B, new Date()),
    ]);

    // O lock da conta serializa: o segundo encontra o primeiro já consumido.
    expect([a, b].filter(Boolean)).toHaveLength(1);
    const pendentes = await ctx.prisma.passwordResetToken.count({
      where: { userId, usedAt: null },
    });
    expect(pendentes).toBe(0);
  });

  it('o token de OUTRA conta continua válido', async () => {
    const expiraEm = new Date(Date.now() + 15 * 60_000);
    const outro = UserId.create().value;
    await ctx.prisma.user.create({
      data: {
        id: outro,
        email: 'outro@exemplo.com',
        name: 'Outro',
        passwordHash:
          '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0c2FsdHNhbHQ$ZGlnZXN0ZGlnZXN0ZGluZXN0ZGluZXN0ZGluZXN0',
      },
    });
    await repo.criar(userId, HASH_A, expiraEm);
    await repo.criar(outro, HASH_C, expiraEm);

    expect(await repo.consumir(HASH_A, new Date())).toBe(true);

    expect(await repo.consumir(HASH_C, new Date())).toBe(true);
  });

  it('o token expirado não é consumido — e não invalida os outros', async () => {
    const agora = new Date();
    await repo.criar(userId, HASH_A, new Date(agora.getTime() + 15 * 60_000));
    await repo.criar(userId, HASH_B, new Date(agora.getTime() - 1));

    expect(await repo.consumir(HASH_B, agora)).toBe(false);

    expect(await repo.consumir(HASH_A, agora)).toBe(true);
  });

  it('o token inexistente devolve false', async () => {
    expect(await repo.consumir(HASH_C, new Date())).toBe(false);
  });
});
