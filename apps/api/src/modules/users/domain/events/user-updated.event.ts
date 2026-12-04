// apps/api/src/modules/users/domain/events/user-updated.event.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o evento v2 carrega o
// e-mail e o nome da pessoa.
//
// ⚠️ POR QUE O EVENTO v2 EXISTE: o mesmo motivo do `UserCreatedEvent` —
// no momento da mutação, a escrita ainda não aconteceu dentro da
// transação, e o email de "conta atualizada" precisa do destinatário.
//
// ⚠️ POR QUE `v2` E NÃO `v1`: o contrato mudou (o evento ganhou dois
// campos), e quem consome por NOME quebraria em silêncio.

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class UserUpdatedEvent implements DomainEvent {
  readonly eventName = 'users.user.updated.v2';
  readonly occurredAt: Date;
  readonly aggregateId: string;
  readonly version: number;
  readonly previousVersion: number;
  /** O e-mail da pessoa no momento da atualização — o destinatário do email. */
  readonly email: string;
  /** O nome da pessoa no momento da atualização. */
  readonly nome: string;

  constructor(
    aggregateId: string,
    version: number,
    previousVersion: number,
    occurredAt: Date,
    email: string,
    nome: string,
  ) {
    this.aggregateId = aggregateId;
    this.version = version;
    this.previousVersion = previousVersion;
    this.occurredAt = occurredAt;
    this.email = email;
    this.nome = nome;
  }
}
