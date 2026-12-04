// apps/api/src/modules/mail/application/handlers/user-restored.handler.ts
//
// O HANDLER do evento "users.user.restored.v2" — o email de "conta restaurada".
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
import { UserRestoredEvent } from '../../../users/domain/events/user-restored.event.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

/**
 * O email de "conta restaurada".
 *
 * @returns um email só — ou NENHUM, quando o evento não é deste.
 */
export function handlerDeUsuarioRestaurado(evento: DomainEvent): PendingEmail[] {
  if (!(evento instanceof UserRestoredEvent)) return [];

  return [
    {
      // O id é o MESMO identificador da linha da outbox e do job da fila (ver
      // `PendingEmail.id`) — e ele é gerado aqui porque a linha ainda não
      // existe no banco.
      id: randomUUID(),
      template: 'usuario-restaurado',
      destinatario: { email: evento.email, nome: evento.nome },
      payload: { nome: evento.nome },
      criadoEm: new Date(),
      reference: evento.eventName,
    },
  ];
}
