// apps/api/src/shared/infrastructure/events/in-memory-event-publisher.ts
//
// A implementação do port `EVENT_PUBLISHER_PORT` — o publicador em memória.
//
// ⚠️ "EM MEMÓRIA" É O NOME DO LUGAR, NÃO DO ALCANCE:
//
// o publicador NÃO guarda nada: ele entrega o evento ao handler registrado
// e devolve o que o handler produziu. O que é "em memória" é o REGISTRO (os
// handlers vivem no processo, e não num broker) — e é por isso que o
// publicador não publica nada fora do processo.
//
// ⚠️ Ele é ASSÍNCRONO porque o handler pode precisar de uma LEITURA para
// achar o destinatário (ver `event-publisher.port.ts`).
//
// ⚠️ POR QUE ELE EXISTE SEPARADO DO `EventRegistry`:
//
// o `EventRegistry` (shared/application) é o REGISTRO — a estrutura que sabe
// quem reage a quê. O publicador é o ADAPTER do port: é o que o use case
// injeta (`EVENT_PUBLISHER_PORT`) e o que o módulo de mail registra
// handlers em. Separar os dois deixa o registro testável sem DI, e o port
// injetável sem expor o registro.

import { Inject, Injectable } from '@nestjs/common';
import { EventRegistry } from '../../application/event-registry.js';
import { EVENT_PUBLISHER_PORT } from '../../domain/event-publisher.port.js';
import type { EventPublisherPort } from '../../domain/event-publisher.port.js';
import type { DomainEvent } from '../../domain/domain-event.js';
import type { PendingEmail } from '../../domain/pending-email.js';

@Injectable()
export class InMemoryEventPublisher implements EventPublisherPort {
  // ⚠️ O `@Inject` EXPLÍCITO não é redundante: `tsx`/`esbuild` (o que roda
  // os testes) não emitem a metadata de DI, e sem o token o container
  // resolveria o parâmetro como `undefined` — o mesmo modo de falha que o
  // `JwtAuthGuard` do repo já documenta.
  constructor(@Inject(EventRegistry) private readonly registry: EventRegistry) {}

  /**
   * Entrega os eventos ao registro e devolve o que os handlers produziram.
   */
  publicar(eventos: DomainEvent[]): Promise<PendingEmail[]> {
    return this.registry.publicar(eventos);
  }
}

// O token do port é reexportado daqui para que um adapter alternativo leia o
// contrato de um lugar só.
export { EVENT_PUBLISHER_PORT };
