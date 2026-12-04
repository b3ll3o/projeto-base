// apps/api/src/modules/profiles/domain/events/profile-created.event.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o evento v2 carrega o
// `tenantId` do perfil.
//
// ⚠️ POR QUE O EVENTO v2 EXISTE:
//
// o destinatário do email de perfil é o GERENTE DA EMPRESA — e quem resolve
// o gerente é a membership DA EMPRESA. O evento precisa dizer DE QUAL EMPRESA
// é o perfil; `tenantId === null` = perfil GLOBAL (que não notifica: não há
// empresa, e portanto não há gerente).
//
// ⚠️ POR QUE `v2` E NÃO `v1`: o contrato mudou (o evento ganhou um campo),
// e quem consome por NOME quebraria em silêncio.

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class ProfileCreatedEvent implements DomainEvent {
  readonly eventName = 'profiles.profile.created.v2';
  readonly occurredAt: Date;
  readonly aggregateId: string;
  /**
   * A DONA do perfil — `null` para o perfil global.
   *
   * ⚠️ É o que diz de QUAL EMPRESA é o perfil, e é por ele que o handler
   * resolve os gerentes que recebem o email.
   */
  readonly tenantId: string | null;

  constructor(
    id: string,
    readonly version: number,
    occurredAt: Date,
    tenantId: string | null,
  ) {
    this.aggregateId = id;
    this.occurredAt = occurredAt;
    this.tenantId = tenantId;
  }
}
