// apps/api/src/modules/mail/infrastructure/worker/mail-dispatcher.worker.ts
//
// O DISPATCHER — o que tira as linhas pendentes da outbox e as joga na fila.
//
// ⚠️ POR QUE UM DISPATCHER E NÃO O WORKER DIRETO:
//
// a fila é de REPETIÇÃO (o BullMQ repete o job de tempos em tempos), e o
// worker de envio é de CONSUMO (um job por linha). O dispatcher é o
// repetido: ele pergunta "o que há de novo?" e enfileira. O worker de envio
// é o que faz o trabalho de cada linha.
//
// ⚠️ A JANELA DE 5 SEGUNDOS é o que define a LATÊNCIA do email: o tempo
// entre a mutação (que gravou a linha) e o email sair. Com 5 s, o email
// chega em segundos — e o dispatcher é barato (uma query indexada).
//
// ⚠️ A RECUPERAÇÃO DE CLAIM ÓRFÃO: uma linha `dispatched_at` que não
// recebeu email (o worker morreu entre o claim e o envio) ficaria parada
// para sempre. A reclamation devolve essas linhas para a fila depois de um
// prazo — e o `jobId` idempotente garante que o reenvio não duplica.

import { Inject, Injectable, Logger } from '@nestjs/common';
import { OUTBOX_DE_EMAIL_PORT } from '../../domain/ports/outbox-de-email.port.js';
import type { OutboxDeEmailPort } from '../../domain/ports/outbox-de-email.port.js';
import { MAIL_QUEUE_PORT } from '../../domain/ports/mail-queue.port.js';
import type { MailQueuePort } from '../../domain/ports/mail-queue.port.js';

/** A JANELA do dispatcher — a latência máxima do email. */
export const JANELA_DO_DISPATCHER_MS = 5_000;

/** Quantas linhas o dispatcher leva por volta. */
export const LINHAS_POR_VOLTA = 20;

@Injectable()
export class MailDispatcherWorker {
  private readonly logger = new Logger(MailDispatcherWorker.name);

  constructor(
    @Inject(OUTBOX_DE_EMAIL_PORT) private readonly outbox: OutboxDeEmailPort,
    @Inject(MAIL_QUEUE_PORT) private readonly fila: MailQueuePort,
  ) {}

  /**
   * Uma volta do dispatcher: reclama as linhas pendentes e enfileira.
   */
  async despachar(): Promise<number> {
    const linhas = await this.outbox.reclamar(LINHAS_POR_VOLTA);
    if (linhas.length === 0) return 0;

    for (const linha of linhas) {
      await this.fila.enfileirar({ outboxId: linha.id });
    }

    this.logger.debug({ linhas: linhas.length }, 'emails enfileirados');
    return linhas.length;
  }
}
