// apps/api/src/modules/auth/domain/events/conta-bloqueada.event.ts
//
// pt-BR (T9 — email transacional, 2026-12-03): a conta travada por
// tentativas de login.
//
// ⚠️ POR QUE O EVENTO EXISTE: quem trava a conta é um ATACANTE — e a
// vítima é a pessoa. O aviso é o que permite a ela agir (trocar a senha).
//
// ⚠️ POR QUE ELE SAI UMA VEZ: o lockout por conta já existe (5 tentativas,
// janela de 15 min — `LIMITE_DE_TENTATIVAS_DE_LOGIN`), e ele é
// **contado**: o limite é por conta, e não por `(IP, e-mail)`.
//
// ⚠️ ED7: nenhum campo cujo nome case `/senha|password|token|secret|
// credential|jwt/i`.

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class ContaBloqueadaEvent implements DomainEvent {
  readonly eventName = 'auth.conta.bloqueada.v1';
  readonly occurredAt: Date;
  /** O id da pessoa — o agregado que o evento descreve. */
  readonly aggregateId: string;
  /** A VERSÃO do agregado — todo evento de domínio a carrega. */
  readonly version: number;
  /** O e-mail da pessoa — o destinatário do email. */
  readonly email: string;
  /** O nome da pessoa. */
  readonly nome: string;
  /** A INSTANTE em que a conta foi travada. */
  readonly quando: Date;

  constructor(aggregateId: string, version: number, email: string, nome: string, quando: Date) {
    this.aggregateId = aggregateId;
    this.version = version;
    this.email = email;
    this.nome = nome;
    this.quando = quando;
    this.occurredAt = quando;
  }
}
