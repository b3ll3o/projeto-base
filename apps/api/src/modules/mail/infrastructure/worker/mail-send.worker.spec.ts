// apps/api/src/modules/mail/infrastructure/worker/mail-send.worker.spec.ts
//
// pt-BR (T8 — email transacional): o worker de ENVIO.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - enviar um email DUAS vezes (a linha não existe = já saiu);
// - marcar a linha como enviada SEM enviar (a ordem é: enviar → marcar →
//   podar);
// - engolir a falha do SMTP (é o retry do BullMQ que depende dela);
// - vazar o segredo: o job carrega SÓ o `outboxId`, e o conteúdo vem do
//   Postgres.

import { describe, it, expect } from 'vitest';
import { MailSendWorker, esgotouAsTentativas } from './mail-send.worker.js';
import type { OutboxDeEmailPort } from '../../domain/ports/outbox-de-email.port.js';
import type { MailSenderPort, MensagemDeEmail } from '../../domain/ports/mail-sender.port.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

const linha = (muda: Partial<PendingEmail> = {}): PendingEmail => ({
  id: 'outbox-1',
  template: 'usuario-criado',
  destinatario: { email: 'alguem@empresa.com', nome: 'João da Silva' },
  payload: { nome: 'João da Silva' },
  criadoEm: QUANDO,
  ...muda,
});

/** A outbox dublê — ela registra o que foi feito com a linha. */
function outboxDuble(existente: PendingEmail | null): {
  port: OutboxDeEmailPort;
  chamadas: string[];
} {
  const chamadas: string[] = [];
  const port: OutboxDeEmailPort = {
    carregar: async (id: string) => {
      chamadas.push(`carregar:${id}`);
      return existente;
    },
    gravar: async () => {
      chamadas.push('gravar');
    },
    reclamar: async () => {
      chamadas.push('reclamar');
      return [];
    },
    marcarEnviado: async (id: string) => {
      chamadas.push(`marcarEnviado:${id}`);
    },
    marcarFalho: async (id: string) => {
      chamadas.push(`marcarFalho:${id}`);
    },
    apagar: async (id: string) => {
      chamadas.push(`apagar:${id}`);
    },
  } as unknown as OutboxDeEmailPort;
  return { port, chamadas };
}

/** O sender dublê — ele captura a mensagem e pode falhar. */
function senderDuble(falha?: Error): { port: MailSenderPort; enviadas: MensagemDeEmail[] } {
  const enviadas: MensagemDeEmail[] = [];
  const port: MailSenderPort = {
    enviar: async (mensagem) => {
      if (falha !== undefined) throw falha;
      enviadas.push(mensagem);
    },
  };
  return { port, enviadas };
}

describe('MailSendWorker', () => {
  it('carrega a linha, envia, marca e poda — nessa ordem', async () => {
    const { port: outbox, chamadas } = outboxDuble(linha());
    const { port: sender, enviadas } = senderDuble();
    const worker = new MailSendWorker(outbox, sender, 'https://app.exemplo');

    await worker.processar({ outboxId: 'outbox-1' });

    expect(chamadas).toEqual(['carregar:outbox-1', 'marcarEnviado:outbox-1', 'apagar:outbox-1']);
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0]?.destinatario.email).toBe('alguem@empresa.com');
    // O ASSUNTO É O DO TEMPLATE — e é uma linha (o template já garante).
    expect(enviadas[0]?.assunto).toBe('Sua conta foi criada');
    expect(enviadas[0]?.corpoHtml).toContain('João da Silva');
  });

  it('a linha que NÃO EXISTE não gera email nenhum — e a poda ainda é tentada', async () => {
    const { port: outbox, chamadas } = outboxDuble(null);
    const { port: sender, enviadas } = senderDuble();
    const worker = new MailSendWorker(outbox, sender, 'https://app.exemplo');

    await worker.processar({ outboxId: 'outbox-que-nao-existe' });

    expect(enviadas).toHaveLength(0);
    // ⚠️ (revisão do PR #208) O `apagar` no ramo vazio é o que poda a linha
    // que foi ENVIADA e cuja poda falhou (o `apagar` só apaga linha com
    // `sent_at`); para a linha que não existe, é no-op.
    expect(chamadas).toEqual(['carregar:outbox-que-nao-existe', 'apagar:outbox-que-nao-existe']);
  });

  it('a FALHA do SMTP propaga — e a linha NÃO é marcada como enviada', async () => {
    const { port: outbox, chamadas } = outboxDuble(linha());
    const { port: sender } = senderDuble(new Error('SMTP indisponível'));
    const worker = new MailSendWorker(outbox, sender, 'https://app.exemplo');

    await expect(worker.processar({ outboxId: 'outbox-1' })).rejects.toThrow('SMTP indisponível');

    // ⚠️ O QUE NÃO PODE ACONTECER: a linha ser marcada como enviada sem
    // email nenhum — a fila marcaria enviado, e o email nunca chegaria.
    expect(chamadas).toEqual(['carregar:outbox-1']);
  });

  it('o LINK SECRETO chega pronto do payload — o worker não concatena token', async () => {
    const { port: outbox } = outboxDuble(
      linha({
        template: 'recuperacao-de-senha',
        payload: { link: 'https://app.exemplo/reset?token=abc' },
      }),
    );
    const { port: sender, enviadas } = senderDuble();
    const worker = new MailSendWorker(outbox, sender, 'https://app.exemplo');

    await worker.processar({ outboxId: 'outbox-1' });

    expect(enviadas[0]?.corpoHtml).toContain('https://app.exemplo/reset?token=abc');
  });

  // ⚠️ (revisão do PR #208) `marcarFalho` não tinha chamador: a linha que
  // esgotava as tentativas do BullMQ ficava para sempre sem `failed_at`.
  it('as tentativas acabaram: a linha é marcada como FALHADA, e nada é enviado', async () => {
    const { port: outbox, chamadas } = outboxDuble(linha());
    const { port: sender, enviadas } = senderDuble();
    const worker = new MailSendWorker(outbox, sender, 'https://app.exemplo');

    await worker.marcarFalhaDefinitiva('outbox-1', 'SMTP indisponível');

    expect(chamadas).toEqual(['marcarFalho:outbox-1']);
    expect(enviadas).toHaveLength(0);
  });
});

describe('esgotouAsTentativas', () => {
  // ⚠️ (revisão do PR #208) A decisão vivia no `main()` do `worker.ts`, sem
  // seam de teste — e comparava com a constante do módulo, não com o que o
  // job declara.
  it('as tentativas do JOB acabaram', () => {
    expect(esgotouAsTentativas({ attemptsMade: 5, opts: { attempts: 5 } })).toBe(true);
    expect(esgotouAsTentativas({ attemptsMade: 4, opts: { attempts: 5 } })).toBe(false);
  });

  it('o job sem `attempts` declarado tem UMA tentativa', () => {
    expect(esgotouAsTentativas({ attemptsMade: 1, opts: {} })).toBe(true);
    expect(esgotouAsTentativas({ attemptsMade: 0, opts: {} })).toBe(false);
  });

  it('o job com OUTRO `attempts` é decidido pelo que ele declara', () => {
    expect(esgotouAsTentativas({ attemptsMade: 2, opts: { attempts: 2 } })).toBe(true);
  });
});
