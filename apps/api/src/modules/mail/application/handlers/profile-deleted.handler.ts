// apps/api/src/modules/mail/application/handlers/profile-deleted.handler.ts
//
// O HANDLER do evento "profiles.profile.deleted.v2" — o email de "perfil excluído".
//
// ⚠️ O DESTINATÁRIO É O GERENTE DA EMPRESA (e não o dono do perfil): o
// evento v2 carrega o `tenantId` do perfil, e quem resolve o gerente é a
// MEMBERSHIP DA EMPRESA — uma LEITURA, feita pelo `DESTINATARIO_PORT`.
//
// ⚠️ POR QUE A LEITURA PRECISA DA TRANSAÇÃO: a membership só é visível de
// dentro da transação da mutação (é a RLS que decide o escopo de empresa) —
// e a leitura tem que sair da MESMA transação que a mutação, senão ela
// enxerga um escopo diferente do que a mutação está gravando.
//
// ⚠️ POR QUE `instanceof` E NÃO SÓ O TIPO: o registro entrega o evento pelo
// NOME (`eventName`), e o nome é uma string — a CLASSE é o que prova que o
// evento que chegou é o que este handler sabe tratar. É também o que o gate
// `check-event-driven` mede (ED5: import da CLASSE + uso).

import { randomUUID } from 'node:crypto';
import { ProfileDeletedEvent } from '../../../profiles/domain/events/profile-deleted.event.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';
import type { DestinatarioPort } from '../../domain/ports/destinatario.port.js';

/**
 * O email de "perfil excluído" — um por gerente da empresa.
 *
 * @returns um email por gerente — ou NENHUM, quando o evento não é deste ou
 * o perfil é GLOBAL (perfil global não pertence a nenhuma empresa, e não há
 * gerente para avisar).
 */
export async function handlerDePerfilExcluido(
  evento: DomainEvent,
  destinatario: DestinatarioPort,
): Promise<PendingEmail[]> {
  if (!(evento instanceof ProfileDeletedEvent)) return [];

  // ⚠️ PERFIL GLOBAL NÃO NOTIFICA: `tenantId === null` é o bucket global —
  // não há empresa, e portanto não há gerente. Notificar alguém sobre ele
  // seria notificar a empresa errada.
  if (evento.tenantId === null) return [];

  const gerentes = await destinatario.gerentesDaEmpresa(evento.tenantId);

  return gerentes.map((gerente) => ({
    // O id é o MESMO identificador da linha da outbox e do job da fila (ver
    // `PendingEmail.id`) — e ele é gerado aqui porque a linha ainda não
    // existe no banco.
    id: randomUUID(),
    template: 'perfil-excluido',
    destinatario: { email: gerente.email, nome: gerente.nome },
    payload: { motivo: evento.reason },
    criadoEm: new Date(),
    reference: evento.eventName,
  }));
}
