// apps/api/src/modules/users/domain/events/user-restored.event.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o evento v2 carrega o
// e-mail e o nome da pessoa.
//
// ⚠️ POR QUE O EVENTO v2 EXISTE: o mesmo motivo do `UserCreatedEvent` —
// o email de "conta restaurada" endereça a pessoa pelo e-mail que o agregado
// tem no momento da restauração.
//
// ⚠️ POR QUE `v2` E NÃO `v1`: o contrato mudou (o evento ganhou dois
// campos), e quem consome por NOME quebraria em silêncio.

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class UserRestoredEvent implements DomainEvent {
  readonly eventName = 'users.user.restored.v2';
  readonly occurredAt: Date;
  readonly aggregateId: string;
  readonly version: number;
  readonly restoredFromVersion: number;
  /**
   * O MOTIVO da restauração — e ele é `null` quando ninguém disse um.
   *
   * ⚠️ pt-BR (2026-11-17, revisão do PR #171): o motivo era ACEITO pela API
   * (`RestoreUserInputDto.reason`) e DESCARTADO — o evento não o carregava, e
   * o `extractReason` só lia o evento de exclusão. O dado que o cliente
   * mandava sumia no caminho, e a trilha de auditoria ficava sem ele.
   */
  readonly reason: string | null;
  /** O e-mail da pessoa no momento da restauração — o destinatário do email. */
  readonly email: string;
  /** O nome da pessoa no momento da restauração. */
  readonly nome: string;

  constructor(
    aggregateId: string,
    version: number,
    restoredFromVersion: number,
    occurredAt: Date,
    reason: string | null,
    email: string,
    nome: string,
  ) {
    this.aggregateId = aggregateId;
    this.version = version;
    this.restoredFromVersion = restoredFromVersion;
    this.occurredAt = occurredAt;
    this.reason = reason;
    this.email = email;
    this.nome = nome;
  }
}
