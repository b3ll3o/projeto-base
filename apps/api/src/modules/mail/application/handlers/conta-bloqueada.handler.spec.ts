// apps/api/src/modules/mail/application/handlers/conta-bloqueada.handler.spec.ts
//
// pt-BR (T9 — email transacional): o handler do aviso de conta travada.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - um email para o destinatário ERRADO;
// - o email com o ESCOPO de uma empresa (a conta é global);
// - um email para um evento que não é deste.

import { describe, it, expect } from 'vitest';
import { ContaBloqueadaEvent } from '../../../auth/domain/events/conta-bloqueada.event.js';
import { handlerDeContaBloqueada } from './conta-bloqueada.handler.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

describe('handlerDeContaBloqueada', () => {
  it('devolve UM email — com o destinatário do evento', () => {
    const emails = handlerDeContaBloqueada(
      new ContaBloqueadaEvent('user-1', 1, 'alguem@empresa.com', 'Alguém', QUANDO),
    );

    expect(emails).toHaveLength(1);
    expect(emails[0]?.destinatario).toEqual({ email: 'alguem@empresa.com', nome: 'Alguém' });
    expect(emails[0]?.template).toBe('conta-bloqueada');
  });

  it('o email é GLOBAL — a identidade é global (D4)', () => {
    const emails = handlerDeContaBloqueada(
      new ContaBloqueadaEvent('user-1', 1, 'alguem@empresa.com', 'Alguém', QUANDO),
    );

    expect(emails[0]?.tenantId).toBeNull();
  });

  it('um evento que NÃO é deste não vira email', () => {
    const outro = { eventName: 'users.user.created.v2', occurredAt: QUANDO, aggregateId: 'x' };

    expect(handlerDeContaBloqueada(outro as DomainEvent)).toEqual([]);
  });
});
