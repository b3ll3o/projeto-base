// apps/api/src/worker.ts
//
// O PROCESSO DO WORKER DE EMAIL.
//
// ⚠️ POR QUE UM PROCESSO SEPARADO DA API:
//
// o worker precisa da CREDENCIAL DE SISTEMA — a única que enxerga a linha
// GLOBAL da outbox (a RLS é fail-closed, e a linha global é a do reset de
// senha). A API roda com a credencial de runtime, e essa não pode ler (nem
// deveria) o payload global.
//
// ⚠️ O DISPATCHER É O TIMER, e o WORKER É O CONSUMIDOR: o dispatcher
// pergunta "o que há de novo?" de tempos em tempos e enfileira; o worker
// do BullMQ processa cada job. Separar os dois é o que dá retry com
// backoff ao envio (que é do worker) sem transformar o polling em um
// job repetido.
//
// Uso: `node dist/worker.js` (ou `pnpm --filter @projeto/api worker`).

import { NestFactory } from '@nestjs/core';
import { Worker } from 'bullmq';
import {
  MailWorkerModule,
  conexaoDoRedis,
} from './modules/mail/infrastructure/worker/mail-worker.module.js';
import {
  APP_URL,
  MailSendWorker,
  esgotouAsTentativas,
} from './modules/mail/infrastructure/worker/mail-send.worker.js';
import { MailDispatcherWorker } from './modules/mail/infrastructure/worker/mail-dispatcher.worker.js';
import { NOME_DA_FILA } from './modules/mail/infrastructure/queue/bullmq-mail-queue.js';
import { motivoSemSegredo } from './modules/mail/infrastructure/persistence/prisma-outbox-de-email.repository.js';
import { JANELA_DO_DISPATCHER_MS } from './modules/mail/infrastructure/worker/mail-dispatcher.worker.js';

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(MailWorkerModule, {
    logger: ['error', 'warn', 'log'],
  });

  const url = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
  const conexao = conexaoDoRedis(url);

  // O CONSUMIDOR: um job por linha da outbox. O retry (com backoff) é do
  // BullMQ — e a falha do processador propaga, que é o que faz o retry
  // existir.
  const processador = app.get(MailSendWorker);
  const worker = new Worker(
    NOME_DA_FILA,
    async (job) => {
      await processador.processar(job.data as { outboxId: string });
    },
    { connection: conexao },
  );

  worker.on('failed', (job, erro) => {
    // ⚠️ O `console.error` e não o Pino: este processo é um
    // `createApplicationContext` SEM HTTP — e o Pino do repo é o middleware
    // HTTP (ele liga o `req` ao log). O log do processo vai no stdout, e o
    // driver de container o recolhe.
    // ⚠️ (revisão do PR #208) O motivo vai SANITIZADO para o log também: a
    // mensagem crua pode embutir o que a chamada levava.
    console.error(
      '[worker] email falhou',
      job?.id,
      motivoSemSegredo(erro?.message ?? 'falha sem mensagem'),
    );

    // ⚠️ (revisão do PR #208) As tentativas ACABARAM: a linha precisa ser
    // marcada como falhada — sem isto ela ficava para sempre com
    // `dispatched_at` preenchido e `sent_at`/`failed_at` NULL, e o email se
    // perdia em silêncio.
    //
    // ⚠️ O `void` é deliberado: o BullMQ não espera o handler, e uma
    // marcação que falha (o banco fora, que é a causa provável da falha do
    // envio) é recuperada pelo reclaim — a linha volta para a fila em 5 min
    // porque o job falho SAI do Redis aqui.
    if (job !== undefined && esgotouAsTentativas(job)) {
      const { outboxId } = job.data as { outboxId: string };
      void processador
        .marcarFalhaDefinitiva(outboxId, erro?.message ?? 'falha sem mensagem')
        .catch((erroAoMarcar: unknown) => {
          console.error('[worker] não conseguiu marcar a falha', outboxId, erroAoMarcar);
        })
        // ⚠️ (revisão do PR #208) O JOB FALHO SAI DO REDIS: enquanto ele
        // existe, o `add` do dispatcher com o mesmo `jobId` é no-op, e o
        // reclaim de 5 min não devolveria a linha. O registro do que não
        // saiu é a linha da outbox (`failed_at` + o motivo).
        .then(() => job.remove())
        .catch((erroAoRemover: unknown) => {
          console.error('[worker] não conseguiu remover o job falho', job.id, erroAoRemover);
        });
    }
  });

  // O DISPATCHER: o timer que pergunta o que há de novo.
  const dispatcher = app.get(MailDispatcherWorker);
  const timer = setInterval(() => {
    void dispatcher.despachar().catch((erro: unknown) => {
      console.error('[worker] dispatcher falhou', erro);
    });
  }, JANELA_DO_DISPATCHER_MS);

  const encerra = async (): Promise<void> => {
    clearInterval(timer);
    await worker.close();
    await app.close();
  };

  process.on('SIGTERM', () => void encerra());
  process.on('SIGINT', () => void encerra());

  console.log(
    `[worker] email no ar — fila ${NOME_DA_FILA}, url base ${app.get(APP_URL)}, intervalo ${JANELA_DO_DISPATCHER_MS}ms`,
  );
}

main().catch((erro: unknown) => {
  console.error('[worker] não subiu', erro);
  process.exit(1);
});
