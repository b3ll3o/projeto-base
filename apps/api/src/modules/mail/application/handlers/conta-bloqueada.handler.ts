// apps/api/src/modules/mail/application/handlers/conta-bloqueada.handler.ts
//
// O HANDLER do evento "auth.conta-bloqueada.v1" — o aviso de conta travada.
//
// ⚠️ POR QUE `instanceof` E NÃO SÓ O TIPO: o registro entrega o evento pelo
// NOME (`eventName`), e o nome é uma string — a CLASSE é o que prova que o
// evento que chegou é o que este handler sabe tratar. É também o que o gate
// `check-event-driven` mede (ED5: import da CLASSE + uso).

import { randomUUID } from 'node:crypto';
import { ContaBloqueadaEvent } from '../../../auth/domain/events/conta-bloqueada.event.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

/**
 * O email de "conta bloqueada".
 *
 * @returns um email só — ou NENHUM, quando o evento não é deste.
 */
export function handlerDeContaBloqueada(evento: DomainEvent): PendingEmail[] {
  if (!(evento instanceof ContaBloqueadaEvent)) return [];

  return [
    {
      id: randomUUID(),
      template: 'conta-bloqueada',
      destinatario: { email: evento.email, nome: evento.nome },
      payload: { nome: evento.nome },
      criadoEm: new Date(),
      // ⚠️ GLOBAL: a identidade é global (D4), e o email de bloqueio é
      // sobre a CONTA — não sobre uma empresa.
      tenantId: null,
      reference: evento.eventName,
    },
  ];
}
