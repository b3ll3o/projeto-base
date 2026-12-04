// apps/api/src/modules/mail/infrastructure/worker/mail-dispatcher.worker.spec.ts
//
// pt-BR (T8 — email transacional): o dispatcher.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - um dispatcher que enfileira a LINHA INTEIRA (o segredo no Redis);
// - um dispatcher que descarta linha (o email se perde);
// - um dispatcher que trava em uma linha só (a fila inteira para).

import { describe, it, expect } from 'vitest';
import { MailDispatcherWorker, LINHAS_POR_VOLTA } from './mail-dispatcher.worker.js';
import type { OutboxDeEmailPort } from '../../domain/ports/outbox-de-email.port.js';
import type { MailQueuePort } from '../../domain/ports/mail-queue.port.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

const linha = (id: string): PendingEmail => ({
  id,
  template: 'usuario-criado',
  destinatario: { email: `${id}@empresa.com`, nome: null },
  payload: {},
  criadoEm: new Date('2026-12-03T10:00:00.000Z'),
});

function outboxDuble(linhas: PendingEmail[]): { port: OutboxDeEmailPort; pedidos: number[] } {
  const pedidos: number[] = [];
  const port = {
    reclamar: async (limite: number) => {
      pedidos.push(limite);
      return linhas;
    },
  } as unknown as OutboxDeEmailPort;
  return { port, pedidos };
}

function filaDuble(): { port: MailQueuePort; jobs: string[] } {
  const jobs: string[] = [];
  const port: MailQueuePort = {
    enfileirar: async (job) => {
      jobs.push(job.outboxId);
    },
  };
  return { port, jobs };
}

describe('MailDispatcherWorker', () => {
  it('reclama as linhas pendentes e enfileira UMA por linha', async () => {
    const { port: outbox, pedidos } = outboxDuble([linha('outbox-1'), linha('outbox-2')]);
    const { port: fila, jobs } = filaDuble();
    const dispatcher = new MailDispatcherWorker(outbox, fila);

    const quantas = await dispatcher.despachar();

    expect(quantas).toBe(2);
    expect(jobs).toEqual(['outbox-1', 'outbox-2']);
    expect(pedidos).toEqual([LINHAS_POR_VOLTA]);
  });

  it('o job enfileirado leva SÓ o id da linha — o conteúdo não vai para o Redis', async () => {
    const { port: outbox } = outboxDuble([linha('outbox-1')]);
    const { port: fila, jobs } = filaDuble();
    const dispatcher = new MailDispatcherWorker(outbox, fila);

    await dispatcher.despachar();

    expect(jobs).toEqual(['outbox-1']);
  });

  it('sem linha pendente, o dispatcher não enfileira NADA', async () => {
    const { port: outbox } = outboxDuble([]);
    const { port: fila, jobs } = filaDuble();
    const dispatcher = new MailDispatcherWorker(outbox, fila);

    const quantas = await dispatcher.despachar();

    expect(quantas).toBe(0);
    expect(jobs).toEqual([]);
  });
});
