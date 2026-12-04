// apps/api/src/modules/mail/infrastructure/worker/mail-worker.module.ts
//
// O MÓDULO DO WORKER — o grafo de DI do processo que envia os emails.
//
// ⚠️ POR QUE UM PROCESSO SEPARADO: o worker é um `createApplicationContext`
// (sem HTTP), e ele roda com a CREDENCIAL DE SISTEMA — a única que enxerga
// a linha global da outbox (a RLS é fail-closed). A API nunca precisa
// desse acesso.
//
// ⚠️ A CONEXÃO DO REDIS VEM DA URL, não de um `ioredis` compartilhado: o
// BullMQ cria a própria conexão a partir de `{ host, port, password }`, e
// isso evita acoplar a versão do `ioredis` do app à versão que o BullMQ
// usa por dentro.

import { Module } from '@nestjs/common';
import { Queue } from 'bullmq';
import { PrismaModule } from '../../../../shared/infrastructure/prisma/prisma.module.js';
import { MailModule } from '../../mail.module.js';
import { MAIL_QUEUE_PORT } from '../../domain/ports/mail-queue.port.js';
import { NOME_DA_FILA } from '../queue/bullmq-mail-queue.js';
import { MailDispatcherWorker } from './mail-dispatcher.worker.js';
import { MailSendWorker } from './mail-send.worker.js';

/** O token da FILA (a instância do BullMQ). */
export const MAIL_QUEUE = Symbol('MailQueue');

/** O token da URL base do app — de onde sai o CTA dos emails. */
export const APP_URL = Symbol('AppUrl');

/**
 * A conexão do Redis, lida da `REDIS_URL`.
 *
 * ⚠️ A senha vem da URL quando ela existe — e ela NÃO existe no compose
 * (o Redis é interno, sem `requirepass`; a decisão está no registro de
 * pendências do repo).
 */
export function conexaoDoRedis(url: string): { host: string; port: number; password?: string } {
  const u = new URL(url);
  const conexao: { host: string; port: number; password?: string } = {
    host: u.hostname,
    port: Number(u.port || 6379),
  };
  if (u.password !== '') conexao.password = decodeURIComponent(u.password);
  return conexao;
}

@Module({
  imports: [PrismaModule, MailModule],
  providers: [
    {
      provide: MAIL_QUEUE,
      useFactory: (): Queue => {
        const url = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
        return new Queue(NOME_DA_FILA, { connection: conexaoDoRedis(url) });
      },
    },
    {
      provide: MAIL_QUEUE_PORT,
      useExisting: MAIL_QUEUE,
    },
    {
      provide: APP_URL,
      useFactory: (): string => process.env['APP_URL'] ?? 'http://localhost:3000',
    },
    MailDispatcherWorker,
    MailSendWorker,
  ],
  exports: [MAIL_QUEUE, APP_URL, MailDispatcherWorker, MailSendWorker],
})
export class MailWorkerModule {}
