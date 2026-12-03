// apps/api/src/shared/infrastructure/events/events.module.ts
//
// O módulo do publicador de eventos.
//
// ⚠️ POR QUE ELE É `@Global()`:
//
// o publicador é infraestrutura COMPARTILHADA — é ele que qualquer bounded
// context usa para publicar os eventos do seu agregado (`shared` não importa
// `mail`, mas `mail` e `users` publicam eventos). Sem `@Global()`, cada BC
// que publica teria que importar este módulo — e o primeiro que esquecer
// receberia `undefined` do container em runtime, que é o modo de falha que
// o repo já pagou (o `@Inject` faltando do `JwtAuthGuard`).
//
// O precedente é o `PrismaModule`: `@Global()` porque todo mundo precisa.

import { Global, Module } from '@nestjs/common';
import { EventRegistry } from '../../application/event-registry.js';
import { EVENT_PUBLISHER_PORT } from '../../domain/event-publisher.port.js';
import { InMemoryEventPublisher } from './in-memory-event-publisher.js';

@Global()
@Module({
  providers: [
    // O REGISTRO é o estado compartilhado: quem registra os handlers (o BC
    // de mail, no `onModuleInit`) e quem publica (o publicador) precisam
    // ser o MESMO objeto — senão o handler registrado nunca é chamado.
    { provide: EventRegistry, useClass: EventRegistry },
    { provide: EVENT_PUBLISHER_PORT, useClass: InMemoryEventPublisher },
  ],
  exports: [EventRegistry, EVENT_PUBLISHER_PORT],
})
export class EventsModule {}
