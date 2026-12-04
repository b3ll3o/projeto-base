// apps/api/src/modules/auth/infrastructure/persistence/prisma-limite-de-envio.repository.integration.spec.ts
//
// pt-BR (revisão do PR #208): o LIMITE POR DESTINATÁRIO, no Postgres de
// verdade.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - o limite contar a OUTBOX (a linha é apagada depois do envio, então
//   contar a outbox contava zero assim que o worker worked);
// - o limite ser uma contagem em transação separada da gravação: N pedidos
//   PARALELOS passariam juntos — e o ataque "varia o IP" é paralelo;
// - o orçamento de um fluxo vazar para o outro (o reset de um atacante
//   barrando o convite legítimo de um gerente).

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../../test/testcontainers-helper.js';
import { PrismaLimiteDeEnvioRepository } from './prisma-limite-de-envio.repository.js';

const CHAVE = 'reset:alguem@exemplo.com';
const LIMITE = 3;
const JANELA = 60 * 60 * 1000;

describe('PrismaLimiteDeEnvioRepository', () => {
  let ctx: TestContext;
  let repo: PrismaLimiteDeEnvioRepository;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    repo = new PrismaLimiteDeEnvioRepository();
  });

  afterAll(async () => {
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
  });

  it('com a outbox VAZIA (o worker podou), 3 envios ainda barram o 4º', async () => {
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);

    expect(await ctx.prisma.emailOutbox.count()).toBe(0);
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(false);
  });

  it('10 pedidos PARALELOS para a mesma chave: NUNCA mais que 3 passam', async () => {
    const resultados = await Promise.all(
      Array.from({ length: 10 }, () => repo.registrarEnvio(CHAVE, LIMITE, JANELA)),
    );

    // ⚠️ O lock é o `try` (quem não pega é tratado como limite atingido), então
    // o resultado exato depende da ordem — o que não pode é vazar: sem o
    // lock, os 10 leriam 0 e passariam juntos.
    const autorizados = resultados.filter((r) => r).length;
    expect(autorizados).toBeGreaterThanOrEqual(1);
    expect(autorizados).toBeLessThanOrEqual(LIMITE);
    expect(await ctx.prisma.envioPorDestinatario.count({ where: { chave: CHAVE } })).toBe(
      autorizados,
    );
  });

  it('estornarEnvio devolve o orçamento: o envio que não aconteceu não conta', async () => {
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(false);

    await repo.estornarEnvio(CHAVE);

    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    // O estorno tira UMA linha (a mais recente), e não zera o histórico.
    expect(await ctx.prisma.envioPorDestinatario.count({ where: { chave: CHAVE } })).toBe(LIMITE);
  });

  it('estornarEnvio de chave sem registro é no-op', async () => {
    await expect(repo.estornarEnvio('reset:ninguem@exemplo.com')).resolves.toBeUndefined();
  });

  it('o envio fora da JANELA não conta — e a linha velha é podada', async () => {
    await ctx.prisma.envioPorDestinatario.createMany({
      data: Array.from({ length: LIMITE }, () => ({
        chave: CHAVE,
        criadoEm: new Date(Date.now() - 2 * JANELA),
      })),
    });

    expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    expect(await ctx.prisma.envioPorDestinatario.count({ where: { chave: CHAVE } })).toBe(1);
  });

  it('o orçamento é por CHAVE: outro fluxo e outro destinatário não são barrados', async () => {
    for (let i = 0; i < LIMITE; i++) {
      expect(await repo.registrarEnvio(CHAVE, LIMITE, JANELA)).toBe(true);
    }

    expect(await repo.registrarEnvio('convite:alguem@exemplo.com', LIMITE, JANELA)).toBe(true);
    expect(await repo.registrarEnvio('reset:outro@exemplo.com', LIMITE, JANELA)).toBe(true);
  });

  it('a linha de OUTRA chave fora da janela também é podada (a tabela não cresce)', async () => {
    await ctx.prisma.envioPorDestinatario.create({
      data: { chave: 'reset:outro@exemplo.com', criadoEm: new Date(Date.now() - 2 * JANELA) },
    });

    await repo.registrarEnvio(CHAVE, LIMITE, JANELA);

    expect(
      await ctx.prisma.envioPorDestinatario.count({ where: { chave: 'reset:outro@exemplo.com' } }),
    ).toBe(0);
  });
});
