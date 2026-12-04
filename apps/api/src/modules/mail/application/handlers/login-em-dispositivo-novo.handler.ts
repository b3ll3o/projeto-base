// apps/api/src/modules/mail/application/handlers/login-em-dispositivo-novo.handler.ts
//
// O HANDLER do evento "auth.login-em-dispositivo-novo.v1" — o aviso de
// acesso de um dispositivo novo.
//
// ⚠️ POR QUE `instanceof` E NÃO SÓ O TIPO: o registro entrega o evento pelo
// NOME (`eventName`), e o nome é uma string — a CLASSE é o que prova que o
// evento que chegou é o que este handler sabe tratar. É também o que o gate
// `check-event-driven` mede (ED5: import da CLASSE + uso).

import { randomUUID } from 'node:crypto';
import { LoginEmDispositivoNovoEvent } from '../../../auth/domain/events/login-em-dispositivo-novo.event.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

/**
 * O email de "login em dispositivo novo".
 *
 * @returns um email só — ou NENHUM, quando o evento não é deste.
 */
export function handlerDeLoginEmDispositivoNovo(evento: DomainEvent): PendingEmail[] {
  if (!(evento instanceof LoginEmDispositivoNovoEvent)) return [];

  return [
    {
      // O id é o MESMO identificador da linha da outbox e do job da fila
      // (ver `PendingEmail.id`).
      id: randomUUID(),
      template: 'login-em-dispositivo-novo',
      destinatario: { email: evento.email, nome: evento.nome },
      payload: { nome: evento.nome, dispositivo: evento.dispositivo },
      criadoEm: new Date(),
      // ⚠️ GLOBAL: o login é pré-empresa (não há `X-Tenant-Id`), e a linha
      // global da outbox é INVISÍVEL para a sessão de uma empresa (a RLS é
      // fail-closed). É o `auth` que decide o escopo, e ele é global.
      tenantId: null,
      reference: evento.eventName,
    },
  ];
}
