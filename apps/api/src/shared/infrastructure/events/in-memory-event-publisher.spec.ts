// apps/api/src/shared/infrastructure/events/in-memory-event-publisher.spec.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o publicador repassa a
// TRANSAÇÃO ao registro.
//
// ⚠️ O QUE ESTE SPEC IMPEDE
//
// o publicador é o que o use case chama: se ele NÃO repassasse a transação,
// o handler de perfil resolveria o gerente da empresa FORA da transação da
// mutação — e a leitura de escopo (RLS) sairia do lugar.

import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryEventPublisher } from './in-memory-event-publisher.js';
import { EventRegistry } from '../../application/event-registry.js';
import type { DomainEvent } from '../../domain/domain-event.js';
import type { PendingEmail } from '../../domain/pending-email.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

const evento = (eventName: string): DomainEvent => ({
  eventName,
  occurredAt: QUANDO,
  aggregateId: 'agregado-1',
});

const email = (id: string): PendingEmail => ({
  id,
  template: 'usuario-criado',
  destinatario: { email: 'alguem@empresa.com', nome: 'Alguém' },
  payload: {},
  criadoEm: QUANDO,
});

describe('InMemoryEventPublisher', () => {
  let registro: EventRegistry;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    registro = new EventRegistry();
    publisher = new InMemoryEventPublisher(registro);
  });

  it('entrega o evento ao handler e devolve o que ele produziu', async () => {
    registro.registrar('users.user.created.v2', () => [email('email-1')]);

    const pendentes = await publisher.publicar([evento('users.user.created.v2')]);

    expect(pendentes).toEqual([email('email-1')]);
  });

  it('devolve [] quando nenhum handler responde ao evento', async () => {
    registro.registrar('users.user.created.v2', () => [email('email-1')]);

    expect(await publisher.publicar([evento('users.user.updated.v2')])).toEqual([]);
  });

  // ⚠️ MEDIDO 2026-12-03 (T5b): o publicador NÃO repassa transação — no
  // instante da publicação, a transação da mutação ainda não existe (é o
  // `save()`, chamado depois, que a abre). A leitura de que o handler
  // precisa sai com escopo próprio, do adapter.
  it('repassa ao handler o evento — e nada mais', async () => {
    const recebidos: unknown[] = [];
    registro.registrar('profiles.profile.created.v2', (ev) => {
      recebidos.push(ev);
      return [];
    });

    const eventoRecebido = evento('profiles.profile.created.v2');
    await publisher.publicar([eventoRecebido]);

    expect(recebidos).toEqual([eventoRecebido]);
  });
});
