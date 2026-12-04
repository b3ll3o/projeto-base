// apps/api/src/modules/mail/infrastructure/worker/mail-send.worker.ts
//
// O WORKER DE ENVIO — o que transforma uma linha da outbox em um email que
// saiu.
//
// ⚠️ O JOB LEVA SÓ O `outboxId`: o conteúdo é carregado do Postgres aqui,
// no momento do envio. É o que mantém o segredo (o token do reset de senha)
// fora do Redis.
//
// ⚠️ A LINHA É APAGADA DEPOIS DO ENVIO, e isso é o que mata o segredo: o
// `payload` da linha pode carregar o token cru, e o token precisa morrer
// COM o email — não ficar na fila para sempre. (A retenção das linhas que
// FALHARAM é a pendência registrada no repo: elas podem carregar o token
// até a poda do follow-up.)
//
// ⚠️ A FALHA PROPAGA: o BullMQ é quem faz o retry, com backoff. Uma falha
// engolida aqui marcaria a linha como enviada sem email nenhum.

import { Inject, Injectable } from '@nestjs/common';
import { OUTBOX_DE_EMAIL_PORT } from '../../domain/ports/outbox-de-email.port.js';
import type { OutboxDeEmailPort } from '../../domain/ports/outbox-de-email.port.js';
import { MAIL_SENDER_PORT } from '../../domain/ports/mail-sender.port.js';
import type { MailSenderPort } from '../../domain/ports/mail-sender.port.js';
import type { MailJob } from '../../domain/ports/mail-queue.port.js';
import { renderizaEmail } from '../design/templates.js';
import type { NomeTemplate } from '../design/templates.js';

/**
 * O token da URL base do app.
 *
 * ⚠️ É um TOKEN, e não uma `string` solta no construtor: o `tsx`/`esbuild`
 * (o que roda os testes e o `pnpm worker`) NÃO emitem a metadata de DI, e
 * sem o token o Nest resolve o parâmetro como `undefined` — o mesmo modo de
 * falha que o `JwtAuthGuard` do repo já documenta.
 */
export const APP_URL = Symbol('AppUrl');

@Injectable()
export class MailSendWorker {
  constructor(
    @Inject(OUTBOX_DE_EMAIL_PORT) private readonly outbox: OutboxDeEmailPort,
    @Inject(MAIL_SENDER_PORT) private readonly sender: MailSenderPort,
    /** A URL base do app — de onde sai o CTA dos emails. */
    @Inject(APP_URL) private readonly urlBase: string,
  ) {}

  /**
   * Envia o email de uma linha da outbox.
   */
  async processar(job: MailJob): Promise<void> {
    const linha = await this.outbox.carregar(job.outboxId);

    // ⚠️ A LINHA NÃO EXISTE = o email JÁ SAIU (a linha foi apagada depois
    // do envio) — ou o id é inválido. Nos dois casos, não há o que enviar, e
    // "não enviar" é o resultado CORRETO: é o que torna a reexecução do job
    // inofensiva.
    if (linha === null) return;

    const payload = linha.payload;
    const renderizado = renderizaEmail(linha.template as NomeTemplate, {
      urlBase: this.urlBase,
      nome: typeof payload['nome'] === 'string' ? payload['nome'] : null,
      empresa: typeof payload['empresa'] === 'string' ? payload['empresa'] : null,
      // ⚠️ O LINK SECRETO CHEGA PRONTO: o template nunca concatena token em
      // URL — quem monta o link é quem tem o token (o fluxo de reset, o de
      // convite), e ele morre na poda da outbox.
      linkSecreto: typeof payload['link'] === 'string' ? payload['link'] : null,
    });

    await this.sender.enviar({
      assunto: renderizado.assunto,
      corpoHtml: renderizado.html,
      corpoTexto: renderizado.texto,
      destinatario: linha.destinatario,
    });

    await this.outbox.marcarEnviado(linha.id);
    // A PODA: o segredo que a linha carregava morre com ela.
    await this.outbox.apagar(linha.id);
  }
}
