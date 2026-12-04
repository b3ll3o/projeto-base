// apps/api/src/shared/infrastructure/prisma/grava-emails-na-outbox.ts
//
// A ESCRITA da outbox — o único lugar do repo que sabe transformar um
// `PendingEmail` em linha de `email_outbox`.
//
// ⚠️ POR QUE O DONO VIVE NO `shared` E NÃO NO BC DE MAIL:
//
// a linha é gravada por TRÊS caminos — o repositório de `users` (na
// transação da mutação), o repositório de `profiles` (na transação da
// mutação) e o adapter da outbox (o `gravar` do port, usado pelo fluxo de
// reset de senha e pelo convite). Três lugares que sabem o mesmo mapeamento
// divergem — e a divergência é um email gravado com o campo errado, que
// ninguém vê até o email não chegar.
//
// E o `shared` é o dono porque o TIPO (`PendingEmail`) já é do `shared` — o
// `shared/domain/pending-email.ts` — e o `shared` não pode importar o BC de
// mail (a dependência aponta para dentro).
//
// ⚠️ POR QUE A ESCRITA PRECISA DA TRANSAÇÃO DO CHAMADOR (ED8):
//
// a linha da outbox é o efeito colateral da mutação, e a ED8 exige que a
// mutação e o registro do efeito colateral sejam a MESMA transação — ou os
// dois acontecem, ou nenhum. Por isso esta função recebe o `tx` e não abre
// o seu.

import type { Prisma } from '@prisma/client';
import type { PendingEmail } from '../../domain/pending-email.js';

/**
 * Grava os emails pendentes na outbox — DENTRO da transação do chamador.
 *
 * @param tx a transação da mutação (é ela que fecha a ED8).
 * @param emails os emails pendentes — a lista pode ser VAZIA (e a lista
 * vazia não abre nem fecha nada).
 */
export async function gravaEmailsNaOutbox(
  tx: Prisma.TransactionClient,
  emails: readonly PendingEmail[],
): Promise<void> {
  if (emails.length === 0) return;

  await tx.emailOutbox.createMany({
    data: emails.map((email) => ({
      id: email.id,
      template: email.template,
      recipientEmail: email.destinatario.email,
      recipientName: email.destinatario.nome,
      reference: email.reference ?? null,
      payload: email.payload as Prisma.InputJsonValue,
      // ⚠️ O ESCOPO DA LINHA: `null` = email global (a sessão de uma empresa
      // não lê a linha global — a RLS é fail-closed). O chamador é quem
      // decide: a mutação sabe o escopo em que ela roda.
      tenantId: email.tenantId ?? null,
      createdAt: email.criadoEm,
    })),
  });
}
