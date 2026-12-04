// apps/api/src/modules/mail/infrastructure/smtp/nodemailer-mail-sender.spec.ts
//
// pt-BR (T7 — email transacional): o transporte SMTP e o que ele NÃO pode
// deixar passar.
//
// ⚠️ O DUBLÊ DE TRANSPORTE: o adapter recebe o `Transporter` (quem o constrói
// é o módulo, que lê o ambiente). A spec entrega um dublê que CAPTURA a
// mensagem — e é a captura que permite medir o que foi enviado, sem servidor
// SMTP no meio do teste.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - um ASSUNTO com CR/LF (header injection — o SMTP leria a segunda linha
//   como outro header);
// - um `from` que a mensagem pudesse escolher (remetente falsificável);
// - um `reply-to` que a mensagem pudesse escolher (a mesma falsificação,
//   por outro caminho);
// - uma falha de transporte engolida (o email "enviado" que não saiu é o
//   pior estado possível — a fila marcaria enviado).

import { describe, it, expect } from 'vitest';
import type { Transporter } from 'nodemailer';
import { NodemailerMailSender, criaTransporteSmtp } from './nodemailer-mail-sender.js';
import type { MensagemDeEmail } from '../../domain/ports/mail-sender.port.js';

const DE = 'nao-responda@projeto-base.com';
const REPLY_TO = 'suporte@projeto-base.com';

const mensagem = (muda: Partial<MensagemDeEmail> = {}): MensagemDeEmail => ({
  assunto: 'Sua conta foi criada',
  corpoHtml: '<p>Olá</p>',
  corpoTexto: 'Olá',
  destinatario: { email: 'alguem@empresa.com', nome: 'Alguém' },
  ...muda,
});

/** O dublê que captura a mensagem enviada. */
function transporteQueCaptura(): {
  transporter: Transporter;
  capturado: () => Record<string, unknown>;
} {
  let ultima: Record<string, unknown> = {};
  const transporter = {
    sendMail: async (m: Record<string, unknown>) => {
      ultima = m;
      return { messageId: 'capturado' };
    },
  } as unknown as Transporter;
  return { transporter, capturado: () => ultima };
}

describe('NodemailerMailSender', () => {
  it('envia para o destinatário da mensagem, com o assunto e os dois corpos', async () => {
    const { transporter, capturado } = transporteQueCaptura();
    const sender = new NodemailerMailSender(transporter, DE, REPLY_TO);

    await sender.enviar(mensagem());

    const enviada = capturado();
    expect(enviada['to']).toBe('alguem@empresa.com');
    expect(enviada['subject']).toBe('Sua conta foi criada');
    expect(enviada['html']).toBe('<p>Olá</p>');
    expect(enviada['text']).toBe('Olá');
  });

  it('o REMETENTE é o do ambiente — a mensagem nem tem campo para escolher', async () => {
    const { transporter, capturado } = transporteQueCaptura();
    const sender = new NodemailerMailSender(transporter, DE, REPLY_TO);

    await sender.enviar(mensagem());

    expect(capturado()['from']).toBe(DE);
    expect(capturado()['replyTo']).toBe(REPLY_TO);
  });

  it('o ASSUNTO vira UMA LINHA — o CR/LF não passa (header injection)', async () => {
    const { transporter, capturado } = transporteQueCaptura();
    const sender = new NodemailerMailSender(transporter, DE, REPLY_TO);

    await sender.enviar(mensagem({ assunto: 'Conta criada\r\nBcc: vitima@example.com' }));

    const assunto = String(capturado()['subject']);
    expect(assunto).not.toContain('\r');
    expect(assunto).not.toContain('\n');
    expect(assunto).toBe('Conta criadaBcc: vitima@example.com');
  });

  it('a FALHA de transporte PROPAGA — quem chama decide o retry', async () => {
    const transporter = {
      sendMail: async () => {
        throw new Error('SMTP indisponível');
      },
    } as unknown as Transporter;
    const sender = new NodemailerMailSender(transporter, DE, REPLY_TO);

    await expect(sender.enviar(mensagem())).rejects.toThrow('SMTP indisponível');
  });
});

// ⚠️ (revisão do PR #208) O STARTTLS OPORTUNISTA: com `secure: false` na
// porta 587, o nodemailer só usa STARTTLS se o servidor ANUNCIAR — e um
// atacante na rede que remova o anúncio recebe a `SMTP_PASSWORD` em claro.
describe('criaTransporteSmtp', () => {
  const env = (muda: Record<string, string> = {}) => ({
    SMTP_HOST: 'smtp.exemplo.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: 'usuario',
    SMTP_PASSWORD: 'senha',
    NODE_ENV: 'production',
    ...muda,
  });

  /** As opções que o nodemailer de fato aplicou ao transporte. */
  function opcoes(t: Transporter): { secure: boolean; requireTLS: boolean } {
    const o = (t as unknown as { transporter: { options: Record<string, unknown> } }).transporter
      .options;
    return { secure: o['secure'] === true, requireTLS: o['requireTLS'] === true };
  }

  it('em PRODUÇÃO com STARTTLS (587), o TLS é OBRIGATÓRIO', () => {
    expect(opcoes(criaTransporteSmtp(env()))).toEqual({ secure: false, requireTLS: true });
  });

  it('com TLS direto (465), o `secure` basta — e o `requireTLS` não duplica', () => {
    expect(opcoes(criaTransporteSmtp(env({ SMTP_PORT: '465', SMTP_SECURE: 'true' })))).toEqual({
      secure: true,
      requireTLS: false,
    });
  });

  it('em DESENVOLVIMENTO o `requireTLS` fica desligado (o Mailpit não anuncia STARTTLS)', () => {
    expect(opcoes(criaTransporteSmtp(env({ NODE_ENV: 'development' })))).toEqual({
      secure: false,
      requireTLS: false,
    });
  });
});
