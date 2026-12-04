// apps/api/src/modules/profiles/domain/events/profile-deleted.event.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o evento v2 carrega o
// `tenantId` do perfil.
//
// ⚠️ POR QUE O EVENTO v2 EXISTE: o mesmo motivo do `ProfileCreatedEvent` —
// o email de perfil vai para o gerente DA EMPRESA, e o evento precisa dizer
// de qual empresa é o perfil.
//
// ⚠️ POR QUE `v2` E NÃO `v1`: o contrato mudou (o evento ganhou um campo),
// e quem consome por NOME quebraria em silêncio.

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class ProfileDeletedEvent implements DomainEvent {
  readonly eventName = 'profiles.profile.deleted.v2';
  readonly occurredAt: Date;
  readonly aggregateId: string;
  /** A DONA do perfil — `null` para o perfil global. */
  readonly tenantId: string | null;

  constructor(
    id: string,
    readonly version: number,
    readonly reason: string | null,
    occurredAt: Date,
    tenantId: string | null,
  ) {
    this.aggregateId = id;
    this.occurredAt = occurredAt;
    this.tenantId = tenantId;
  }
}
