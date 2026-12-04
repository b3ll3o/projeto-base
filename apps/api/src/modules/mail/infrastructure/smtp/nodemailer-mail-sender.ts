// apps/api/src/modules/mail/infrastructure/smtp/nodemailer-mail-sender.ts
//
// O ADAPTER do envio por SMTP (`nodemailer`).
//
// ⚠️ O `from` É FIXO, E VEM DO AMBIENTE:
//
// um `from` que o PAYLOAD pudesse escolher seria um remetente falsificável
// — e o `nodemailer` não verifica de quem é o endereço. O valor vem de
// `SMTP_FROM`, e o adapter ignora qualquer `de` que a mensagem traga
// (que é o valor do ambiente, por construção).
//
// ⚠️ O ASSUNTO É SEMPRE LINHA ÚNICA:
//
// um `\r\n` no assunto é um HEADER INJECTION — o SMTP leria a segunda linha
// como outro header (um `Bcc` que ninguém pediu). O `textoDeEmail` remove
// os caracteres de controle, e é o que fecha isso.
//
// ⚠️ O `replyTo` É FIXO TAMBÉM: um `reply-to` que o dado escolhesse seria a
// mesma falsificação, por outro caminho.
//
// ⚠️ A FALHA DE TRANSPORTE LANÇA, e o chamador decide: quem chama é o
// WORKER, e o worker faz o retry com backoff. O lance é uma exceção de
// transporte — e ela NÃO pode ser engolida aqui, porque um email "enviado"
// que não saiu é o pior estado possível (a fila marcaria enviado).

import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { MAIL_SENDER_PORT } from '../../domain/ports/mail-sender.port.js';
import type { MailSenderPort, MensagemDeEmail } from '../../domain/ports/mail-sender.port.js';
import { textoDeEmail } from '../../domain/texto-de-email.js';

@Injectable()
export class NodemailerMailSender implements MailSenderPort {
  private readonly logger = new Logger(NodemailerMailSender.name);

  /**
   * @param transporter o transporte SMTP — quem o constrói é o módulo (ele
   * lê o ambiente), e não o adapter. ⚠️ A SEPARAÇÃO É O QUE DÁ DENTE AO
   * SPEC: o adapter recebe o transporte, e a spec entrega um dublê que
   * CAPTURA a mensagem — sem servidor SMTP no meio do teste.
   * @param de o ENDEREÇO REMETENTE (`SMTP_FROM`), fixo.
   * @param replyTo o endereço de resposta, fixo (o mesmo do remetente).
   */
  constructor(
    private readonly transporter: Transporter,
    private readonly de: string,
    private readonly replyTo: string,
  ) {}

  /**
   * Envia a mensagem.
   */
  async enviar(mensagem: MensagemDeEmail): Promise<void> {
    const assunto = textoDeEmail(mensagem.assunto);
    const corpoTexto = textoDeEmail(mensagem.corpoTexto);

    await this.transporter.sendMail({
      // ⚠️ O REMETENTE E O `replyTo` SÃO OS DO AMBIENTE — os da mensagem são
      // IGNORADOS de propósito (ver o cabeçalho do arquivo).
      from: this.de,
      replyTo: this.replyTo,
      to: mensagem.destinatario.email,
      subject: assunto,
      text: corpoTexto,
      html: mensagem.corpoHtml,
    });

    this.logger.debug({ destinatario: mensagem.destinatario.email }, 'email enviado');
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { MAIL_SENDER_PORT };

/**
 * O TRANSPORTE SMTP, montado do ambiente.
 *
 * ⚠️ A AUTENTICAÇÃO SÓ ENTRA QUANDO HÁ CREDENCIAL: o Mailpit do dev NÃO
 * suporta AUTH (medido: `SMTPNotSupportedError`), e mandar `auth` sem
 * usuário derruba o envio.
 *
 * ⚠️ O `secure` vem do ambiente como STRING (`'false'`), e o `nodemailer`
 * compara boolean — daí o `=== 'true'`.
 *
 * ⚠️ (revisão do PR #208) FORA DO DESENVOLVIMENTO, O STARTTLS É OBRIGATÓRIO
 * (`requireTLS`): com `secure: false` na porta 587 o STARTTLS é
 * OPORTUNISTA, e um atacante na rede que remova o `STARTTLS` do servidor
 * recebe a `SMTP_PASSWORD` em claro. No desenvolvimento ele fica desligado
 * porque o Mailpit não anuncia STARTTLS.
 */
export function criaTransporteSmtp(env: {
  SMTP_HOST: string;
  SMTP_PORT: string;
  SMTP_SECURE: string;
  SMTP_USER: string;
  SMTP_PASSWORD: string;
  NODE_ENV: string;
}): Transporter {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT),
    secure: env.SMTP_SECURE === 'true',
    requireTLS: env.SMTP_SECURE !== 'true' && env.NODE_ENV === 'production',
    ...(env.SMTP_USER !== '' ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
  });
}
