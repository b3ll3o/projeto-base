// apps/api/src/modules/users/domain/events/user-created.event.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o evento v2 carrega o
// e-mail e o nome da pessoa.
//
// ⚠️ POR QUE O EVENTO v2 EXISTE:
//
// o email de "conta criada" precisa do DESTINATÁRIO, e no momento da criação
// a mutação ainda NÃO GRAVOU a linha — a leitura do destinatário de dentro
// da transação não enxerga a escrita que ela própria fez. Levar o e-mail e o
// nome no EVENTO é o que fecha essa lacuna: o agregado os tem no momento em
// que emite, e o handler de email endereça sem ler nada.
//
// ⚠️ POR QUE `v2` E NÃO `v1`: o contrato mudou (o evento ganhou dois
// campos), e quem consome por NOME (`users.user.created.v1`) quebraria em
// silêncio. A versão é o que permite evoluir o contrato sem quebrar quem
// consome.

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class UserCreatedEvent implements DomainEvent {
  readonly eventName = 'users.user.created.v2';
  readonly occurredAt: Date;
  readonly aggregateId: string;
  readonly version: number;
  /** O e-mail da pessoa no momento da criação — o destinatário do email. */
  readonly email: string;
  /** O nome da pessoa no momento da criação. */
  readonly nome: string;

  constructor(aggregateId: string, version: number, occurredAt: Date, email: string, nome: string) {
    this.aggregateId = aggregateId;
    this.version = version;
    this.occurredAt = occurredAt;
    this.email = email;
    this.nome = nome;
  }
}
