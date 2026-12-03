// apps/api/src/shared/infrastructure/events/in-memory-event-publisher.spec.ts
//
// pt-BR: o PUBLICADOR é a implementação do port `EVENT_PUBLISHER_PORT`. O
// spec prova as duas coisas que importam:
//
//  1. ele ENTREGA o evento ao handler registrado e devolve o `PendingEmail[]`
//     que o handler produziu (é isso que permite gravar a linha da outbox na
//     MESMA transação da mutação — ED8);
//  2. o módulo `EventsModule` resolve o port para esta implementação (a
//     fiação de DI é o que o `app.module.ts` consome).

import { describe, it, expect } from 'vitest';
import { Test } from '@nestjs/testing';
import { InMemoryEventPublisher } from './in-memory-event-publisher.js';
import { EventsModule } from './events.module.js';
import { EventRegistry } from '../../application/event-registry.js';
import { EVENT_PUBLISHER_PORT } from '../../domain/event-publisher.port.js';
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
  it('entrega o evento ao handler e devolve o PendingEmail[] produzido', async () => {
    const registro = new EventRegistry();
    const publisher = new InMemoryEventPublisher(registro);
    registro.registrar('users.user.created.v1', () => [email('email-1')]);

    const pendentes = await publisher.publicar([evento('users.user.created.v1')]);

    expect(pendentes).toEqual([email('email-1')]);
  });

  it('evento sem handler devolve lista vazia — a publicação não quebra', async () => {
    const publisher = new InMemoryEventPublisher(new EventRegistry());
    expect(await publisher.publicar([evento('users.user.created.v1')])).toEqual([]);
  });

  it('o EventsModule resolve o EVENT_PUBLISHER_PORT para o publisher em memória', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [EventsModule] }).compile();

    const publisher = moduleRef.get(EVENT_PUBLISHER_PORT);
    expect(publisher).toBeInstanceOf(InMemoryEventPublisher);

    await moduleRef.close();
  });
});
