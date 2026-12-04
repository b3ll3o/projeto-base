// apps/api/src/modules/users/domain/events/user-deleted.event.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o evento v2 carrega o
// e-mail e o nome da pessoa.
//
// ⚠️ POR QUE O EVENTO v2 EXISTE: o mesmo motivo do `UserCreatedEvent` —
// o email de "conta excluída" endereça a pessoa pelo e-mail que o agregado
// tem no momento da exclusão.
//
// ⚠️ POR QUE `v2` E NÃO `v1`: o contrato mudou (o evento ganhou dois
// campos), e quem consome por NOME quebraria em silêncio.

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class UserDeletedEvent implements DomainEvent {
  readonly eventName = 'users.user.deleted.v2';
  readonly occurredAt: Date;
  readonly aggregateId: string;
  readonly version: number;
  readonly reason: string | null;
  /** O e-mail da pessoa no momento da exclusão — o destinatário do email. */
  readonly email: string;
  /** O nome da pessoa no momento da exclusão. */
  readonly nome: string;

  constructor(
    aggregateId: string,
    version: number,
    reason: string | null,
    occurredAt: Date,
    email: string,
    nome: string,
  ) {
    this.aggregateId = aggregateId;
    this.version = version;
    this.reason = reason;
    this.occurredAt = occurredAt;
    this.email = email;
    this.nome = nome;
  }
}
