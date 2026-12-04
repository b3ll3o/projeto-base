// apps/api/src/modules/mail/infrastructure/persistence/prisma-outbox-de-email.repository.ts
//
// O ADAPTER do port da outbox — a fila de email no Postgres.
//
// ── AS DUAS CREDENCIAIS, E POR QUÊ ─────────────────────────────────────────
//
// `gravar` roda DENTRO da transação que o CHAMADOR abriu — a transação da
// mutação (ED8: a linha da outbox commita junto com a mutação, ou não
// commita). Quem abre essa transação é o repositório da mutação, e a
// credencial é a DELE.
//
// As outras operações (`reclamar`, `marcarEnviado`, `marcarFalho`, `apagar`)
// são do WORKER — e o worker usa a CREDENCIAL DE SISTEMA, que é a única que
// enxerga a linha GLOBAL da outbox (a RLS é fail-closed: `tenant_id` NULL
// é invisível para a sessão de uma empresa).
//
// ⚠️ `reclamar` é a ÚNICA que precisa do `FOR UPDATE SKIP LOCKED`: dois
// workers disputando a mesma linha não podem sair com ela os dois — e sem
// o SKIP LOCKED o segundo ficaria ESPERANDO a transação do primeiro, o que
// trava a fila inteira atrás de um worker lento.

import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service.js';
import { comEscopoDeSistema } from '../../../../shared/infrastructure/prisma/escopo.js';
import { OUTBOX_DE_EMAIL_PORT } from '../../domain/ports/outbox-de-email.port.js';
import type { OutboxDeEmailPort } from '../../domain/ports/outbox-de-email.port.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

/** A linha da outbox, como o banco a devolve. */
interface LinhaDaOutbox {
  id: string;
  template: string;
  recipient_email: string;
  recipient_name: string | null;
  reference: string | null;
  payload: Prisma.JsonValue;
  tenant_id: string | null;
  created_at: Date;
}

/**
 * Por quanto tempo um claim sem desfecho é considerado ÓRFÃO.
 *
 * ⚠️ (revisão do PR #208) Uma linha `dispatched_at` que não recebeu email
 * (o worker morreu entre o claim e o envio, ou o job falhou nas 5 tentativas
 * sem que ninguém marcasse a falha) ficava parada PARA SEMPRE — e o `payload`
 * dela, que pode carregar o token cru do reset, ficava na tabela para sempre.
 * Passado este prazo, `reclamar` devolve a linha para a fila.
 *
 * Os 5 minutos são MAIORES que a soma do backoff das 5 tentativas
 * (5 s + 10 s + 20 s + 40 s ≈ 75 s): um job que ainda está tentando não é
 * órfão, e o `jobId` idempotente faz o reenvio ser ignorado enquanto o job
 * existe.
 */
export const PRAZO_DO_CLAIM_ORFAO_MS = 5 * 60_000;

/**
 * O motivo da falha, sem o que pode ser segredo.
 *
 * ⚠️ (revisão do PR #208) A mensagem de erro crua pode embutir o que a
 * chamada levava (o Prisma ecoa os argumentos da invocação, e o `payload`
 * carrega o token cru do reset). URL e sequência hex longa viram marcador.
 *
 * ⚠️ O LIMITE é declarado: o token é hex de 64 caracteres, e é isso que o
 * padrão cobre. Um segredo em base64 ou JWT passaria — e um id legítimo de
 * 32+ hex (um `message-id`) perde-se como diagnóstico.
 */
export function motivoSemSegredo(erro: string): string {
  return erro
    .replace(/https?:\/\/\S+/g, '[url]')
    .replace(/\b[0-9a-f]{32,}\b/gi, '[hex]')
    .slice(0, 500);
}

@Injectable()
export class PrismaOutboxDeEmailRepository implements OutboxDeEmailPort<Prisma.TransactionClient> {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  /**
   * Grava o email pendente como linha da outbox — NA TRANSAÇÃO DO CHAMADOR.
   *
   * ⚠️ O `id` é o MESMO identificador do job da fila (`jobId = outboxId`):
   * é ele que torna o envio idempotente — reenfileirar o mesmo id não manda
   * o mesmo email duas vezes.
   */
  async gravar(email: PendingEmail, transacao: Prisma.TransactionClient): Promise<void> {
    await transacao.emailOutbox.create({
      data: {
        id: email.id,
        template: email.template,
        recipientEmail: email.destinatario.email,
        recipientName: email.destinatario.nome,
        reference: email.reference ?? null,
        payload: email.payload as Prisma.InputJsonValue,
        tenantId: email.tenantId ?? null,
        createdAt: email.criadoEm,
      },
    });
  }

  /**
   * Carrega a linha pelo id — é o que o worker faz antes de renderizar.
   *
   * ⚠️ (revisão do PR #208) A LINHA JÁ ENVIADA (ou já falhada) NÃO É
   * CARREGADA: sem este filtro, `enviar` OK → `marcarEnviado` OK →
   * `apagar` lançando → retry do BullMQ → a linha ainda existe, com
   * `sent_at` preenchido → o email era enviado DE NOVO.
   */
  async carregar(outboxId: string): Promise<PendingEmail | null> {
    const linha = await comEscopoDeSistema(async (tx) =>
      tx.emailOutbox.findUnique({ where: { id: outboxId, sentAt: null, failedAt: null } }),
    );
    if (linha === null) return null;
    return {
      id: linha.id,
      template: linha.template,
      destinatario: { email: linha.recipientEmail, nome: linha.recipientName },
      payload: (linha.payload ?? {}) as Record<string, unknown>,
      tenantId: linha.tenantId,
      reference: linha.reference,
      criadoEm: linha.createdAt,
    };
  }

  /**
   * Reclama até `limite` linhas pendentes — e MARCA o reclaim em
   * `dispatched_at`, na mesma transação.
   *
   * ⚠️ O `FOR UPDATE SKIP LOCKED` é o que impede dois workers de pegarem a
   * mesma linha; e o `dispatched_at` é o que diz "essa linha já foi
   * reclamada" — é o índice que o dispatcher varre.
   *
   * ⚠️ (revisão do PR #208) E O CLAIM ÓRFÃO VOLTA: a linha reclamada há
   * mais de `PRAZO_DO_CLAIM_ORFAO_MS` sem `sent_at` nem `failed_at` é
   * devolvida para a fila — sem isto, um crash entre o claim e o envio
   * perdia o email em silêncio, para sempre.
   */
  async reclamar(limite: number): Promise<PendingEmail[]> {
    const orfaoAte = new Date(Date.now() - PRAZO_DO_CLAIM_ORFAO_MS);
    return comEscopoDeSistema(async (tx) => {
      const linhas = await tx.$queryRaw<LinhaDaOutbox[]>`
        SELECT "id", "template", "recipient_email", "recipient_name", "reference",
               "payload", "tenant_id", "created_at"
        FROM "email_outbox"
        WHERE "sent_at" IS NULL
          AND "failed_at" IS NULL
          AND ("dispatched_at" IS NULL OR "dispatched_at" < ${orfaoAte})
        ORDER BY "created_at" ASC
        LIMIT ${limite}
        FOR UPDATE SKIP LOCKED
      `;

      if (linhas.length === 0) return [];

      await tx.emailOutbox.updateMany({
        where: { id: { in: linhas.map((l) => l.id) } },
        data: { dispatchedAt: new Date() },
      });

      return linhas.map((l) => ({
        id: l.id,
        template: l.template,
        destinatario: { email: l.recipient_email, nome: l.recipient_name },
        payload: (l.payload ?? {}) as Record<string, unknown>,
        tenantId: l.tenant_id,
        reference: l.reference,
        criadoEm: l.created_at,
      }));
    });
  }

  /** Marca a linha como enviada. */
  async marcarEnviado(outboxId: string): Promise<void> {
    await comEscopoDeSistema(async (tx) => {
      await tx.emailOutbox.updateMany({
        where: { id: outboxId },
        // ⚠️ (revisão do PR #208) O `payload` é ZERADO aqui, e não só na
        // poda: se o `apagar` falhar nas 5 tentativas, a linha fica enviada
        // para sempre — e o token cru do reset não pode ir junto.
        data: { sentAt: new Date(), error: null, payload: {} },
      });
    });
  }

  /**
   * Marca a linha como falhada, guardando o motivo.
   *
   * ⚠️ O motivo é texto de DIAGNÓSTICO — e ele NÃO pode carregar o link do
   * reset (o token). O log do worker trunca o hash; aqui mora só a causa.
   *
   * ⚠️ (revisão do PR #208) O `payload` é ZERADO: a linha que falhou não é
   * podada (ela é o registro do que não saiu), e o `payload` pode carregar o
   * token cru do reset — que precisa morrer com o email, não ficar na tabela
   * para sempre. O `sent_at IS NULL` do `where` impede que uma falha
   * tardia sobrescreva uma linha que já saiu.
   */
  async marcarFalho(outboxId: string, erro: string): Promise<void> {
    await comEscopoDeSistema(async (tx) => {
      await tx.emailOutbox.updateMany({
        where: { id: outboxId, sentAt: null },
        data: { failedAt: new Date(), error: motivoSemSegredo(erro), payload: {} },
      });
    });
  }

  /**
   * Apaga a linha — a PODA.
   *
   * ⚠️ A poda é o que faz o segredo que morre com a linha: o `payload` da
   * linha enviada pode carregar o token cru do reset de senha, e o token
   * precisa morrer com o email — não ficar na fila para sempre.
   *
   * ⚠️ (revisão do PR #208) SÓ A LINHA ENVIADA É APAGADA: a que falhou é o
   * registro do que não saiu, e a que ninguém enviou ainda não pode sumir.
   * É o que permite ao worker chamar `apagar` também no ramo "a linha não
   * foi carregada" (o retry depois de o `apagar` ter lançado).
   */
  async apagar(outboxId: string): Promise<void> {
    await comEscopoDeSistema(async (tx) => {
      await tx.emailOutbox.deleteMany({ where: { id: outboxId, sentAt: { not: null } } });
    });
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { OUTBOX_DE_EMAIL_PORT };
