// apps/api/src/modules/mail/infrastructure/persistence/prisma-outbox-de-email.repository.integration.spec.ts
//
// pt-BR (revisão do PR #208): o CICLO DE VIDA da linha da outbox, no
// Postgres de verdade.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - a linha já ENVIADA ser carregada de novo (o worker reenviava o email
//   quando o `apagar` falhava e o BullMQ retenta o job);
// - o claim ÓRFÃO ficar parado para sempre (crash entre o claim e o envio);
// - a linha que FALHOU guardar o token cru do reset para sempre.

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../../test/testcontainers-helper.js';
import {
  PRAZO_DO_CLAIM_ORFAO_MS,
  PrismaOutboxDeEmailRepository,
} from './prisma-outbox-de-email.repository.js';

const AGORA = new Date();
const HÁ_POUCO = new Date(Date.now() - 60_000);
const ORFAO = new Date(Date.now() - PRAZO_DO_CLAIM_ORFAO_MS - 60_000);

describe('PrismaOutboxDeEmailRepository', () => {
  let ctx: TestContext;
  let repo: PrismaOutboxDeEmailRepository;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    repo = new PrismaOutboxDeEmailRepository(ctx.prisma);
  });

  afterAll(async () => {
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
  });

  /** Planta a linha pelo DONO (que ignora a RLS) — o worker lê pelo adapter. */
  async function plantar(
    id: string,
    estado: { dispatchedAt?: Date; sentAt?: Date; failedAt?: Date } = {},
  ): Promise<void> {
    await ctx.prisma.emailOutbox.create({
      data: {
        id,
        template: 'recuperacao-de-senha',
        recipientEmail: 'alguem@exemplo.com',
        payload: { link: '/recuperar-senha/TOKEN-CRU' },
        createdAt: AGORA,
        ...estado,
      },
    });
  }

  it('reclama a linha pendente e marca o claim', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000001');

    const linhas = await repo.reclamar(10);

    expect(linhas.map((l) => l.id)).toEqual(['0190a8b6-1111-7bbb-8ccc-000000000001']);
    const noBanco = await ctx.prisma.emailOutbox.findFirstOrThrow();
    expect(noBanco.dispatchedAt).not.toBeNull();
  });

  it('NÃO reclama a linha cujo claim é recente', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000002', { dispatchedAt: HÁ_POUCO });

    expect(await repo.reclamar(10)).toEqual([]);
  });

  it('reclama de volta a linha cujo claim ficou ÓRFÃO', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000003', { dispatchedAt: ORFAO });

    const linhas = await repo.reclamar(10);

    expect(linhas.map((l) => l.id)).toEqual(['0190a8b6-1111-7bbb-8ccc-000000000003']);
  });

  it('NÃO reclama a linha enviada nem a falhada — nem com claim órfão', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000004', { dispatchedAt: ORFAO, sentAt: AGORA });
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000005', {
      dispatchedAt: ORFAO,
      failedAt: AGORA,
    });

    expect(await repo.reclamar(10)).toEqual([]);
  });

  it('carrega a linha pendente', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000006');

    const linha = await repo.carregar('0190a8b6-1111-7bbb-8ccc-000000000006');

    expect(linha?.destinatario.email).toBe('alguem@exemplo.com');
  });

  it('marcarEnviado ZERA o payload — o token morre mesmo se a poda falhar', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-00000000000e', { dispatchedAt: HÁ_POUCO });

    await repo.marcarEnviado('0190a8b6-1111-7bbb-8ccc-00000000000e');

    const noBanco = await ctx.prisma.emailOutbox.findFirstOrThrow();
    expect(noBanco.sentAt).not.toBeNull();
    expect(noBanco.payload).toEqual({});
  });

  it('NÃO carrega a linha já enviada — o worker não pode reenviar', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000007', {
      dispatchedAt: HÁ_POUCO,
      sentAt: AGORA,
    });

    expect(await repo.carregar('0190a8b6-1111-7bbb-8ccc-000000000007')).toBeNull();
  });

  it('NÃO carrega a linha já falhada', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000008', {
      dispatchedAt: HÁ_POUCO,
      failedAt: AGORA,
    });

    expect(await repo.carregar('0190a8b6-1111-7bbb-8ccc-000000000008')).toBeNull();
  });

  it('apagar SÓ apaga a linha enviada — a pendente e a falhada ficam', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-00000000000b');
    await plantar('0190a8b6-1111-7bbb-8ccc-00000000000c', {
      dispatchedAt: HÁ_POUCO,
      sentAt: AGORA,
    });
    await plantar('0190a8b6-1111-7bbb-8ccc-00000000000d', {
      dispatchedAt: HÁ_POUCO,
      failedAt: AGORA,
    });

    for (const id of [
      '0190a8b6-1111-7bbb-8ccc-00000000000b',
      '0190a8b6-1111-7bbb-8ccc-00000000000d',
    ]) {
      await repo.apagar(id);
    }
    await repo.apagar('0190a8b6-1111-7bbb-8ccc-00000000000c');

    const restantes = await ctx.prisma.emailOutbox.findMany({ select: { id: true } });
    expect(restantes.map((l) => l.id).sort()).toEqual([
      '0190a8b6-1111-7bbb-8ccc-00000000000b',
      '0190a8b6-1111-7bbb-8ccc-00000000000d',
    ]);
  });

  it('marcarFalho grava o motivo e ZERA o payload (o token morre)', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-000000000009', { dispatchedAt: HÁ_POUCO });

    await repo.marcarFalho(
      '0190a8b6-1111-7bbb-8ccc-000000000009',
      'falhou: https://app.exemplo/recuperar-senha/' + 'a'.repeat(64),
    );

    const noBanco = await ctx.prisma.emailOutbox.findFirstOrThrow();
    expect(noBanco.failedAt).not.toBeNull();
    // ⚠️ O motivo não carrega o link nem o token: a mensagem crua do erro
    // pode embutir os argumentos da chamada.
    expect(noBanco.error).toBe('falhou: [url]');
    expect(noBanco.payload).toEqual({});
  });

  it('marcarFalho NÃO sobrescreve a linha já enviada', async () => {
    await plantar('0190a8b6-1111-7bbb-8ccc-00000000000a', {
      dispatchedAt: HÁ_POUCO,
      sentAt: AGORA,
    });

    await repo.marcarFalho('0190a8b6-1111-7bbb-8ccc-00000000000a', 'falha tardia');

    const noBanco = await ctx.prisma.emailOutbox.findFirstOrThrow();
    expect(noBanco.failedAt).toBeNull();
    expect(noBanco.sentAt).not.toBeNull();
  });
});
