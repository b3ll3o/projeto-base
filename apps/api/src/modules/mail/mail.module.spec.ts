// apps/api/src/modules/mail/mail.module.spec.ts
//
// pt-BR (MEDIDO 2026-12-03, achado da revisão do T4): a IDENTIDADE do
// registro dentro do container.
//
// O QUE ESTE SPEC IMPEDE
//
// O publicador de eventos e o registrador de handlers precisam ser o MESMO
// `EventRegistry`. Se o container servisse DUAS instâncias, o handler
// registrado por um não seria visto pelo outro — e **nenhum email sairia**,
// sem erro, sem log, sem exceção. Todo o resto continuaria verde: o
// registro funciona, o publicador funciona, o `onModuleInit` funciona.
//
// ⚠️ Os outros specs deste BC constroem o registro À MÃO (`new
// EventRegistry()`) — e por isso medem o MECANISMO, não a LIGAÇÃO. Esta
// lacuna é a que este arquivo fecha.
//
// ⚠️ Por que o acesso ao campo privado: o `HandlersDeEmail` guarda o
// registro que recebeu no construtor, e não há (nem deve haver) um getter
// para isso — a identidade é um detalhe da ligação, e o spec é o lugar onde
// ela se prova. O `as unknown as` é o preço de ler um `private` do TypeScript
// sem abrir a produção.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { EventsModule } from '../../shared/infrastructure/events/events.module.js';
import { EventRegistry } from '../../shared/application/event-registry.js';
import { EVENT_PUBLISHER_PORT } from '../../shared/domain/event-publisher.port.js';
import type { EventPublisherPort } from '../../shared/domain/event-publisher.port.js';
import type { DomainEvent } from '../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../shared/domain/pending-email.js';
import { MailModule } from './mail.module.js';
import { HandlersDeEmail } from './application/handlers-de-email.js';
import { PrismaService } from '../../shared/infrastructure/prisma/prisma.service.js';
import { PrismaModule } from '../../shared/infrastructure/prisma/prisma.module.js';
import { AssinaturaDeMembership } from '../../shared/infrastructure/prisma/assinatura-de-membership.js';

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

describe('a ligação do container: MailModule + EventsModule', () => {
  let modulo: TestingModule;

  beforeEach(async () => {
    // ⚠️ O `PrismaService` é o CLIENTE do banco — e o spec não abre
    // conexão nenhuma. O `overrideProvider` é o que troca a instância real
    // pelo dublê: o que o spec mede é a LIGAÇÃO do container (quem recebe o
    // quê), e não o banco.
    //
    // ⚠️ E a `AssinaturaDeMembership` também: o `init()` roda o
    // `onModuleInit` dela, que LÊ a chave de assinatura no banco pela
    // `SYSTEM_DATABASE_URL`. Sem o dublê, o spec passava só na máquina que
    // tem `.env` e um Postgres no ar — e reprovava no CI (medido no PR
    // #208: `SYSTEM_DATABASE_URL é obrigatório`).
    modulo = await Test.createTestingModule({
      imports: [EventsModule, MailModule, PrismaModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ $connect: async () => undefined })
      .overrideProvider(AssinaturaDeMembership)
      .useValue({ onModuleInit: async () => undefined, onModuleDestroy: async () => undefined })
      .compile();
    await modulo.init();
  });

  afterEach(async () => {
    await modulo.close();
  });

  it('o publicador publica pelo MESMO registro que o container expõe', async () => {
    const registro = modulo.get(EventRegistry);
    const publisher = modulo.get<EventPublisherPort>(EVENT_PUBLISHER_PORT);

    registro.registrar('users.user.created.v1', () => [email('email-1')]);

    // Se o publicador tivesse OUTRA instância do registro, a linha acima
    // seria invisível para ele — e o email não sairia.
    expect(await publisher.publicar([evento('users.user.created.v1')])).toEqual([email('email-1')]);
  });

  it('o HandlersDeEmail recebeu o MESMO registro que o container expõe', () => {
    const registro = modulo.get(EventRegistry);
    const registrador = modulo.get(HandlersDeEmail);

    const interno = (registrador as unknown as { registro: EventRegistry }).registro;

    expect(interno).toBe(registro);
  });
});
