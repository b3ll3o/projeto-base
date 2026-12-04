// apps/api/src/modules/mail/application/handlers/user-updated.handler.ts
//
// O HANDLER do evento "users.user.updated.v2" — o email de "conta atualizada".
//
// ⚠️ POR QUE O DESTINATÁRIO VEM DO EVENTO (e não de uma LEITURA):
//
// no momento da mutação a linha ainda NÃO foi gravada — e a leitura de
// dentro da transação não enxerga a escrita que ela própria fez. O evento
// v2 carrega o e-mail e o nome no instante da emissão, e é por ele que este
// handler endereça.
//
// ⚠️ POR QUE `instanceof` E NÃO SÓ O TIPO: o registro entrega o evento pelo
// NOME (`eventName`), e o nome é uma string — a CLASSE é o que prova que o
// evento que chegou é o que este handler sabe tratar. É também o que o gate
// `check-event-driven` mede (ED5: import da CLASSE + uso).

import { randomUUID } from 'node:crypto';
import { UserUpdatedEvent } from '../../../users/domain/events/user-updated.event.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

/**
 * O email de "conta atualizada".
 *
 * @returns um email só — ou NENHUM, quando o evento não é deste.
 */
export function handlerDeUsuarioAtualizado(evento: DomainEvent): PendingEmail[] {
  if (!(evento instanceof UserUpdatedEvent)) return [];

  return [
    {
      // O id é o MESMO identificador da linha da outbox e do job da fila (ver
      // `PendingEmail.id`) — e ele é gerado aqui porque a linha ainda não
      // existe no banco.
      id: randomUUID(),
      template: 'usuario-atualizado',
      destinatario: { email: evento.email, nome: evento.nome },
      payload: { nome: evento.nome },
      criadoEm: new Date(),
      reference: evento.eventName,
    },
  ];
}
