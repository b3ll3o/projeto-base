// apps/api/src/modules/mail/application/handlers/user-deleted.handler.spec.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o handler do evento "conta excluída".
//
// ⚠️ O QUE ESTE SPEC IMPEDE
//
// o destinatário do email vem do EVENTO (v2), e não de uma LEITURA: no
// momento da mutação a linha ainda não foi gravada, e a leitura de dentro
// da transação não enxerga a escrita que ela própria fez. Um handler que
// lesse o destinatário em vez de usar o evento mandaria o email para o
// endereço errado — ou para nenhum — sem erro nenhum.
//
// ⚠️ E O QUE É GLOBAL: a identidade é global (D4), e a linha global da
// outbox de um email global é INVISÍVEL para a sessão de uma empresa (a
// RLS é fail-closed). O email de "conta excluída" é global.
import { describe, it, expect } from 'vitest';
import { UserDeletedEvent } from '../../../users/domain/events/user-deleted.event.js';
import { handlerDeUsuarioExcluido } from './user-deleted.handler.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

describe('handlerDeUsuarioExcluido', () => {
  it('devolve o email com o destinatário que o EVENTO carrega', () => {
    const evento = new UserDeletedEvent(
      '0190a8b6-1234-7abc-9def-000000000001',
      2,
      'pedido do titular',
      QUANDO,
      'joao@empresa.com',
      'João da Silva',
    );
    const [email] = handlerDeUsuarioExcluido(evento);

    expect(email).toBeDefined();
    expect(email!.destinatario).toEqual({ email: 'joao@empresa.com', nome: 'João da Silva' });
    expect(email!.template).toBe('usuario-excluido');
    expect(email!.payload).toEqual({ nome: 'João da Silva', motivo: 'pedido do titular' });
  });

  it('a referência é o nome do evento que deu origem ao email', () => {
    const evento = new UserDeletedEvent(
      '0190a8b6-1234-7abc-9def-000000000001',
      2,
      'pedido do titular',
      QUANDO,
      'joao@empresa.com',
      'João da Silva',
    );
    const [email] = handlerDeUsuarioExcluido(evento);

    expect(email!.reference).toBe('users.user.deleted.v2');
  });

  it('ignora um evento que não é deste (a classe é o filtro)', () => {
    const evento = {
      eventName: 'users.user.deleted.v2.outro',
      occurredAt: QUANDO,
      aggregateId: '0190a8b6-1234-7abc-9def-000000000001',
    };

    expect(handlerDeUsuarioExcluido(evento)).toEqual([]);
  });
});
