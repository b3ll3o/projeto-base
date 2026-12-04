// apps/api/src/modules/mail/infrastructure/queue/bullmq-mail-queue.ts
//
// O ADAPTER da fila (BullMQ sobre Redis).
//
// ⚠️ O JOB LEVA SÓ O `outboxId`:
//
// o conteúdo do email (destinatário, template, payload) NUNCA entra no
// Redis — o worker carrega a linha no Postgres no momento do envio. É o que
// mantém o segredo (o token do reset de senha) fora do broker, e é o que a
// ED7 exige do evento e da fila.
//
// ⚠️ O `jobId` É O `outboxId`, e é o que torna o envio IDEMPOTENTE:
//
// reenfileirar o mesmo id NÃO cria um job novo (o BullMQ ignora o id
// repetido enquanto o job existe) — e um job reexecutado não manda o email
// duas vezes QUANDO A LINHA JÁ FOI MARCADA como enviada (o `carregar` não a
// devolve). A entrega é at-least-once: se o SMTP aceitou o email e o
// `marcarEnviado` falhou, o retry envia de novo.
//
// ⚠️ O RETRY É DO BULLMQ, COM BACKOFF EXPONENCIAL: a falha de SMTP é
// TRANSITÓRIA na maioria das vezes (o servidor caiu, a rede falhou), e
// reenviar na hora não resolveria — só gastaria a cota do provedor.

import { Inject, Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';

import { MAIL_QUEUE_PORT } from '../../domain/ports/mail-queue.port.js';
import type { MailJob, MailQueuePort } from '../../domain/ports/mail-queue.port.js';

/** O NOME da fila — um só, para todas as empresas (o escopo é do job). */
export const NOME_DA_FILA = 'mail';

/**
 * O token da FILA (a instância do `Queue` do BullMQ).
 *
 * ⚠️ O token mora AQUI, e não no módulo do worker: o adapter precisa dele
 * (é o `Queue` que ele enfileira) e o módulo precisa montá-lo — e um token
 * que o módulo exporta e o adapter importa é um IMPORT CIRCULAR, que o
 * ESM resolve por ordem de avaliação (e o resultado muda conforme a
 * ordem).
 */
export const MAIL_QUEUE = Symbol('MailQueue');

/** Quantas vezes o BullMQ tenta o envio antes de desistir. */
export const TENTATIVAS_DE_ENVIO = 5;

/** O atraso do primeiro retry (o backoff é exponencial a partir daqui). */
export const ATRASO_INICIAL_DO_RETRY_MS = 5_000;

@Injectable()
export class BullMqMailQueue implements MailQueuePort {
  // ⚠️ O `@Inject` EXPLÍCITO não é redundante: o `tsx`/`esbuild` não emitem
  // a metadata de DI, e sem o token o container resolveria o parâmetro como
  // `undefined` — o mesmo modo de falha que o `JwtAuthGuard` do repo
  // documenta.
  constructor(@Inject(MAIL_QUEUE) private readonly fila: Queue<MailJob>) {}

  /**
   * Enfileira o envio de um email.
   */
  async enfileirar(job: MailJob): Promise<void> {
    await this.fila.add(
      'enviar',
      { outboxId: job.outboxId },
      {
        // ⚠️ O `jobId` É O `outboxId` — e é ele que dá a idempotência.
        jobId: job.outboxId,
        attempts: TENTATIVAS_DE_ENVIO,
        backoff: { type: 'exponential', delay: ATRASO_INICIAL_DO_RETRY_MS },
        // O job concluído SAI da fila: a fila guarda o PENDENTE, e a linha da
        // outbox é a história do que foi enviado.
        removeOnComplete: true,
        // ⚠️ (revisão do PR #208) O job que FALHOU fica por 24 h: é o que o
        // operador lê quando o email não chega. Sem prazo, todo job falho
        // ficava para sempre no Redis — e com `noeviction` a fila inteira
        // para de aceitar escrita quando a memória acaba. O registro
        // duradouro é a linha da outbox (`failed_at` + o motivo). O prazo é
        // a REDE DE SEGURANÇA: o job que esgotou as tentativas é removido
        // pelo handler de `failed` do worker, e o prazo cobre o caso em que
        // essa remoção não chegou a acontecer.
        removeOnFail: { age: 24 * 60 * 60 },
      },
    );
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { MAIL_QUEUE_PORT };
