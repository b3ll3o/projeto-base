// apps/api/src/modules/mail/infrastructure/queue/bullmq-mail-queue.spec.ts
//
// pt-BR (T8 — email transacional): a fila.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - um job SEM o `jobId` = outboxId (o mesmo email sairia duas vezes);
// - um job que carrega o CONTEÚDO do email (o segredo no Redis);
// - uma fila sem RETRY (a falha de SMTP é transitória, e sem retry o email
//   se perde).

import { describe, it, expect } from 'vitest';
import type { Queue } from 'bullmq';
import {
  BullMqMailQueue,
  NOME_DA_FILA,
  TENTATIVAS_DE_ENVIO,
  ATRASO_INICIAL_DO_RETRY_MS,
} from './bullmq-mail-queue.js';

/** A fila dublê — ela captura o que foi enfileirado. */
function filaDuble(): {
  fila: Queue;
  adicionados: { nome: string; dados: unknown; opcoes: unknown }[];
} {
  const adicionados: { nome: string; dados: unknown; opcoes: unknown }[] = [];
  const fila = {
    add: async (nome: string, dados: unknown, opcoes: unknown) => {
      adicionados.push({ nome, dados, opcoes });
      return { id: 'job-1' };
    },
  } as unknown as Queue;
  return { fila, adicionados };
}

describe('BullMqMailQueue', () => {
  it('enfileira com o `jobId` = `outboxId` — é o que dá a idempotência', async () => {
    const { fila, adicionados } = filaDuble();
    const queue = new BullMqMailQueue(fila);

    await queue.enfileirar({ outboxId: 'outbox-1' });

    expect(adicionados).toHaveLength(1);
    const opcoes = adicionados[0]?.opcoes as { jobId: string };
    expect(opcoes.jobId).toBe('outbox-1');
  });

  it('o job carrega SÓ o `outboxId` — o segredo não vai para o Redis', async () => {
    const { fila, adicionados } = filaDuble();
    const queue = new BullMqMailQueue(fila);

    await queue.enfileirar({ outboxId: 'outbox-1' });

    expect(adicionados[0]?.dados).toEqual({ outboxId: 'outbox-1' });
    expect(JSON.stringify(adicionados[0]?.dados)).not.toContain('token');
  });

  it('o job tem RETRY com backoff — a falha de SMTP é transitória', async () => {
    const { fila, adicionados } = filaDuble();
    const queue = new BullMqMailQueue(fila);

    await queue.enfileirar({ outboxId: 'outbox-1' });

    const opcoes = adicionados[0]?.opcoes as {
      attempts: number;
      backoff: { type: string; delay: number };
    };
    expect(opcoes.attempts).toBe(TENTATIVAS_DE_ENVIO);
    expect(opcoes.backoff.type).toBe('exponential');
    expect(opcoes.backoff.delay).toBe(ATRASO_INICIAL_DO_RETRY_MS);
  });

  it('o nome da fila é UM só — a fila é global, e o escopo é do job', () => {
    expect(NOME_DA_FILA).toBe('mail');
  });
});
