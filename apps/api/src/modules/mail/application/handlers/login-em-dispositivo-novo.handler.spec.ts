// apps/api/src/modules/mail/application/handlers/login-em-dispositivo-novo.handler.spec.ts
//
// pt-BR (T9 — email transacional): o handler do aviso de dispositivo novo.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - um email para o destinatário ERRADO (o evento carrega o e-mail, e ele é
//   o destinatário);
// - o email com o ESCOPO de uma empresa (o login é global);
// - um email para um evento que não é deste (o `instanceof`).

import { describe, it, expect } from 'vitest';
import { LoginEmDispositivoNovoEvent } from '../../../auth/domain/events/login-em-dispositivo-novo.event.js';
import { handlerDeLoginEmDispositivoNovo } from './login-em-dispositivo-novo.handler.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

const evento = (): LoginEmDispositivoNovoEvent =>
  new LoginEmDispositivoNovoEvent(
    'user-1',
    1,
    'alguem@empresa.com',
    'Alguém',
    'Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0.0.0',
    QUANDO,
  );

describe('handlerDeLoginEmDispositivoNovo', () => {
  it('devolve UM email — com o destinatário do evento e o dispositivo', () => {
    const emails = handlerDeLoginEmDispositivoNovo(evento());

    expect(emails).toHaveLength(1);
    expect(emails[0]?.destinatario).toEqual({ email: 'alguem@empresa.com', nome: 'Alguém' });
    expect(emails[0]?.template).toBe('login-em-dispositivo-novo');
    expect(String(emails[0]?.payload['dispositivo'])).toContain('Chrome');
  });

  it('o email é GLOBAL — o login acontece antes de existir empresa', () => {
    const emails = handlerDeLoginEmDispositivoNovo(evento());

    expect(emails[0]?.tenantId).toBeNull();
  });

  it('um evento que NÃO é deste não vira email', () => {
    const outro = { eventName: 'users.user.created.v2', occurredAt: QUANDO, aggregateId: 'x' };

    expect(handlerDeLoginEmDispositivoNovo(outro as DomainEvent)).toEqual([]);
  });
});
