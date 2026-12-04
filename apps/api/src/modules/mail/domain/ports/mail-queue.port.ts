// apps/api/src/modules/mail/domain/ports/mail-queue.port.ts
//
// O PORT da fila de email.
//
// ── POR QUE O JOB NÃO LEVA O EMAIL ─────────────────────────────────────────
//
// ⚠️ O job carrega SÓ o id da linha da outbox. Nem o destinatário, nem o
// token, nem o template.
//
// São três Razões, e as três são medidas:
//
//  1. SEGREDO: o payload da outbox pode carregar o token cru do reset de
//     senha. O broker (Redis) é um lugar onde o segredo fica mais tempo e
//     mais visível (chaves, `KEYS`, dump) do que a linha da outbox — que morre
//     na poda. O job leva o id; o segredo fica na linha.
//
//  2. IDEMPOTÊNCIA: o `jobId` é o id da linha da outbox. Reentregar o mesmo
//     job não manda o mesmo email duas vezes — o worker carrega a linha e
//     confere o estado.
//
//  3. TAMANHO E LEITURA: quem lê o job precisa do email inteiro para renderizar
//     o template. Se o job levasse o email, o worker teria duas fontes do
//     mesmo dado (a linha e o job) — e a divergência entre elas é um email
//     enviado com o template velho.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

/** Token de injeção de dependência para `MailQueuePort`. */
export const MAIL_QUEUE_PORT = Symbol('MailQueuePort');

/**
 * O job da fila — e ele NÃO leva o email.
 *
 * ⚠️ É só o id da linha da outbox: o worker carrega a linha, renderiza o
 * template e envia.
 */
export interface MailJob {
  readonly outboxId: string;
}

/**
 * O port da fila.
 */
export interface MailQueuePort {
  /**
   * Enfileira o job.
   *
   * ⚠️ O `jobId` da fila é o `outboxId`: reentregar o mesmo job não produz
   * um segundo email.
   */
  enfileirar(job: MailJob): Promise<void>;
}
