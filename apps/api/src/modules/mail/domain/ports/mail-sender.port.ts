// apps/api/src/modules/mail/domain/ports/mail-sender.port.ts
//
// O PORT de envio de email (SMTP).
//
// ── POR QUE ESTE PORT MORA EM `mail/` E NÃO EM `shared/` ───────────────────
//
// o envio é um detalhe do BC de email. O `shared` fala de DOMÍNIO
// (eventos, tipos), não de transporte. Quem precisa enviar é o BC de mail.
//
// ── POR QUE O DOMÍNIO NÃO IMPLEMENTA ISSO ─────────────────────────────────
//
// o SMTP é rede: `nodemailer` fala com um servidor externo. O domínio sabe a
// NECESSIDADE ("este email vai para este destinatário"); a infraestrutura
// sabe o COMO.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*` (a regra `ddd-h1`, aplicada pelo `stack-code-reviewer` e pelo
// gate ESLint `no-domain-imports-from-infra`).

import type { DestinatarioDeEmail } from '../../../../shared/domain/pending-email.js';

/** Token de injeção de dependência para `MailSenderPort`. */
export const MAIL_SENDER_PORT = Symbol('MailSenderPort');

/**
 * A mensagem que sai.
 *
 * ⚠️ O `de` (from) NÃO ESTÁ AQUI — e é de propósito: o remetente é FIXO e
 * vem do AMBIENTE (`SMTP_FROM`), dentro do adapter. Um `from` que a
 * mensagem pudesse carregar seria um remetente falsificável — e o campo no
 * tipo seria uma convite a preenchê-lo.
 */
export interface MensagemDeEmail {
  /** O assunto, em LINHA ÚNICA (CR/LF removido — sem header injection). */
  readonly assunto: string;
  /** O corpo em HTML. */
  readonly corpoHtml: string;
  /** O corpo em texto puro (o `text/plain` do mesmo email). */
  readonly corpoTexto: string;
  /**
   * Quem recebe.
   *
   * ⚠️ O TIPO É IMPORTADO, e não redeclarado (MEDIDO 2026-12-03, achado da
   * revisão do T4): a forma `{ email, nome }` tem UM dono — o
   * `DestinatarioDeEmail`, em `shared/domain`. Redeclarar aqui é ter dois
   * donos da mesma forma, e a divergência entre eles é o tipo de defeito que
   * ninguém vê até um `assign` falhar em outro arquivo.
   */
  readonly destinatario: DestinatarioDeEmail;
}

/**
 * O port de envio.
 */
export interface MailSenderPort {
  /**
   * Envia a mensagem.
   *
   * ⚠️ Lança em falha de transporte: quem chama decide se insiste (o worker
   * de fila faz retry com backoff) ou se propaga.
   */
  enviar(mensagem: MensagemDeEmail): Promise<void>;
}
